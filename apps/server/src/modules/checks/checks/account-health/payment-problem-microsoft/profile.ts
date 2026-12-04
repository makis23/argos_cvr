// apps/server/src/modules/checks/checks/account-health/payment-problem-microsoft/profile.ts
//
// How the issue detail and its AI analysis treat this check's issues (docs/CHECK_PORTING.md).

import type { IssueAnalysisCheckProfile } from '@argos/types';

export const paymentProblemMicrosoftProfile: IssueAnalysisCheckProfile = {
  payloadNotes: [
    'One issue per Microsoft Ads account with a billing problem, read from Customer Management GetAccount. Voluntary pauses and suspensions are the Account Not Enabled (Microsoft) check\'s.',
    'payload.stage: "hold" (an Active account on a financial hold, Hold or TaxOnHold: still serving, but Microsoft may stop it) or "paused" (paused by billing: PauseReason 2 or 4, or a Pause with Hold; nothing serves).',
    'payload.lifeCycleStatus / financialStatus / pauseReason as Microsoft returned them.',
    'payload.firstSeenPaymentProblem: the date (UTC) this check first saw the problem.',
    'payload.accountUrl: the account in Microsoft Advertising (null when GetAccount returned no parent customer). payload.websites: every website the account serves.',
    'The fix is on the billing side (payment method, invoice, tax information); campaign settings cannot cause it.',
    'Severity: critical when paused, high on a hold.',
    'Measures: days_with_payment_problem (primary, since first_seen).',
  ].join('\n'),
  // Microsoft Ads has no change history in Argos.
  changeResourceTypes: [],
  products: null,
};
