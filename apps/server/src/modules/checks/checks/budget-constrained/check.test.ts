// apps/server/src/modules/checks/checks/budget-constrained/check.test.ts
//
// The rule, and the three things the 9 October 2026 dry run found: the lost-share clamp decides
// severity, a target of 1 is a marker rather than a 100% target, and a campaign with no revenue
// cannot be raised by a check whose next step claims it converts well.

import { describe as group, expect, it } from 'vitest';
import type { BudgetConstrainedCampaign, BudgetConstrainedTierTarget } from '@argos/types';
import {
  COS_ACCEPTABLE_FRACTION,
  detect,
  isBrandCampaign,
  LOST_SHARE_CLAMP,
  parseTarget,
} from './detect';

const day = (cost: number, conversionValue: number, share: number | null, date = '2026-09-10') => ({
  date,
  cost,
  conversionValue,
  budgetLostImpressionShare: share,
});

const campaign = (over: Partial<BudgetConstrainedCampaign> = {}): BudgetConstrainedCampaign => ({
  campaignId: '1',
  resourceName: 'customers/999/campaigns/1',
  name: '[SB] Tier B: Shopping - US',
  channelType: 'SHOPPING',
  dailyBudget: 100,
  tierLabels: ['Non Brand (B)'],
  // 10 days at $100 with revenue well inside target, 50% share lost to budget.
  days: Array.from({ length: 10 }, (_, i) => day(100, 2000, 0.5, `2026-09-${String(i + 10)}`)),
  ...over,
});

const TARGETS: BudgetConstrainedTierTarget[] = [
  { websiteId: 1, tierName: 'Non Brand (B)', target: 0.11 },
];
const RAW = new Map<string, number>([['Non Brand (B)', 0.11]]);

group('parseTarget', () => {
  it('accepts an ordinary fractional target', () => {
    expect(parseTarget('0.11')).toBe(0.11);
  });

  it('rejects null, blank, zero and negatives', () => {
    for (const raw of [null, undefined, '', '  ', '0', '-0.2']) expect(parseTarget(raw)).toBeNull();
  });

  it('rejects a target of 1 or more, which is the ExCOS marker and not a 100% target', () => {
    // Measured 9 October 2026: 4 rows hold exactly 1, named ExCOS, exCOS, DemGen and
    // Tactical Spend USA. Read as 100% they make the raise condition "cost of sale under 80%".
    expect(parseTarget('1')).toBeNull();
    expect(parseTarget(1)).toBeNull();
    expect(parseTarget('1.5')).toBeNull();
  });
});

group('isBrandCampaign', () => {
  it('reads non-brand before brand, so a Non-Brand name wins', () => {
    expect(isBrandCampaign('[SB] Tier B: (LS) Non-Brand AIMax', [])).toBe(false);
    expect(isBrandCampaign('[SB] Tier Brand: HockeyMonkey Brand - US', [])).toBe(true);
  });

  it('falls back to non-brand when neither word appears', () => {
    expect(isBrandCampaign('[SB] Shopping - US', ['Tier B'])).toBe(false);
  });
});

