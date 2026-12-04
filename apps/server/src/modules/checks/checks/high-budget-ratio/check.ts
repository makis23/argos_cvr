// apps/server/src/modules/checks/checks/high-budget-ratio/check.ts
//
// High Budget To Spend Ratio: an ENABLED non-PMax campaign whose daily budget is more than five
// times what it actually spends on a day it runs. The money is parked rather than lost, which is
// why the issue class is opportunity. The mirror of Budget Constrained Campaign, which finds
// budgets small enough to cost impressions.
// Spec: https://statbid.atlassian.net/wiki/spaces/sb/pages/963772461
//
// Dry run, 9 October 2026: 161 campaigns considered and 30 raised, which reproduces the spec's
// funnel (161 considered, 29 raised on 2 October). The largest are Dungarees' Shopping MV Products
// at a $7,000 budget on $802 average spend and MojoMotoSport's Shopping (General, Mobile) at 456x.
//
// Two gates do nearly all the work and neither is in the ratio: 10 campaigns are under the $10
// budget floor and 6 are past their end date. Only 1 campaign portfolio-wide is on a shared budget.
//
// The measure is the dollars, not the ratio. 456x reads more alarming than 10x while being worth a
// twenty-fourth as much, so the board sorts by excess_daily_budget.
//
// Run outcomes (spec, Run Recording):
//   every google_accounts row ended within the last 7 days → success, no findings (closes)
//   the campaign query returned, including zero rows       → success
//   the campaign query failed                              → failed (thrown)
//   partial                                                → not reachable: one query, no Argos read
//
// Not resolved, flagged in the PR: the spec's largest open question is that PERFORMANCE_MAX is
// excluded, which is 38% of every enabled campaign, and the page records that as an open question
// rather than a decision. The severity band is also provisional, and Andrew's Q4 answer was to
// ship flat at 5x and revisit after 30 days of real data, which has not happened.

import type {
  CheckModule,
  CheckRunContext,
  GoogleAdsAccountTarget,
  HighBudgetRatioPayload,
  IssueCheckDefinition,
  IssueFinding,
  IssueRunResult,
} from '@argos/types';
import { log } from '../../../../utils/log';
import { listGoogleAdsAccountTargets } from '../../services/targets';
import { detect } from './detect';
import { campaignDays } from './services/google-ads';

const MODULE = 'high_budget_ratio';

/** Spec, Lookback Period: 49 days ending yesterday. Seven whole weeks. */
const WINDOW_DAYS = 49;

/** Spec, Severity Rule. Provisional; the same cut as the sibling budget checks. */
export const HIGH_EXCESS_DAILY = 500;

export const HIGH_BUDGET_RATIO: IssueCheckDefinition = {
  checkKey: 'paid_search.high_budget_ratio',
  module: 'paid_search',
  area: 'budget_spend',
  issueClass: 'opportunity',
  grain: 'campaign',
  sourceSystem: 'google_ads',
  primaryMeasureKey: 'excess_daily_budget',
  blocksTrust: false,
  blocksReports: [],
  staleAfterDays: 10,
  nextStep:
    'This campaign holds a daily budget far larger than it has ever planned to spend. Check the budget is ' +
    'deliberate; if it is not, bring it down towards the suggested figure in the payload.',
};

const iso = (date: Date) => date.toISOString().slice(0, 10);
const dollars = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
const round = (n: number, places = 2) => Math.round(n * 10 ** places) / 10 ** places;

async function evaluate(
  target: GoogleAdsAccountTarget,
  ctx: CheckRunContext,
): Promise<IssueRunResult> {
  const end = new Date(ctx.startedAt.getTime() - 86_400_000);
  const start = new Date(ctx.startedAt.getTime() - WINDOW_DAYS * 86_400_000);
  const sourceDataAsof = end;

  if (target.ended) {
    log.info(MODULE, `${target.customerId}: account ended in Client Management`);
    return { findings: [], sourceDataAsof };
  }

  const campaigns = await campaignDays(target.customerId, iso(start), iso(end));
  if (campaigns.length === 0) return { findings: [], sourceDataAsof };

  const { findings: detected, skipped } = detect(campaigns, iso(ctx.startedAt));

  const findings: IssueFinding[] = detected.map((found) => {
    const excess = round(found.excessDailyBudget);
    const payload: HighBudgetRatioPayload = {
      accountId: target.customerId,
      clientName: target.clientName,
      websiteName: target.websiteName,
      campaignId: found.campaign.campaignId,
      campaignName: found.campaign.name,
      channelType: found.campaign.channelType,
      campaignUrl: `https://ads.google.com/aw/campaigns/settings?campaignId=${found.campaign.campaignId}&__e=${target.customerId}`,
      currentDailyBudget: round(found.campaign.dailyBudget),
      avgDailySpend: round(found.avgDailySpend),
      daysWithSpend: found.daysWithSpend,
      daysInWindow: WINDOW_DAYS,
      budgetRatio: round(found.budgetRatio),
      suggestedDailyBudget: found.suggestedDailyBudget,
      skipped,
    };

    return {
      entityId: found.campaign.resourceName,
      severity: excess >= HIGH_EXCESS_DAILY ? 'high' : 'medium',
      // The board has no client or website column, so the title leads with the website.
      title:
        `${target.websiteName}: ${found.campaign.name} holds a ${dollars(found.campaign.dailyBudget)} daily budget ` +
        `against ${dollars(found.avgDailySpend)} of average daily spend, ${dollars(excess)} a day more than it needs`,
      rationale:
        `This campaign spent an average of ${dollars(found.avgDailySpend)} on each of the ` +
        `${found.daysWithSpend} days it ran in the last ${WINDOW_DAYS}, against a ` +
        `${dollars(found.campaign.dailyBudget)} daily budget — ${found.budgetRatio.toFixed(1)} times what it uses. ` +
        'Nothing is broken, but the budget is not describing what the campaign does. Bringing it to ' +
        `${dollars(found.suggestedDailyBudget)} leaves room to grow without the gap.`,
      measures: {
        excess_daily_budget: excess,
        budget_to_spend_ratio: round(found.budgetRatio),
        days_with_spend: found.daysWithSpend,
      },
      payload,
    };
  });

  return { findings, sourceDataAsof };
}

export const highBudgetRatioCheck: CheckModule<GoogleAdsAccountTarget> = {
  meta: {
    id: 'high_budget_ratio',
    name: 'High Budget To Spend Ratio',
    description:
      'Flags campaigns whose daily budget is more than five times what they spend on a day they run.',
    dataSource: 'google_ads',
    issue: HIGH_BUDGET_RATIO,
    // Spec: weekly. A parked budget costs nothing until something else changes, and a daily run on
    // a 49-day average would barely move the ratio between runs.
    defaultSchedule: { frequency: 'weekly', time: '06:10', weekdays: [1] },
    slackTagRole: 'sem_analyst',
  },
  listTargets: () => listGoogleAdsAccountTargets(HIGH_BUDGET_RATIO.checkKey),
  evaluate,
  formatSlackMessage: ({ finding }, target) => ({
    text: `${finding.title} — ${target.clientName}`,
    mrkdwn: `💰 *${finding.title} — ${target.clientName}*\n\n${finding.rationale}\n\n${HIGH_BUDGET_RATIO.nextStep}`,
  }),
};
