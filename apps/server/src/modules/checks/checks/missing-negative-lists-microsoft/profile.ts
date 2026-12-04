// apps/server/src/modules/checks/checks/missing-negative-lists-microsoft/profile.ts
//
// How the issue detail and its AI analysis treat this check's issues (docs/CHECK_PORTING.md).

import type { IssueAnalysisCheckProfile } from '@argos/types';

export const missingNegativeListsMicrosoftProfile: IssueAnalysisCheckProfile = {
  payloadNotes: [
    'One issue per Microsoft Ads account that does not hold one of the two standard negative keyword lists: "[SB] Standard Branded Negation List" and "[SB] Account Wide Negatives".',
    'The rule reads list NAMES, never their contents: a list with the right name and no keywords passes, and renaming a list opens or closes the issue with nothing else changing.',
    'A name satisfies a requirement when it contains the standard phrase (the branded list also accepts "standard branded negative list") and none of the disqualifying words (minor, temporary, archived, legacy, phrase match…).',
    'payload.missing: the standard names that are absent. payload.listsPresent: every negative keyword list on the account, so "no such list" and "named differently" can be told apart.',
    'payload.disqualified: names that carried a required phrase but also a disqualifying word, with the word. payload.satisfiedBy: the name meeting each requirement that is met.',
    'Usually the fix is creating the list under Shared Library with the standard name and associating it with the campaigns; when listsPresent has a near-match, renaming it may be the fix instead.',
    'Microsoft keeps no change history Argos can read, so when a list was removed or renamed cannot be shown.',
    'Severity: high when both lists are missing, medium when one is.',
    'Measures: missing_list_count (primary), negative_lists_present.',
  ].join('\n'),
  // Microsoft Ads has no change history in Argos.
  changeResourceTypes: [],
  products: null,
};