group('detect', () => {
  it('raises a campaign past the threshold and inside its target', () => {
    const { findings } = detect([campaign()], TARGETS, RAW);
    expect(findings).toHaveLength(1);
    expect(findings[0]!.tierName).toBe('Non Brand (B)');
    expect(findings[0]!.currentCos).toBeCloseTo(0.05, 4);
  });

  it('clamps the lost share before projecting, which is what decides severity', () => {
    // $100/day at 88% share: clamped projects 100 x (0.8/0.2) = $400; uncapped would be ~$733.
    const { findings } = detect(
      [
        campaign({
          days: Array.from({ length: 10 }, (_, i) =>
            day(100, 2000, 0.88, `2026-09-${String(i + 10)}`),
          ),
        }),
      ],
      TARGETS,
      RAW,
    );
    expect(LOST_SHARE_CLAMP).toBe(0.8);
    expect(findings[0]!.impliedExtraDailySpend).toBeCloseTo(400, 6);
  });

  it('excludes a campaign whose only tier is the ExCOS marker, and says so', () => {
    // ScaffoldMart's "[SB] Tier exCOS: PMax Non-Menards Area", 1 of the 30 issues on 9 October.
    const { findings, skipped } = detect(
      [campaign({ name: '[SB] Tier exCOS: PMax Non-Menards Area', tierLabels: ['exCOS'] })],
      [],
      new Map([['exCOS', 1]]),
    );
    expect(findings).toHaveLength(0);
    expect(skipped).toEqual([
      {
        campaignName: '[SB] Tier exCOS: PMax Non-Menards Area',
        reason: 'excluded_tier_marker',
        tierName: 'exCOS',
      },
    ]);
  });

  it('separates "no target at all" from "tier is marked excluded"', () => {
    const { skipped } = detect([campaign({ tierLabels: ['Unknown Tier'] })], [], new Map());
    expect(skipped[0]).toEqual({
      campaignName: campaign().name,
      reason: 'no_target',
      tierName: null,
    });
  });

  it('does not raise a campaign with no revenue', () => {
    const { findings, skipped } = detect(
      [
        campaign({
          days: Array.from({ length: 10 }, (_, i) => day(100, 0, 0.5, `2026-09-${String(i + 10)}`)),
        }),
      ],
      TARGETS,
      RAW,
    );
    expect(findings).toHaveLength(0);
    expect(skipped[0]!.reason).toBe('no_revenue');
  });

  it('does not raise a campaign already performing near target', () => {
    // COS 0.10 against a 0.11 target is above 80% of it, so the cap is treated as deliberate.
    const { findings, skipped } = detect(
      [
        campaign({
          days: Array.from({ length: 10 }, (_, i) =>
            day(100, 1000, 0.5, `2026-09-${String(i + 10)}`),
          ),
        }),
      ],
      TARGETS,
      RAW,
    );
    expect(COS_ACCEPTABLE_FRACTION).toBe(0.8);
    expect(findings).toHaveLength(0);
    expect(skipped[0]!.reason).toBe('cos_near_target');
  });

  it('ignores a campaign under $100 of spend in the window', () => {
    const { findings, skipped } = detect([campaign({ days: [day(50, 5000, 0.9)] })], TARGETS, RAW);
    expect(findings).toHaveLength(0);
    expect(skipped).toHaveLength(0);
  });

  it('averages over days with a value, never counting a null day as zero', () => {
    const days = [day(100, 2000, 0.6, '2026-09-10'), day(100, 2000, null, '2026-09-11')];
    const { findings } = detect([campaign({ days })], TARGETS, RAW);
    expect(findings[0]!.avgLostImpressionShare).toBeCloseTo(0.6, 6);
    expect(findings[0]!.daysWithShare).toBe(1);
  });

  it('skips a campaign whose share is null on every day', () => {
    const days = Array.from({ length: 5 }, (_, i) =>
      day(100, 2000, null, `2026-09-${String(i + 10)}`),
    );
    expect(detect([campaign({ days })], TARGETS, RAW).findings).toHaveLength(0);
  });

  it('holds PMax to the non-brand threshold even when the name says Brand', () => {
    // 7% clears the 5% brand threshold but not the 10% non-brand one PMax must always use.
    const days = Array.from({ length: 10 }, (_, i) =>
      day(100, 5000, 0.07, `2026-09-${String(i + 10)}`),
    );
    const brandTargets = [...TARGETS, { websiteId: 1, tierName: 'Brand', target: 0.05 }];
    const brandRaw = new Map([...RAW, ['Brand', 0.05]]);
    const of = (channelType: string) =>
      campaign({ name: '[SB] Tier Brand: Campaign', channelType, tierLabels: ['Brand'], days });

    expect(detect([of('PERFORMANCE_MAX')], brandTargets, brandRaw).findings).toHaveLength(0);
    expect(detect([of('SEARCH')], brandTargets, brandRaw).findings).toHaveLength(1);
  });

  it('sorts findings by the primary measure, not by lost share', () => {
    const small = campaign({
      campaignId: '2',
      resourceName: 'customers/999/campaigns/2',
      days: Array.from({ length: 10 }, (_, i) => day(11, 500, 0.7, `2026-09-${String(i + 10)}`)),
    });
    const { findings } = detect([small, campaign()], TARGETS, RAW);
    expect(findings[0]!.campaign.campaignId).toBe('1');
    expect(findings[0]!.avgLostImpressionShare).toBeLessThan(findings[1]!.avgLostImpressionShare);
  });
});
