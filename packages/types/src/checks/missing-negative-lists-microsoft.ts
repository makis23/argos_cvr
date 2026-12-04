// packages/types/src/checks/missing-negative-lists-microsoft.ts
//
// Types for the missing-negative-lists-microsoft check
// (paid_search.missing_negative_lists_microsoft): one target per Microsoft Ads account
// (MicrosoftAdsAccountTarget), one issue per account missing either of the two standard
// negative keyword lists.
//
// The rule reads list NAMES and never their contents, so these types carry names throughout.
// An empty list with the right name satisfies the requirement.

/** The two lists StatBid applies to every account. The value is the standard name. */
export type MicrosoftStandardNegativeList =
  | '[SB] Standard Branded Negation List'
  | '[SB] Account Wide Negatives';

/** A negative keyword list as returned by GetSharedEntities. */
export interface MicrosoftNegativeList {
  name: string;
  /** How many campaigns the list is associated with; null when Microsoft omits it. */
  associations: number | null;
}

/** A list whose name carries a required phrase but also a disqualifying word. */
export interface MicrosoftDisqualifiedList {
  name: string;
  /** The standard list whose requirement this name would otherwise have satisfied. */
  standard: MicrosoftStandardNegativeList;
  /** The disqualifying word found in the normalised name, e.g. 'minor'. */
  word: string;
}

/** What the rule concluded for one account. */
export interface MicrosoftMissingNegativeListsDetection {
  missing: MicrosoftStandardNegativeList[];
  /** The name that satisfied each requirement, for the ones that are satisfied. */
  satisfiedBy: Array<{ standard: MicrosoftStandardNegativeList; name: string }>;
  disqualified: MicrosoftDisqualifiedList[];
}

/** Stored as the missing_negative_lists_microsoft issue payload. */
export interface MicrosoftMissingNegativeListsPayload {
  /** Microsoft Ads customer account id (bing_accounts.id, digits only). It is also the entity id. */
  accountId: string;
  clientName: string;
  websiteName: string;
  /** The standard names of the lists that are absent. */
  missing: MicrosoftStandardNegativeList[];
  /**
   * Every negative keyword list on the account, by name. Without this a reader cannot tell
   * "no such list" from "named differently", which is the whole difficulty of this check.
   */
  listsPresent: string[];
  /** Names that carried a required phrase but were disqualified, and the word that did it. */
  disqualified: MicrosoftDisqualifiedList[];
  /** The name satisfying each requirement that is met, so a false pass is visible in the payload. */
  satisfiedBy: Array<{ standard: MicrosoftStandardNegativeList; name: string }>;
}
