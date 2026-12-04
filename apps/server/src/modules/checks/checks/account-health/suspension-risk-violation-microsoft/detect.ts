// apps/server/src/modules/checks/checks/account-health/suspension-risk-violation-microsoft/detect.ts
//
// Pure detection: no API or database calls, so the rules can be unit tested.
//
// Spec, Flagging Logic:
//   at least one live item carries a listed code  -> create or update the issue
//   no live item carries a listed code            -> no action (closes on a success run)
//   live items carry only unlisted codes          -> no action; the codes go in the run summary
//
// Spec, Severity Rule (the same rule as the Google check, decided 5 October 2026):
//   high   any live item carries an egregious-tier code, or two or more live items carry a listed code
//   medium exactly one live item carries a listed code, and it is three-strikes tier
// Capped at high, as on Google: the account is still serving.

import type {
  IssueSeverity,
  MicrosoftSuspensionRiskDetection,
  MicrosoftSuspensionRiskItem,
  MicrosoftSuspensionRiskPayload,
  MicrosoftSuspensionRiskSample,
  MicrosoftSuspensionRiskSurface,
  SuspensionRiskTier,
} from '@argos/types';
import { LISTED_CODES } from './codes';

const MAX_SAMPLES = 20;

const listedCodesOf = (item: MicrosoftSuspensionRiskItem) =>
  item.codes.filter((code) => code in LISTED_CODES);

/** 'a', 'a and b', 'a, b and c'. */
export function joinWords(words: readonly string[]): string {
  if (words.length <= 1) return words[0] ?? '';
  return `${words.slice(0, -1).join(', ')} and ${words[words.length - 1]}`;
}

export function detect(
  items: readonly MicrosoftSuspensionRiskItem[],
): MicrosoftSuspensionRiskDetection {
  const qualifying: MicrosoftSuspensionRiskItem[] = [];
  const codeCounts = new Map<number, number>();
  const unlisted = new Set<number>();
  let hasEgregious = false;

  for (const item of items) {
    const listed = listedCodesOf(item);
    for (const code of item.codes) if (!(code in LISTED_CODES)) unlisted.add(code);
    if (listed.length === 0) continue;
    qualifying.push(item);
    for (const code of new Set(listed)) {
      codeCounts.set(code, (codeCounts.get(code) ?? 0) + 1);
      if (LISTED_CODES[code]!.tier === 'egregious') hasEgregious = true;
    }
  }

  // Themes in the order the code table declares them, so the title is stable run to run.
  const themes = [
    ...new Set(
      [...codeCounts.keys()].sort((a, b) => a - b).map((code) => LISTED_CODES[code]!.theme),
    ),
  ];
  const severity: IssueSeverity = hasEgregious || qualifying.length >= 2 ? 'high' : 'medium';

  return {
    qualifying,
    codeCounts,
    unlistedCodes: [...unlisted].sort((a, b) => a - b),
    severity,
    themes,
    hasEgregious,
  };
}

/** Plain words for the surfaces present, for the rationale: "ads, keywords and extensions". */
function surfaceWords(items: readonly MicrosoftSuspensionRiskItem[]): string {
  const order: Array<[MicrosoftSuspensionRiskSurface[], string]> = [
    [['ad'], 'ads'],
    [['keyword'], 'keywords'],
    [['asset_group'], 'asset groups'],
    [['account_extension', 'campaign_extension', 'ad_group_extension'], 'extensions'],
  ];
  const present = new Set(items.map((i) => i.surface));
  const words = order
    .filter(([surfaces]) => surfaces.some((s) => present.has(s)))
    .map(([, word]) => word);
  return words.length ? joinWords(words) : 'items';
}

export function describe(
  detection: MicrosoftSuspensionRiskDetection,
  accountName: string,
  partial: boolean,
): { title: string; rationale: string } {
  const count = detection.qualifying.length;
  const noun = count === 1 ? 'item' : 'items';
  const verb = count === 1 ? 'breaks' : 'break';
  const policies = detection.themes.length
    ? `${joinWords(detection.themes)} policies`
    : 'listed policies';
  const title = `${count} live Microsoft Ads ${noun} ${verb} ${policies} (${accountName})`;

  const strike = detection.hasEgregious
    ? 'At least one breaks a policy Microsoft suspends for on detection, without warning.'
    : 'Microsoft can strike for any policy, and one strike suspends every ad in the account.';
  const floor = partial
    ? ' At least this many: one or more surfaces could not be read, so the count is a floor.'
    : '';
  const rationale =
    `${count} live ${surfaceWords(detection.qualifying)} ${count === 1 ? 'is' : 'are'} disapproved or limited for ` +
    `${joinWords(detection.themes)}. ${strike}${floor}`;

  return { title, rationale };
}

export function buildPayload(
  detection: MicrosoftSuspensionRiskDetection,
  accountId: string,
  accountName: string | null,
  failedSurfaces: MicrosoftSuspensionRiskSurface[],
): MicrosoftSuspensionRiskPayload {
  const samples: MicrosoftSuspensionRiskSample[] = [];
  let rows = 0;
  for (const item of detection.qualifying) {
    for (const code of new Set(listedCodesOf(item))) {
      rows += 1;
      if (samples.length < MAX_SAMPLES) {
        samples.push({
          surface: item.surface,
          campaignName: item.campaignName,
          groupName: item.groupName,
          itemId: item.itemId,
          code,
          editorialStatus: item.editorialStatus,
        });
      }
    }
  }

  const codes = [...detection.codeCounts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0] - b[0])
    .map(([code, liveItems]) => ({
      code,
      tier: LISTED_CODES[code]!.tier as SuspensionRiskTier,
      message: LISTED_CODES[code]!.message,
      liveItems,
    }));

  return {
    accountId,
    accountName,
    codes,
    samples,
    rowsBeyondSample: Math.max(0, rows - samples.length),
    unlistedCodes: detection.unlistedCodes,
    failedSurfaces,
  };
}
