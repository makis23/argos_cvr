// apps/server/src/modules/checks/checks/duplicate-reporting-label/profile.ts
//
// How the issue detail and its AI analysis treat this check's issues (docs/CHECK_PORTING.md).

import type { IssueAnalysisCheckProfile } from '@argos/types';

export const duplicateReportingLabelProfile: IssueAnalysisCheckProfile = {
  payloadNotes: [
    'One issue per Google Ads account where at least one ENABLED campaign carries two or more labels starting "reporting_" (case-sensitive). Each campaign should carry exactly one: it names the COS tier, and every cost-of-sale alert groups spend by it. Two labels put the campaign in two tiers, so tier totals are wrong, and no alert reports an error.',
    'payload.campaigns: the ENABLED campaigns at fault, each with campaignId, campaignName, status, reportingLabels (full names) and spend30d (account currency; null when the cost read failed — spendUnavailableReason says why).',
    'payload.inactiveCampaigns: paused or removed campaigns that also carry duplicates. Not the issue, but resuming one adds it.',
    'payload.labelReaders: alerts and screens known to read reporting_ labels; their tier numbers were distorted while this was open.',
    'The fix is a label edit: keep the label for the tier the campaign belongs to (the campaign name usually says) and remove the other reporting_ label(s). Never remove non-reporting labels.',
    'Label edits are not in Google Ads change history, so who added the second label cannot be shown.',
    'Measures: duplicate_campaign_count (ENABLED campaigns, 1 or more), affected_spend_30d (their combined 30-day cost; absent when unread, 0 when they have not spent).',
    'issue.firstSeen is when this check first found the problem; the check is new, so the labels may have been doubled long before.',
  ].join('\n'),
  changeResourceTypes: ['CAMPAIGN'],
  products: null,
};
