// apps/server/src/modules/checks/checks/duplicate-reporting-label-microsoft/profile.ts
//
// How the issue detail and its AI analysis treat this check's issues (docs/CHECK_PORTING.md).

import type { IssueAnalysisCheckProfile } from '@argos/types';

export const duplicateReportingLabelMicrosoftProfile: IssueAnalysisCheckProfile = {
  payloadNotes: [
    'One issue per Microsoft Ads account where at least one Active campaign carries two or more reporting_ labels, read from Campaign Management v13 (every campaign, no date window). Its spend is counted under more than one tier by every cost-of-sale alert grouping by reporting_ label.',
    'payload.campaigns: the Active campaigns with duplicates — id, name, Microsoft status, every reporting_ label (HTML-decoded), spend30d.',
    'payload.inactiveCampaigns: non-Active campaigns with duplicates (Paused, BudgetPaused, BudgetAndManualPaused, Suspended). They do not raise the issue; BudgetPaused ones can still spend once budget frees up. Resuming any adds it to the issue.',
    'payload.campaignsChecked: campaigns read on the account. payload.spendUnavailableReason: why spend30d is null (the run was partial).',
    'payload.websites: every website the account serves.',
    'The campaign name usually says which tier is right. Microsoft keeps no change history Argos can read, so who added the second label is unknown.',
    'Measures: duplicate_campaign_count (Active campaigns only, 1 or more), affected_spend_30d (sum of their Last30Days spend; absent on a partial run).',
  ].join('\n'),
  // Microsoft Ads has no change history in Argos.
  changeResourceTypes: [],
  products: null,
};
