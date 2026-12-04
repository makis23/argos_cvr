// apps/server/src/modules/checks/checks/high-budget-ratio/check.test.ts
//
// The rule, and the two decisions the spec says the check turns on: the divisor is days the
// campaign SPENT, and the suggested budget is three times spend rather than five.

import { describe as group, expect, it } from 'vitest';
import type { HighBudgetRatioCampaign } from '@argos/types';
import {
  averageDailySpend,
  detect,
  endDatePassed,
  MIN_DAILY_BUDGET,
  MIN_DAYS_WITH_SPEND,
  NO_END_DATE,
  RATIO_THRESHOLD,
  SUGGESTED_MULTIPLE,
} from './detect';

const TODAY = '2026-10-09';

const days = (costs: number[]) =>
  costs.map((cost, i) => ({ date: `2026-09-${String(11 + i).padStart(2, '0')}`, cost }));

const campaign = (over: Partial<HighBudgetRatioCampaign> = {}): HighBudgetRatioCampaign => ({
  campaignId: '1',
  resourceName: 'customers/999/campaigns/1',
  name: '[SB] Tier B: Shopping MV Products',
  channelType: 'SHOPPING',
  dailyBudget: 7000,
  sharedBudget: false,
  endDate: `${NO_END_DATE} 00:00:00`,
  days: days([800, 804]),
  ...over,
});

group('endDatePassed', () => {
  it('treats the 2037 sentinel as no end date', () => {
    expect(endDatePassed(`${NO_END_DATE} 00:00:00`, TODAY)).toBe(false);
    expect(endDatePassed(null, TODAY)).toBe(false);
  });

  it('is true only for a date already behind today', () => {
    expect(endDatePassed('2026-09-30 00:00:00', TODAY)).toBe(true);
    expect(endDatePassed('2026-12-31 00:00:00', TODAY)).toBe(false);
  });
});

group('averageDailySpend', () => {
  it('divides by the days the campaign spent, not the days in the window', () => {
    // Four spending days of $20 across a 49-day window is $20, not $1.63.
    expect(averageDailySpend(campaign({ days: days([20, 20, 20, 20]) }))).toBe(20);
  });
});

group('detect', () => {
  it('raises the portfolio case and ranks by dollars', () => {
    const { findings } = detect([campaign()], TODAY);
    expect(findings).toHaveLength(1);
    const found = findings[0]!;
    expect(found.avgDailySpend).toBe(802);
    expect(found.budgetRatio).toBeCloseTo(8.73, 2);
    expect(found.excessDailyBudget).toBeCloseTo(7000 - 3 * 802, 6);
  });

  it('suggests three times spend, not the threshold, so following the advice does not re-raise', () => {
    expect(SUGGESTED_MULTIPLE).toBe(3);
    const { findings } = detect([campaign()], TODAY);
    const suggested = findings[0]!.suggestedDailyBudget;
    // Taking the advice leaves the campaign at 3.0, well under the threshold of 5.
    expect(suggested / findings[0]!.avgDailySpend).toBeCloseTo(3, 6);
    expect(suggested / findings[0]!.avgDailySpend).toBeLessThan(RATIO_THRESHOLD);
  });

  it('does not raise at exactly the threshold', () => {
    const { findings } = detect([campaign({ dailyBudget: 100, days: days([20, 20]) })], TODAY);
    expect(findings).toHaveLength(0);
  });

  it('records a shared budget rather than raising it', () => {
    // No single campaign owns the budget, so the ratio is not actionable.
    const { findings, skipped } = detect([campaign({ sharedBudget: true })], TODAY);
    expect(findings).toHaveLength(0);
    expect(skipped[0]!.reason).toBe('shared_budget');
  });

  it('records a budget under the floor', () => {
    expect(MIN_DAILY_BUDGET).toBe(10);
    const { findings, skipped } = detect([campaign({ dailyBudget: 9, days: days([1, 1]) })], TODAY);
    expect(findings).toHaveLength(0);
    expect(skipped[0]!.reason).toBe('budget_below_floor');
  });

  it('records a campaign past its end date, which cannot overspend', () => {
    const { findings, skipped } = detect([campaign({ endDate: '2026-09-30 00:00:00' })], TODAY);
    expect(findings).toHaveLength(0);
    expect(skipped[0]!.reason).toBe('end_date_passed');
  });

  it('records a campaign with only one spending day', () => {
    expect(MIN_DAYS_WITH_SPEND).toBe(2);
    const { findings, skipped } = detect([campaign({ days: days([5]) })], TODAY);
    expect(findings).toHaveLength(0);
    expect(skipped[0]!.reason).toBe('too_few_spending_days');
  });

  it('sorts by excess dollars rather than by ratio', () => {
    // 456x on a $207 budget is worth far less than 8.7x on a $7,000 one.
    const mojo = campaign({
      campaignId: '2',
      resourceName: 'customers/999/campaigns/2',
      name: '[SB] Tier B: Shopping (General, Mobile)',
      dailyBudget: 207,
      days: days([0.45, 0.46]),
    });
    const { findings } = detect([mojo, campaign()], TODAY);
    expect(findings[0]!.campaign.campaignId).toBe('1');
    expect(findings[0]!.budgetRatio).toBeLessThan(findings[1]!.budgetRatio);
  });
});
