// apps/server/src/modules/checks/checks/high-budget-ratio/detect.ts
//
// The rule, kept pure so it can be tested without the API.
// Spec: https://statbid.atlassian.net/wiki/spaces/sb/pages/963772461

import type {
  HighBudgetRatioCampaign,
  HighBudgetRatioDetection,
  HighBudgetRatioFinding,
  HighBudgetRatioSkipped,
} from '@argos/types';

/** Spec, Calculation Steps. Andrew's Q4: ship flat at 5x and revisit after 30 days of real data. */
export const RATIO_THRESHOLD = 5;

/** Andrew's Q7: below this the saving is not worth a message. */
export const MIN_DAILY_BUDGET = 10;

/** Andrew's Q5: a new or just-reopened campaign shows a huge ratio on one day of data. */
export const MIN_DAYS_WITH_SPEND = 2;

/**
 * The suggestion is THREE times average spend, not five.
 *
 * Five is the raise threshold, so a specialist who follows the advice exactly lands on a ratio of
 * 5.0, one wobble from being flagged again — and average spend moves every week on a rolling
 * window, so the issue comes back. Three leaves the campaign at 3.0, which needs a 40% fall in
 * spend before it crosses the line. The legacy handler suggests five.
 */
export const SUGGESTED_MULTIPLE = 3;

/** Google returns this for "no end date". It is not a passed end date. */
export const NO_END_DATE = '2037-12-30';

/** True when the campaign has an end date that is already behind `today` ('YYYY-MM-DD'). */
export function endDatePassed(endDate: string | null, today: string): boolean {
  if (endDate === null) return false;
  const day = endDate.slice(0, 10);
  if (day === '' || day === NO_END_DATE) return false;
  return day < today;
}

/**
 * Average daily spend over the days the campaign SPENT, not over the days in the window.
 *
 * This is the decision the check turns on. Measured against the whole window instead, 14 more
 * campaigns are flagged and nine of them have a ratio of exactly 1.0 — they spent their entire
 * daily budget on every day they ran. Seven are week-long flash sales live for four to seven days
 * of the window. A budget is a daily ceiling, so the question is what the campaign does against it
 * on a day it is live.
 */
export function averageDailySpend(campaign: HighBudgetRatioCampaign): number {
  const spendingDays = campaign.days.filter((day) => day.cost > 0);
  if (spendingDays.length === 0) return 0;
  return spendingDays.reduce((sum, day) => sum + day.cost, 0) / spendingDays.length;
}

export function detect(
  campaigns: readonly HighBudgetRatioCampaign[],
  today: string,
): HighBudgetRatioDetection {
  const findings: HighBudgetRatioFinding[] = [];
  const skipped: HighBudgetRatioSkipped[] = [];

  for (const campaign of campaigns) {
    if (campaign.sharedBudget) {
      skipped.push({ campaignName: campaign.name, reason: 'shared_budget' });
      continue;
    }
    if (campaign.dailyBudget < MIN_DAILY_BUDGET) {
      skipped.push({ campaignName: campaign.name, reason: 'budget_below_floor' });
      continue;
    }
    if (endDatePassed(campaign.endDate, today)) {
      // ENABLED is not the same as running: a campaign past its end date serves nothing and
      // cannot overspend, whatever its budget says.
      skipped.push({ campaignName: campaign.name, reason: 'end_date_passed' });
      continue;
    }

    const spendingDays = campaign.days.filter((day) => day.cost > 0);
    if (spendingDays.length < MIN_DAYS_WITH_SPEND) {
      skipped.push({ campaignName: campaign.name, reason: 'too_few_spending_days' });
      continue;
    }

    const avgDailySpend = averageDailySpend(campaign);
    if (avgDailySpend <= 0) continue;

    const budgetRatio = campaign.dailyBudget / avgDailySpend;
    if (budgetRatio <= RATIO_THRESHOLD) continue;

    findings.push({
      campaign,
      avgDailySpend,
      daysWithSpend: spendingDays.length,
      budgetRatio,
      excessDailyBudget: campaign.dailyBudget - SUGGESTED_MULTIPLE * avgDailySpend,
      suggestedDailyBudget: Math.round(SUGGESTED_MULTIPLE * avgDailySpend),
    });
  }

  // By the dollars, not the ratio: 456x reads more alarming than 10x while being worth a
  // twenty-fourth as much.
  findings.sort((a, b) => b.excessDailyBudget - a.excessDailyBudget);
  return { findings, skipped };
}
