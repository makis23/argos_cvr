// apps/server/src/modules/checks/checks/budget-constrained/profile.ts
//
// How the issue detail and its AI analysis treat this check's issues (docs/CHECK_PORTING.md).
// No shared sources: the cause is the campaign's own budget, which the payload already carries.

import type { IssueAnalysisCheckProfile } from '@argos/types';

export const budgetConstrainedProfile: IssueAnalysisCheckProfile = {
  payloadNotes: [
    'One issue per ENABLED Search, Shopping or Performance Max Google Ads campaign that is losing impressions to its own budget over the last 30 days while converting better than its cost-of-sale target.',
    'payload.avgLostImpressionShare: search impression share lost to budget, averaged over the days Google reported a value (payload.daysWithShare of payload.daysInWindow; days without a value are not counted as zero). It must reach 5% for brand campaigns and 10% for non-brand and Performance Max.',
    'payload.currentCos / targetCos are fractions (0.05 = 5%). targetCos comes from reporting_targets for the campaign\'s reporting_ tier (payload.tierName). A campaign is only raised when it converts inside its target.',
    'payload.currentDailyBudget / avgDailySpend; payload.suggestedDailyBudget = current budget plus the implied extra spend, rounded: what to raise towards. payload.campaignUrl opens the campaign settings.',
    'payload.skipped: other campaigns on the account past the share threshold that were not raised, and why (no_target, excluded_tier_marker, no_revenue, cos_near_target). A tier with no target or an ExCOS marker drops out here instead of raising.',
    'The check does not look at the account\'s monthly budget: raising the campaign may not fit the account. Check headroom before raising.',
    'Budget changes appear in change history as CAMPAIGN_BUDGET; a recent cut there is a likely cause.',
    'Severity: high when the implied extra daily spend is 500 or more, medium below.',
    'Measures: implied_extra_daily_spend (primary), budget_lost_impression_share, cos_headroom (target minus current cost of sale, as a fraction).',
    'issue.firstSeen is when this check first found the constraint; the check is new, so it may be older.',
  ].join('\n'),
  changeResourceTypes: ['CAMPAIGN_BUDGET', 'CAMPAIGN', 'CAMPAIGN_CRITERION'],
  products: null,
};
