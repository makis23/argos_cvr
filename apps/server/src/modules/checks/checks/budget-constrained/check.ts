// apps/server/src/modules/checks/checks/budget-constrained/check.ts
//
// Budget Constrained Campaign: an ENABLED campaign losing impressions because its own budget runs
// out, while converting better than its cost-of-sale target. The mirror of High Budget To Spend
// Ratio, which finds budgets far larger than spend.
// Spec: https://statbid.atlassian.net/wiki/spaces/sb/pages/964231172
//
// Dry run, 9 October 2026: 363 campaigns over 30 accounts, 107 past the share threshold, 67
// dropped as performing near target, 7 with no target, 3 with no revenue, 30 issues. The
// cost-of-sale gate does the most work, not the share threshold.
//
// Run outcomes (spec, Run Recording):
//   every google_accounts row ended within the last 7 days → success, no findings (closes)
//   the campaign query returned, including zero rows       → success
//   reporting_targets unreadable, or the website has none  → partial (opens and updates, closes
//                                                            nothing: every campaign would drop
//                                                            at the target step, so a success run
//                                                            would close everything and report an
//                                                            all-clear it cannot stand behind)
//   the campaign or label query failed                     → failed (thrown)
//
// Three things on the spec need Andrew and are NOT implemented here, each flagged in the PR:
//   - the account headroom gate. The legacy handler suppresses the whole account when raising the
//     flagged campaigns would breach the monthly budget. In an issue store that is a success run
//     with zero findings, which closes every open issue and reports all-clear while the
//     constraint is still there. The spec proposes dropping it; dropped, and the monthly budget
//     is not yet in the payload.
//   - the first-six-days-of-month suppression. Only the headroom gate needed it, and it would
//     close every issue on the 1st and reopen it on the 7th, losing the day count each month.
//     Dropped, per the spec's proposal.
//   - the severity band. $500/day is the spec's cut, set against the UNCLAMPED measure. Clamped,
//     nothing in the portfolio reaches it today, so the high tier has no live example.

import type {
  BudgetConstrainedPayload,
  CheckModule,
  CheckRunContext,
  GoogleAdsAccountTarget,
  IssueCheckDefinition,
  IssueFinding,
  IssueRunResult,
} from '@argos/types';
import { log } from '../../../../utils/log';
import { listGoogleAdsAccountTargets } from '../../services/targets';
import { detect } from './detect';
import { tierTargets } from './services/argos';
import { accountLabels, campaignDays } from './services/google-ads';
import { budgetConstrainedProfile } from './profile';

const MODULE = 'budget_constrained';

/** Spec, Lookback Period: 30 days ending yesterday. */
const WINDOW_DAYS = 30;

/** Spec, Severity Rule. Provisional, and set before the measure was clamped. */
export const HIGH_IMPLIED_DAILY = 500;

// Copied from the spec's Check definition table.
export const BUDGET_CONSTRAINED: IssueCheckDefinition = {
  checkKey: 'paid_search.budget_constrained',
  module: 'paid_search',
  area: 'budget_spend',
  issueClass: 'opportunity',
  grain: 'campaign',
  sourceSystem: 'google_ads',
  primaryMeasureKey: 'implied_extra_daily_spend',
  blocksTrust: false,
  blocksReports: [],
  staleAfterDays: 10,
  nextStep:
    'This campaign is losing impressions because its budget runs out, and it is converting better than ' +
    'its target. Check the account has room, then raise the daily budget towards the figure in the payload.',
};

