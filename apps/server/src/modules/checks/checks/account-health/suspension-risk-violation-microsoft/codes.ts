// apps/server/src/modules/checks/checks/account-health/suspension-risk-violation-microsoft/codes.ts
//
// The listed editorial reason codes and their tiers, decided by Andrew on 6 October 2026
// (spec, "The code list"): egregious-adjacent codes plus drug, supplement and pharmacy codes.
// Messages are quoted from Microsoft's published Editorial Reason Codes list.
//
// Microsoft returns numbers, never policy names, so these are matched as numbers. Any code not
// here is recorded on the run and in the payload, never flagged. That deliberately covers:
//   - the ~80 "Our Editorial Team is reviewing this content" codes (a pending review is not a
//     violation);
//   - the shared generic message codes 5, 32, 59, 64, 65, 90, 350, 353, 354, 8364 and 8376,
//     which cannot be told apart from editorial noise;
//   - the weapons codes (22, 107, 166, 277-280, 8240), left out on purpose: today's code-22
//     entries sit on a binding-machine seller, a scaffolding store, a workwear brand and an
//     orchard supplier, which reads as tools and knives rather than weapons risk. This is a
//     deliberate difference from the Google check, which lists GUNS and OTHER_WEAPONS;
//   - codes missing from Microsoft's published list. The portfolio carries 8675, 8681 and 8729.

import type { SuspensionRiskTier } from '@argos/types';

interface ListedCode {
  tier: SuspensionRiskTier;
  /** Microsoft's published message, quoted. */
  message: string;
  /** One or two words for the title, so it names the policies rather than counting them. */
  theme: string;
}

const COUNTERFEIT = 'does not allow the advertising of counterfeit goods';
const DECEPTIVE =
  'ad or site content that attempts to mislead site visitors, or can be reasonably perceived as being deceptive, fraudulent, or possibly harmful';
const CIRCUMVENTING =
  'products or services whose purpose is to enable users to bypass or deceive a public system, regulation, procedure, or individual';
const UNWANTED_SOFTWARE =
  "installs, copies, or downloads programs without the search user's express prior consent";
const PHARMACY = 'Prescription drug advertisers must hold pharmacy certification for each market';
const ILLEGAL_SUBSTANCES =
  'facilitates the distribution of illegal substances or substances whose primary purpose is mind alteration';
const SUPPLEMENTS =
  'any supplement where there is reason to believe that the product could present significant health risks';

export const LISTED_CODES: Record<number, ListedCode> = {
  // ── Egregious tier: Microsoft suspends on detection, without warning ───────
  275: { tier: 'egregious', message: COUNTERFEIT, theme: 'counterfeit goods' },
  381: { tier: 'egregious', message: COUNTERFEIT, theme: 'counterfeit goods' },
  382: { tier: 'egregious', message: COUNTERFEIT, theme: 'counterfeit goods' },
  268: { tier: 'egregious', message: DECEPTIVE, theme: 'deceptive content' },
  266: { tier: 'egregious', message: CIRCUMVENTING, theme: 'circumventing systems' },
  369: { tier: 'egregious', message: CIRCUMVENTING, theme: 'circumventing systems' },
  370: { tier: 'egregious', message: CIRCUMVENTING, theme: 'circumventing systems' },
  161: { tier: 'egregious', message: UNWANTED_SOFTWARE, theme: 'unwanted software' },
  262: { tier: 'egregious', message: UNWANTED_SOFTWARE, theme: 'unwanted software' },
  8174: {
    tier: 'egregious',
    message: 'distributing software that you are not authorized to distribute',
    theme: 'unwanted software',
  },
  8163: {
    tier: 'egregious',
    message:
      'promoting online technical support for products or services that you do not directly own',
    theme: 'third-party tech support',
  },
  // Pharmacy certification: egregious on the Google check too (PRESCRIPTION_DRUG_SALE).
  14: { tier: 'egregious', message: PHARMACY, theme: 'pharmacy certification' },
  40: { tier: 'egregious', message: PHARMACY, theme: 'pharmacy certification' },
  109: { tier: 'egregious', message: PHARMACY, theme: 'pharmacy certification' },
  149: { tier: 'egregious', message: PHARMACY, theme: 'pharmacy certification' },
  150: { tier: 'egregious', message: PHARMACY, theme: 'pharmacy certification' },
  366: { tier: 'egregious', message: PHARMACY, theme: 'pharmacy certification' },

  // ── Three-strikes tier: one strike already suspends every ad in the account ─
  28: {
    tier: 'three_strikes',
    message: 'does not allow the promotion of drugs and related paraphernalia',
    theme: 'drugs',
  },
  110: { tier: 'three_strikes', message: ILLEGAL_SUBSTANCES, theme: 'drugs' },
  140: { tier: 'three_strikes', message: ILLEGAL_SUBSTANCES, theme: 'drugs' },
  139: { tier: 'three_strikes', message: 'Drug content.', theme: 'drugs' },
  271: { tier: 'three_strikes', message: SUPPLEMENTS, theme: 'risky supplements' },
  375: { tier: 'three_strikes', message: SUPPLEMENTS, theme: 'risky supplements' },
  376: { tier: 'three_strikes', message: SUPPLEMENTS, theme: 'risky supplements' },
};
