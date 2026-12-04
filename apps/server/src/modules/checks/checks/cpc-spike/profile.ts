// apps/server/src/modules/checks/checks/cpc-spike/profile.ts
//
// How the issue detail and its AI analysis treat this check's issues (docs/CHECK_PORTING.md).

import type { CpcSpikePayload, IssueAnalysisCheckProfile } from '@argos/types';
import { daysBefore } from '../../services/profile';

export const cpcSpikeProfile: IssueAnalysisCheckProfile = {
  payloadNotes: [
    'One issue per enabled non-Performance Max Google Ads campaign whose cost per click over the last 7 days (payload.windowStart–windowEnd, ending yesterday UTC) is at least 30% above its prior 30-day baseline (from payload.baselineStart), on at least 100 clicks, and at least 1.645 standard deviations above the baseline daily CPC (payload.zScore; null = fewer than 7 baseline days with clicks, so the test was skipped; 999 = flat baseline).',
    'payload.cpcCurrent / cpcBaseline / cpcChangePct; payload.extraSpend7d = what the detection clicks cost above the baseline price.',
    'payload.vpcCurrent / vpcBaseline / vpcChangePct: revenue per click. Steady VPC with rising CPC = auction/bid story; falling VPC = revenue side (landing page, pricing, tracking) — do not recommend a bid change then.',
    'payload.trend: first two days vs last two of the window (rising / recovering / stable); payload.consecutiveDaysElevated: trailing days more than 30% above baseline.',
    'payload.cos / targetCos / cosRatio are fractions (0.05 = 5%). targetSource "label" = matched reporting_ label tier (payload.tierName); "blended" = average of every tier on the site (a labelling gap); null = no target.',
    'payload.lagAdjusted: recent revenue was grossed up by conversion_lag_automation factors; false = unadjusted, which overstates cost of sale. payload.cosUnavailableReason set = targets or lag unreadable, severity forced low.',
    'payload.isBrandCampaign (by name): a brand CPC rise often means a competitor bidding on the brand.',
    'A campaign with very few baseline days (zScore null) may simply be new; treat a spike there with caution.',
    'Severity: high = CPC ≥ +50% and COS ≥ 1.5× target; medium = COS above target; low = COS ≥ 0.8× target or no target/revenue.',
    'Measures: extra_spend_7d, cpc_change_pct, cos_ratio (absent without revenue/target), vpc_change_pct (absent when a window earned nothing).',
    'The baseline rolls: a persisting spike is absorbed and the issue closes with nothing fixed. issue.firstSeen is when this check first saw it; the check is new.',
  ].join('\n'),
  changeResourceTypes: ['CAMPAIGN', 'CAMPAIGN_BUDGET', 'AD_GROUP', 'AD_GROUP_CRITERION', 'AD_GROUP_BID_MODIFIER', 'CAMPAIGN_CRITERION'],
  products: null,
  sources: [
    {
      // Did a competitor enter or bid harder? Detection window against the baseline before it.
      // The API only has Search auction insights.
      source: 'google_ads_auction_insights',
      params: (issue) => {
        const p = issue.payload as CpcSpikePayload;
        if (p?.channelType !== 'SEARCH' || !p.campaignId) return null;
        return {
          customerId: p.customerId,
          campaignId: p.campaignId,
          current: { from: p.windowStart, to: p.windowEnd },
          baseline: { from: p.baselineStart, to: daysBefore(p.windowStart, 1) },
        };
      },
    },
    {
      // Which searches the expensive clicks came from in the detection window.
      source: 'google_ads_search_terms',
      params: (issue) => {
        const p = issue.payload as CpcSpikePayload;
        if (!p?.campaignId) return null;
        return { customerId: p.customerId, campaignIds: [p.campaignId], range: { from: p.windowStart, to: p.windowEnd } };
      },
    },
  ],
};
