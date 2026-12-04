// apps/server/src/modules/checks/checks/account-health/advertiser-verification-incomplete/profile.ts
//
// How the issue detail and its AI analysis treat this check's issues (docs/CHECK_PORTING.md).

import type { IssueAnalysisCheckProfile } from '@argos/types';

export const advertiserVerificationIncompleteProfile: IssueAnalysisCheckProfile = {
  payloadNotes: [
    'One issue per Google Ads account where Google requires advertiser identity verification and it is not done: status PENDING_USER_ACTION (the client has not started) or FAILURE (Google rejected the submission). Only the client can complete it.',
    'payload.deadline: Google’s completion deadline as returned (account-local time), or null when none is set; deadlineNote explains a missing or unreadable one.',
    'payload.actionUrl: where the client completes verification.',
    'payload.websites: every website the account serves.',
    'The API only answers for accounts on monthly invoicing; card-billed accounts are never checked, so absence of an issue elsewhere is not evidence of compliance.',
    'Severity: high when Google rejected the submission or the deadline is 14 days away or less (overdue included); medium when it is further off or Google set none.',
    'Measures: days_until_deadline (calendar days, negative when overdue, absent with no deadline), days_open (since first_seen, 1 on the opening run).',
  ].join('\n'),
  // Verification is outside Google Ads change history.
  changeResourceTypes: [],
  products: null,
};
