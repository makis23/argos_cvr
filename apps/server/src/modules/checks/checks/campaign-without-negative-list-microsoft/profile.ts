// apps/server/src/modules/checks/checks/campaign-without-negative-list-microsoft/profile.ts
//
// How the issue detail and its AI analysis treat this check's issues (docs/CHECK_PORTING.md).

import type { IssueAnalysisCheckProfile } from '@argos/types';

export const campaignWithoutNegativeListMicrosoftProfile: IssueAnalysisCheckProfile = {
  payloadNotes: [
    'One issue per Active [SB] Microsoft Ads campaign with no negative keyword list associated (Campaign Management v13). The Microsoft twin of the Google check.',
    'Only whether a list is associated is tested; the list contents are never read, so a campaign associated with an empty list passes.',
    'payload.campaignId / campaignName / campaignType (display name, e.g. "Performance Max"); payload.accountId: the Microsoft Ads account (digits).',
    'payload.negativeListsAvailable: names of the negative keyword lists the account owns. Usually the fix is associating one of these; an empty list means one has to be created first.',
    'payload.cost30d: campaign spend over the last 30 days, in the account currency.',
    'Microsoft keeps no change history Argos can read, so when a list was removed cannot be shown.',
    'Severity: high at a 30-day cost of 1,000 or more, medium below.',
    'Measures: cost_30d (primary), negative_lists_available.',
    'issue.firstSeen is when this check first found the problem; the check is new, so the problem may be older.',
  ].join('\n'),
  // Microsoft Ads has no change history in Argos.
  changeResourceTypes: [],
  products: null,
};
