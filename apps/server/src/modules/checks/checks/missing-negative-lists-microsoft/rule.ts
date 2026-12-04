// apps/server/src/modules/checks/checks/missing-negative-lists-microsoft/rule.ts
//
// The naming rule, kept pure so it can be tested without the API.
//
// This check tests a CONVENTION, not a state. It reads the names people typed into Microsoft
// Advertising and infers that the list exists. Three things follow, and they are on the spec:
// renaming a list opens or closes an issue with nothing changing in the account; a list with the
// right name and no keywords in it passes; and the convention itself can be wrong. That is why
// the payload carries every name on the account.
//
// Spec: https://statbid.atlassian.net/wiki/spaces/sb/pages/965869574

import type {
  MicrosoftDisqualifiedList,
  MicrosoftMissingNegativeListsDetection,
  MicrosoftNegativeList,
  MicrosoftStandardNegativeList,
} from '@argos/types';

/**
 * The required lists and the phrases that satisfy them, matched as substrings of the normalised
 * name.
 *
 * The branded list accepts two spellings. Measured 9 October 2026: Link Imaging's 2544740 carries
 * "[SB] Standard Branded Negative List" (Negative, not Negation), and that is the only name on the
 * account satisfying the requirement. The Google twin accepts "negation" only, which would raise a
 * false issue on that account. The two rules should unify on this one, not the other way round.
 */
export const REQUIRED: Array<{ standard: MicrosoftStandardNegativeList; phrases: string[] }> = [
  {
    standard: '[SB] Standard Branded Negation List',
    phrases: ['standard branded negation list', 'standard branded negative list'],
  },
  {
    standard: '[SB] Account Wide Negatives',
    phrases: ['account wide negatives'],
  },
];

/**
 * Any of these in a normalised name voids the match: the list exists but is not the standard one.
 *
 * Measured 9 October 2026 over every name in the portfolio, not only the accounts that were
 * already failing: 44 names carry a required phrase and 10 of them are disqualified, all Account
 * Wide Negatives variants. The rule changes no outcome today, because every account holding a
 * disqualified variant also holds a clean list. It is kept for the case that has not occurred yet.
 *
 * A ninth word, "non standard", is proposed on both this page and the Google twin and is NOT
 * applied here, because the convention it encodes has not been confirmed by its owner. Measured
 * effect if it is agreed: this check goes from 3 issues to 4. The new one is My Binding 189206024,
 * which satisfies the branded requirement on exactly one name — "[SB] Non-Standard ' [SB] Standard
 * Branded Negation List' - because of Binding101 Terms" — a list whose own name says it is not the
 * standard one. No account loses a clean list to the word: the portfolio's two other Non-Standard
 * names are already disqualified by "legacy". Adding it is one entry in this array, and it must be
 * added to the Google twin in the same change.
 */
export const DISQUALIFIERS = [
  'minor',
  'temporary',
  'presumed temporary',
  'archived',
  'legacy',
  'phrase match',
  'exact match',
  'broad match',
] as const;

/** Lowercase, hyphens to spaces, drop anything that is not a letter, digit or space, collapse, trim. */
export function normalise(name: string): string {
  return name
    .toLowerCase()
    .replace(/-/g, ' ')
    .replace(/[^a-z0-9 ]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Which required lists the account is missing, and why the near misses did not count. */
export function detect(
  lists: readonly MicrosoftNegativeList[],
): MicrosoftMissingNegativeListsDetection {
  const normalised = lists.map((list) => ({ name: list.name, norm: normalise(list.name) }));
  const missing: MicrosoftStandardNegativeList[] = [];
  const satisfiedBy: Array<{ standard: MicrosoftStandardNegativeList; name: string }> = [];
  const disqualified: MicrosoftDisqualifiedList[] = [];

  for (const { standard, phrases } of REQUIRED) {
    let satisfier: string | null = null;
    for (const list of normalised) {
      if (!phrases.some((phrase) => list.norm.includes(phrase))) continue;
      const word = DISQUALIFIERS.find((bad) => list.norm.includes(bad));
      if (word) disqualified.push({ name: list.name, standard, word });
      else if (satisfier === null) satisfier = list.name;
    }
    if (satisfier === null) missing.push(standard);
    else satisfiedBy.push({ standard, name: satisfier });
  }

  return { missing, satisfiedBy, disqualified };
}
