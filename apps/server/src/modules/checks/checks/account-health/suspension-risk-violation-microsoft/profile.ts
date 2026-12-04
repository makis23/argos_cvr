// apps/server/src/modules/checks/checks/account-health/suspension-risk-violation-microsoft/profile.ts
//
// How the issue detail and its AI analysis treat this check's issues (docs/CHECK_PORTING.md).

import type { IssueAnalysisCheckProfile } from '@argos/types';

export const suspensionRiskViolationMicrosoftProfile: IssueAnalysisCheckProfile = {
  payloadNotes: [
    'One issue per Microsoft Ads account where a live ad, keyword, asset group or ad extension (account, campaign or ad group level) carries an editorial reason code Microsoft issues strikes or immediate suspensions for. Item-level disapprovals are the only early signal the API exposes; no field names a strike.',
    'Microsoft enforces harder than Google: a first strike suspends every ad in the account, with no fixed end.',
    'payload.codes: each listed reason code found, with its tier — "three_strikes" or "egregious" (suspension on detection, without warning) — Microsoft\'s message and how many live items carry it.',
    'payload.samples: up to 20 rows, one per item and code (surface, campaign, group, item id, editorial status: Disapproved or ActiveLimited); payload.rowsBeyondSample counts the rest.',
    'payload.unlistedCodes: codes on live items that are not on the list (some are missing from Microsoft\'s published list); recorded for review, never flagged.',
    'payload.failedSurfaces: surfaces that failed on a partial run; the counts cover only the others, so they are a floor.',
    'Microsoft keeps no change history Argos can read, so when the items were edited cannot be shown.',
    'Severity: high for any egregious code or two or more items; medium for one item with three-strikes codes only.',
    'Measures: live_items_affected (primary), listed_codes_affected.',
  ].join('\n'),
  // Microsoft Ads has no change history in Argos.
  changeResourceTypes: [],
  products: null,
};