const iso = (date: Date) => date.toISOString().slice(0, 10);
const dollars = (n: number) => `$${Math.round(n).toLocaleString('en-US')}`;
const percent = (n: number) => `${(n * 100).toFixed(n < 0.1 ? 1 : 0)}%`;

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

  const labels = await accountLabels(target.customerId);
  const campaigns = await campaignDays(target.customerId, iso(start), iso(end), labels);
  if (campaigns.length === 0) return { findings: [], sourceDataAsof };

  // Pinned website first, so a shared account resolves a shared tier name to the pinned site.
  const websiteIds = [target.websiteId, ...target.websites.map((w) => w.websiteId)].filter(
    (id, index, all) => all.indexOf(id) === index,
  );

  let targets;
  try {
    targets = await tierTargets(websiteIds);
  } catch (error) {
    // Not failed: the campaign read succeeded, so the run has real data — it just cannot judge
    // efficiency. Partial opens and updates but never closes.
    return {
      findings: [],
      sourceDataAsof,
      partial: `reporting_targets read failed: ${String((error as Error)?.message ?? error)}`,
    };
  }
  if (!targets.anyRows) {
    return {
      findings: [],
      sourceDataAsof,
      partial: `no reporting_targets rows for website ${target.websiteId}, so no campaign can be judged`,
    };
  }

  const { findings: detected, skipped } = detect(campaigns, targets.usable, targets.raw);

  const findings: IssueFinding[] = detected.map((found) => {
    const implied = Math.round(found.impliedExtraDailySpend * 100) / 100;
    const payload: BudgetConstrainedPayload = {
      accountId: target.customerId,
      clientName: target.clientName,
      websiteName: target.websiteName,
      campaignId: found.campaign.campaignId,
      campaignName: found.campaign.name,
      channelType: found.campaign.channelType,
      campaignUrl: `https://ads.google.com/aw/campaigns/settings?campaignId=${found.campaign.campaignId}&__e=${target.customerId}`,
      avgLostImpressionShare: Math.round(found.avgLostImpressionShare * 10000) / 10000,
      daysWithShare: found.daysWithShare,
      daysInWindow: found.campaign.days.length,
      currentDailyBudget: Math.round(found.campaign.dailyBudget * 100) / 100,
      avgDailySpend: Math.round(found.avgDailySpend * 100) / 100,
      suggestedDailyBudget: Math.round(found.campaign.dailyBudget + implied),
      currentCos: Math.round(found.currentCos * 10000) / 10000,
      targetCos: found.targetCos,
      tierName: found.tierName,
      skipped,
    };

    return {
      entityId: found.campaign.resourceName,
      severity: implied >= HIGH_IMPLIED_DAILY ? 'high' : 'medium',
      // The board has no client or website column, so the title leads with the website.
      title:
        `${target.websiteName}: ${found.campaign.name} is losing ${percent(found.avgLostImpressionShare)} of ` +
        `impressions to its budget while converting at ${percent(found.currentCos)} against a ` +
        `${percent(found.targetCos)} target, worth about ${dollars(implied)} a day`,
      rationale:
        `This campaign ran out of budget on most days in the last ${WINDOW_DAYS} and lost ` +
        `${percent(found.avgLostImpressionShare)} of its available impressions. It is converting inside its ` +
        `${percent(found.targetCos)} target at ${percent(found.currentCos)}, so the impressions it is missing ` +
        `should be profitable. Capturing them implies roughly ${dollars(implied)} a day more at current ` +
        'efficiency. Check the account has room before raising anything.',
      measures: {
        implied_extra_daily_spend: implied,
        budget_lost_impression_share: payload.avgLostImpressionShare,
        cos_headroom: Math.round(found.cosHeadroom * 10000) / 10000,
      },
      payload,
    };
  });

  return { findings, sourceDataAsof };
}

export const budgetConstrainedCheck: CheckModule<GoogleAdsAccountTarget> = {
  meta: {
    id: 'budget_constrained',
    name: 'Budget Constrained Campaign',
    description:
      'Flags campaigns losing impressions to their own budget while converting better than their cost-of-sale target.',
    dataSource: 'google_ads',
    issue: BUDGET_CONSTRAINED,
    // Spec: weekly. The measure is a 30-day average so it barely moves between days, and raising
    // a budget is not a same-day fix. Monday, matching High Budget To Spend Ratio deliberately:
    // the two read the same campaigns from opposite directions and should be read together.
    defaultSchedule: { frequency: 'weekly', time: '05:50', weekdays: [1] },
    slackTagRole: 'sem_analyst',
  },
  profile: budgetConstrainedProfile,
  listTargets: () => listGoogleAdsAccountTargets(BUDGET_CONSTRAINED.checkKey),
  evaluate,
  formatSlackMessage: ({ finding }, target) => ({
    text: `${finding.title} — ${target.clientName}`,
    mrkdwn: `📈 *${finding.title} — ${target.clientName}*\n\n${finding.rationale}\n\n${BUDGET_CONSTRAINED.nextStep}`,
  }),
};
