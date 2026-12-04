// apps/server/src/services/microsoft-ads-api/reports.ts
//
// Runs a Microsoft Ads report: submit, poll, download the zip, parse the CSV.

import AdmZip from 'adm-zip';
import type { MicrosoftAdsReportRequest } from '@argos/types';
import { MicrosoftAdsApiError, msAdsRequest } from './client';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const reportError = (operation: string, message: string) => new MicrosoftAdsApiError(0, operation, [{ code: 0, message }], null);

/** Returns the report's rows keyed by column name. Success with no download URL is Microsoft's "no rows" and returns []. */
export async function runReport(
  request: MicrosoftAdsReportRequest,
  { pollIntervalMs = 5000, maxPolls = 24 }: { pollIntervalMs?: number; maxPolls?: number } = {},
): Promise<Record<string, string>[]> {
  const { ReportRequestId } = await msAdsRequest<{ ReportRequestId: string }>('reporting', '/Reporting/v13/GenerateReport/Submit', {
    ReportRequest: { Format: 'Csv', ExcludeReportHeader: true, ExcludeReportFooter: true, ...request },
  });

  for (let poll = 0; poll < maxPolls; poll++) {
    await sleep(pollIntervalMs);
    const { ReportRequestStatus: status } = await msAdsRequest<{
      ReportRequestStatus: { Status: string; ReportDownloadUrl: string | null };
    }>('reporting', '/Reporting/v13/GenerateReport/Poll', { ReportRequestId });

    if (status.Status === 'Pending') continue;
    if (status.Status !== 'Success') throw reportError('GenerateReport/Poll', `Report ${ReportRequestId} ended with status ${status.Status}`);
    if (!status.ReportDownloadUrl) return [];
    return toRecords(parseCsv(await downloadCsv(status.ReportDownloadUrl)));
  }
  throw reportError('GenerateReport/Poll', `Report ${ReportRequestId} still pending after ${maxPolls} polls`);
}

async function downloadCsv(url: string): Promise<string> {
  const response = await fetch(url, { signal: AbortSignal.timeout(120_000) });
  if (!response.ok) throw reportError('GenerateReport/Download', `Report download HTTP ${response.status}`);
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer[0] !== 0x50 || buffer[1] !== 0x4b) throw reportError('GenerateReport/Download', 'Report download is not a zip');
  // @types/adm-zip resolves Buffer against another @types/node version; the bytes are the same.
  const zip = new AdmZip(buffer as unknown as ConstructorParameters<typeof AdmZip>[0]);
  const entry = zip.getEntries().find((e) => e.entryName.toLowerCase().endsWith('.csv'));
  if (!entry) throw reportError('GenerateReport/Download', 'Report zip has no CSV');
  return entry.getData().toString('utf8');
}

function toRecords([header, ...rows]: string[][]): Record<string, string>[] {
  const columns = (header ?? []).map((c) => c.trim());
  return rows
    .filter((cells) => cells.length === columns.length)
    .map((cells) => Object.fromEntries(columns.map((c, i) => [c, cells[i]!.trim()])));
}

/** RFC 4180 rows: quoted fields, doubled quotes, commas and newlines inside quotes. */
export function parseCsv(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const text = csv.charCodeAt(0) === 0xfeff ? csv.slice(1) : csv;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (ch === '"') {
        quoted = false;
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field !== '' || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((cell) => cell.trim() !== ''));
}
