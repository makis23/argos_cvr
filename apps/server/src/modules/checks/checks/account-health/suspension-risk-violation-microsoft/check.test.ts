// apps/server/src/modules/checks/checks/account-health/suspension-risk-violation-microsoft/check.test.ts
//
// The severity rule, the listed/unlisted split, and the three API traps this check exists around:
// element order, nested elements shadowing top-level ones, and the required AdTypes list.

import { describe as group, expect, it } from 'vitest';
import type { MicrosoftSuspensionRiskItem } from '@argos/types';
import { LISTED_CODES } from './codes';
import { buildPayload, describe as describeIssue, detect } from './detect';
import { directId, directText } from './services/xml';

const item = (over: Partial<MicrosoftSuspensionRiskItem> = {}): MicrosoftSuspensionRiskItem => ({
  surface: 'ad',
  itemId: '1',
  campaignId: '10',
  campaignName: 'Search - US',
  groupName: 'Group A',
  editorialStatus: 'Disapproved',
  codes: [28],
  ...over,
});

group('detect', () => {
  it('raises medium for exactly one live item on a single three-strikes code', () => {
    const d = detect([item({ codes: [28] })]);
    expect(d.qualifying).toHaveLength(1);
    expect(d.severity).toBe('medium');
    expect(d.hasEgregious).toBe(false);
  });

  it('raises high for two or more live items, whatever the tier', () => {
    const d = detect([item({ itemId: '1', codes: [28] }), item({ itemId: '2', codes: [271] })]);
    expect(d.qualifying).toHaveLength(2);
    expect(d.severity).toBe('high');
  });

  it('raises high for a single egregious item', () => {
    // 150 is pharmacy certification, egregious on both platforms.
    const d = detect([item({ codes: [150] })]);
    expect(d.severity).toBe('high');
    expect(d.hasEgregious).toBe(true);
  });

  it('records unlisted codes and never flags on them alone', () => {
    // 8675 is in the portfolio and absent from Microsoft's published list; 22 is weapons,
    // deliberately left out on 6 October 2026.
    const d = detect([item({ codes: [8675] }), item({ itemId: '2', codes: [22] })]);
    expect(d.qualifying).toHaveLength(0);
    expect(d.unlistedCodes).toEqual([22, 8675]);
  });

  it('counts an item once per listed code, and keeps its unlisted codes out of the count', () => {
    const d = detect([item({ codes: [28, 8675, 271] })]);
    expect(d.qualifying).toHaveLength(1);
    expect([...d.codeCounts.keys()].sort((a, b) => a - b)).toEqual([28, 271]);
    expect(d.unlistedCodes).toEqual([8675]);
  });

  it('counts live items, not codes, for the severity threshold', () => {
    // One item carrying two listed codes is still one item, so it stays medium.
    const d = detect([item({ codes: [28, 271] })]);
    expect(d.severity).toBe('medium');
  });
});

group('describe', () => {
  it('names the policies and the account, and marks a partial run as a floor', () => {
    const d = detect([
      item({ codes: [28] }),
      item({ itemId: '2', surface: 'keyword', codes: [271] }),
    ]);
    const clean = describeIssue(d, 'Sunflora', false);
    expect(clean.title).toBe(
      '2 live Microsoft Ads items break drugs and risky supplements policies (Sunflora)',
    );
    expect(clean.rationale).toContain('ads and keywords');
    expect(clean.rationale).not.toContain('floor');

    const partial = describeIssue(d, 'Sunflora', true);
    expect(partial.rationale).toContain('floor');
  });

  it('uses the singular for one item', () => {
    expect(describeIssue(detect([item()]), 'Sunflora', false).title).toContain(
      '1 live Microsoft Ads item breaks',
    );
  });
});

group('buildPayload', () => {
  it('caps samples at 20 and reports the remainder', () => {
    const items = Array.from({ length: 25 }, (_, i) =>
      item({ itemId: String(i + 1), codes: [28] }),
    );
    const payload = buildPayload(detect(items), '188281158', 'Sunflora', []);
    expect(payload.samples).toHaveLength(20);
    expect(payload.rowsBeyondSample).toBe(5);
    expect(payload.codes).toEqual([
      { code: 28, tier: 'three_strikes', message: LISTED_CODES[28]!.message, liveItems: 25 },
    ]);
  });

  it('carries the failed surfaces so a partial run says what it did not read', () => {
    const payload = buildPayload(detect([item()]), '188281158', 'Sunflora', ['asset_group']);
    expect(payload.failedSurfaces).toEqual(['asset_group']);
  });
});

group('direct-child XML reader (trap 2)', () => {
  // An AssetGroup's Descriptions precede its own Id and EditorialStatus and carry nested ones.
  // Measured 9 October 2026: a first-match read returned an asset's id, and reported an asset
  // group whose own EditorialStatus is Disapproved as Active.
  const assetGroup =
    '<BusinessName>Sunmed</BusinessName>' +
    '<Descriptions><AssetLink><Asset i:type="TextAsset"><Id>999999</Id></Asset>' +
    '<EditorialStatus>Active</EditorialStatus></AssetLink></Descriptions>' +
    '<EditorialStatus>Disapproved</EditorialStatus>' +
    '<Id>1238051740794204</Id>' +
    '<Name>Beyond 1:1:1</Name><Status>Active</Status>';

  it('reads the element own to the block, not the nested one', () => {
    expect(directId(assetGroup, 'Id')).toBe('1238051740794204');
    expect(directText(assetGroup, 'EditorialStatus')).toBe('Disapproved');
    expect(directText(assetGroup, 'Name')).toBe('Beyond 1:1:1');
  });

  it('treats a nil element as absent', () => {
    expect(directText('<Name i:nil="true"/><Status>Active</Status>', 'Name')).toBeNull();
  });

  it('decodes entities', () => {
    expect(directText('<Name>A &amp; B</Name>', 'Name')).toBe('A & B');
  });

  it('rejects a non-numeric id rather than passing it to the API', () => {
    expect(directId('<Id>not-a-number</Id>', 'Id')).toBeNull();
  });
});
