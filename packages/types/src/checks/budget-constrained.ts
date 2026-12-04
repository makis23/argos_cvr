// packages/types/src/checks/budget-constrained.ts
//
// Types for the budget-constrained check (paid_search.budget_constrained): one target per Google
// Ads account (GoogleAdsAccountTarget), one issue per ENABLED campaign that is losing impressions
// to its own budget while converting better than its cost-of-sale target.

/** A campaign's daily row, after the API's `metrics.cost_micros > 0` filter. */
export interface BudgetConstrainedDay {
  date: string;
  cost: number;
  conversionValue: number;
  /** Null on days Google reports no value, especially recent ones and on Shopping. */
  budgetLostImpressionShare: number | null;
}

/** One ENABLED SEARCH / SHOPPING / PERFORMANCE_MAX campaign over the window. */
export interface BudgetConstrainedCampaign {
  campaignId: string;
  /** customers/{customer_id}/campaigns/{campaign_id} — the issue's entity id. */
  resourceName: string;
  name: string;
  /** 'SEARCH' | 'SHOPPING' | 'PERFORMANCE_MAX'. */
  channelType: string;
  dailyBudget: number;
  /** reporting_ tier names with the prefix stripped — the reporting_targets key. */
  tierLabels: string[];
  days: BudgetConstrainedDay[];
}

/** A usable cost-of-sale target: a tier name on a website, with the website it came from. */
export interface BudgetConstrainedTierTarget {
  websiteId: number;
  tierName: string;
  /** A fraction, e.g. 0.11 for an 11% target. Never 0, and never 1 or more. */
  target: number;
}

/** Why a campaign past the threshold was not raised. Recorded, never flagged. */
export type BudgetConstrainedSkipReason =
  | 'no_target'
  | 'excluded_tier_marker'
  | 'no_revenue'
  | 'cos_near_target';

export interface BudgetConstrainedSkipped {
  campaignName: string;
  reason: BudgetConstrainedSkipReason;
  /** The tier the target came from, when one matched. */
  tierName: string | null;
}

/** A campaign that qualifies, with everything the title, measures and payload need. */
export interface BudgetConstrainedFinding {
  campaign: BudgetConstrainedCampaign;
  /** Mean over days where Google reported a value; null days are not counted as zero. */
  avgLostImpressionShare: number;
  /** 0.05 for brand, 0.10 for non-brand and PMax. */
  threshold: number;
  isBrand: boolean;
  avgDailySpend: number;
  currentCos: number;
  targetCos: number;
  tierName: string;
  websiteId: number;
  /** Average daily spend x (clamped share / (1 - clamped share)). The primary measure. */
  impliedExtraDailySpend: number;
  /** Target minus current cost of sale, in percentage points. */
  cosHeadroom: number;
  daysWithShare: number;
}

/** Stored as the budget_constrained issue payload. */
export interface BudgetConstrainedPayload {
  accountId: string;
  clientName: string;
  websiteName: string;
  campaignId: string;
  campaignName: string;
  channelType: string;
  /** Deep link to the campaign's settings in Google Ads. */
  campaignUrl: string;
  avgLostImpressionShare: number;
  daysWithShare: number;
  daysInWindow: number;
  currentDailyBudget: number;
  avgDailySpend: number;
  /** Current budget plus the implied extra, rounded — what to raise towards. */
  suggestedDailyBudget: number;
  currentCos: number;
  targetCos: number;
  /** The reporting_ label the target was matched on. */
  tierName: string;
  /**
   * Campaigns past the threshold on this account that were not raised, and why. Without this the
   * gaps are silent: a tier whose target is missing or marked ExCOS simply vanishes.
   */
  skipped: BudgetConstrainedSkipped[];
}

/** What `detect` concluded for one account. */
export interface BudgetConstrainedDetection {
  findings: BudgetConstrainedFinding[];
  /** Campaigns past the share threshold that were not raised, and why. */
  skipped: BudgetConstrainedSkipped[];
}

/** The account's cost-of-sale targets, as the check reads them. */
export interface BudgetConstrainedTierTargets {
  /** Usable targets, pinned website first so a shared account resolves to the pinned one. */
  usable: BudgetConstrainedTierTarget[];
  /** Every tier name to its raw numeric target, including the >= 1 markers that are rejected. */
  raw: Map<string, number>;
  /** False when the website has no rows at all, which the caller records as a partial run. */
  anyRows: boolean;
}
