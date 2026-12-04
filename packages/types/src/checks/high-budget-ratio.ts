// packages/types/src/checks/high-budget-ratio.ts
//
// Types for the high-budget-ratio check (paid_search.high_budget_ratio): one target per Google Ads
// account (GoogleAdsAccountTarget), one issue per ENABLED non-PMax campaign whose daily budget is
// more than five times what it actually spends on a day it runs.

export interface HighBudgetRatioDay {
  date: string;
  cost: number;
}

export interface HighBudgetRatioCampaign {
  campaignId: string;
  /** customers/{customer_id}/campaigns/{campaign_id} — the issue's entity id. */
  resourceName: string;
  name: string;
  /** 'SEARCH' | 'SHOPPING' | … — never 'PERFORMANCE_MAX', which the query excludes. */
  channelType: string;
  dailyBudget: number;
  /** A campaign on a shared budget is dropped: no single campaign owns the budget. */
  sharedBudget: boolean;
  /** Google returns 2037-12-30 for "no end date", which is not a passed end date. */
  endDate: string | null;
  /** Only days with spend: the query filters on cost_micros > 0. */
  days: HighBudgetRatioDay[];
}

/** Why a campaign was not raised. Recorded so the gaps are visible rather than silent. */
export type HighBudgetRatioSkipReason =
  | 'shared_budget'
  | 'budget_below_floor'
  | 'end_date_passed'
  | 'too_few_spending_days';

export interface HighBudgetRatioSkipped {
  campaignName: string;
  reason: HighBudgetRatioSkipReason;
}

export interface HighBudgetRatioFinding {
  campaign: HighBudgetRatioCampaign;
  /** Total cost over the number of days the campaign SPENT, not over the window. */
  avgDailySpend: number;
  daysWithSpend: number;
  /** Daily budget divided by average daily spend. Always above 5. */
  budgetRatio: number;
  /** Daily budget minus three times average daily spend. The primary measure. */
  excessDailyBudget: number;
  /** Three times average daily spend, rounded. Not five: following the advice must not re-raise. */
  suggestedDailyBudget: number;
}

/** Stored as the high_budget_ratio issue payload. */
export interface HighBudgetRatioPayload {
  accountId: string;
  clientName: string;
  websiteName: string;
  campaignId: string;
  campaignName: string;
  channelType: string;
  campaignUrl: string;
  currentDailyBudget: number;
  avgDailySpend: number;
  daysWithSpend: number;
  daysInWindow: number;
  budgetRatio: number;
  suggestedDailyBudget: number;
  skipped: HighBudgetRatioSkipped[];
}

export interface HighBudgetRatioDetection {
  findings: HighBudgetRatioFinding[];
  skipped: HighBudgetRatioSkipped[];
}
