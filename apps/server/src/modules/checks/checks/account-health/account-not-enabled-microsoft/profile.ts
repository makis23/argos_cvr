// apps/server/src/modules/checks/checks/account-health/account-not-enabled-microsoft/profile.ts
//
// How the issue detail and its AI analysis treat this check's issues (docs/CHECK_PORTING.md).

import type { IssueAnalysisCheckProfile } from '@argos/types';

export const accountNotEnabledMicrosoftProfile: IssueAnalysisCheckProfile = {
  payloadNotes: [
    'One issue per Microsoft Ads account that is suspended, inactive or paused for a reason that is not billing, read from Customer Management GetAccount. Nothing on the account serves. Billing pauses and holds are the Microsoft Payment Problem check\'s, not this one.',
    'payload.status: "paused by user", "suspended" or "inactive"; payload.lifeCycleStatus / pauseReason / financialStatus as Microsoft returned them (PauseReason 1 = user, 2 = billing service, 4 = both).',
    'payload.campaignsStopped: campaigns whose own status is Active, i.e. what would be serving; null when the count could not be read (countUnavailableReason says why).',
    'payload.firstSeenNotEnabled: the date (UTC) this check first saw the account not serving. The API carries no suspension reason; a person has to read the notice in Microsoft Advertising.',
    'payload.websites: every website the account serves. One reinstatement fixes all of them.',
    'A client may pause or close an account deliberately; Argos cannot tell intent from the API.',
    'Severity: always critical.',
    'Measures: days_not_enabled (primary, since first_seen), campaigns_stopped (absent when unread).',
  ].join('\n'),
  // Microsoft Ads has no change history in Argos.
  changeResourceTypes: [],
  products: null,
};
