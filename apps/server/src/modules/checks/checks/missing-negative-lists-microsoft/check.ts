// apps/server/src/modules/checks/checks/missing-negative-lists-microsoft/check.ts
//
// Missing Negative Lists (Microsoft): a Microsoft Ads account that does not hold one of the two
// standard negative keyword lists. The Microsoft twin of missing-negative-lists. Ported from the
// legacy missing-negative-lists-microsoft alert.
// Spec: https://statbid.atlassian.net/wiki/spaces/sb/pages/965869574
//
// Scope: bing_accounts' own start/end dates (listMicrosoftAdsAccountTargets), never the Google
// row. The legacy alert selects from bing_accounts and then filters on google_accounts' dates,
// which put four out-of-engagement accounts in scope and two of them raised. That fault is on
// three Microsoft handlers; the shared target helper fixes it once for all of them.
//
// Dry run, 9 October 2026: 15 accounts, all answered, 194 lists, 156 distinct names, 3 issues —
// MonkeySports 14092 and Dungarees 32474 and 140174773, each missing the branded list only.
//
// Run outcomes (spec, Run Recording):
//   every bing_accounts row ended within the last 7 days → success, no findings (closes)
//   GetSharedEntities returned, including zero lists     → success (zero lists means BOTH are
//                                                          missing, which is an issue, not silence)
//   the SOAP call faulted                                → failed (thrown by microsoftAdsSoap)
//   partial                                              → not reachable: one call, one account
//
// Not in the payload, deliberately: the spec also asks whether the same client has an open issue
// on the Google twin. That check is not built — it is blocked on the naming convention — so the
// answer would always be "no", which reads as evidence when it is only absence. Add it with the
// twin, not before.

import type {
  CheckModule,
  CheckRunContext,
  IssueCheckDefinition,
  IssueRunResult,
  MicrosoftAdsAccountTarget,
  MicrosoftMissingNegativeListsPayload,
} from '@argos/types';
import { log } from '../../../../utils/log';
import { microsoftAdsAccessToken } from '../../services/microsoft-ads';
import { listMicrosoftAdsAccountTargets } from '../../services/targets';
import { detect } from './rule';
import { negativeLists } from './services/campaign-management';
import { missingNegativeListsMicrosoftProfile } from './profile';

const MODULE = 'missing_negative_lists_microsoft';

// Copied from the spec's Check definition table.
export const MISSING_NEGATIVE_LISTS_MICROSOFT: IssueCheckDefinition = {
  checkKey: 'paid_search.missing_negative_lists_microsoft',
  module: 'paid_search',
  area: 'structure_hygiene',
  issueClass: 'absence',
  grain: 'account',
  sourceSystem: 'microsoft_ads',
  primaryMeasureKey: 'missing_list_count',
  blocksTrust: false,
  blocksReports: [],
  staleAfterDays: 10,
  nextStep:
    'This Microsoft account is missing one of the standard negative keyword lists. Create it in Microsoft ' +
    'Advertising under Shared Library, Negative keyword lists, using the standard name, and associate it with ' +
    'the campaigns it applies to.',
};

/** Strips the "[SB] " prefix so the title reads as a sentence. */
const plainName = (standard: string) => standard.replace(/^\[SB\]\s*/, '');

async function evaluate(
  target: MicrosoftAdsAccountTarget,
  ctx: CheckRunContext,
): Promise<IssueRunResult> {
  const sourceDataAsof = ctx.startedAt;
  if (target.ended) {
    log.info(MODULE, `${target.accountId}: account ended in Client Management`);
    return { findings: [], sourceDataAsof };
  }

  const accessToken = await microsoftAdsAccessToken(ctx);
  // A fault throws, so an empty array here means the account genuinely owns no negative list.
  const lists = await negativeLists(target.accountId, accessToken);
  const { missing, satisfiedBy, disqualified } = detect(lists);
  if (missing.length === 0) return { findings: [], sourceDataAsof };

  const names = lists.map((list) => list.name).sort((a, b) => a.localeCompare(b));
  const payload: MicrosoftMissingNegativeListsPayload = {
    accountId: target.accountId,
    clientName: target.clientName,
    websiteName: target.websiteName,
    missing,
    listsPresent: names,
    disqualified,
    satisfiedBy,
  };

  // Two forms, because the count is only ever 1 or 2.
  const title =
    missing.length === 2
      ? `${target.websiteName} is missing both standard negative keyword lists on Microsoft`
      : `${target.websiteName} is missing the ${plainName(missing[0]!)} on Microsoft`;

  const held =
    names.length === 0
      ? 'The account owns no negative keyword list at all'
      : `This account carries ${names.length === 1 ? '1 negative keyword list' : `${names.length} negative keyword lists`} but ${missing.length === 2 ? 'neither of them is a standard list' : `none of them is the ${plainName(missing[0]!)}`}`;

  return {
    sourceDataAsof,
    findings: [
      {
        entityId: target.accountId,
        severity: missing.length === 2 ? 'high' : 'medium',
        title,
        rationale:
          `${held}. Without the branded negation list the non-brand campaigns can buy the client's own brand ` +
          'terms, and Microsoft reports nothing about the gap. The rule reads list names only, so check the ' +
          'names in the payload before creating anything: an equivalent list may exist under another name.',
        measures: { missing_list_count: missing.length, negative_lists_present: names.length },
        payload,
      },
    ],
  };
}

export const missingNegativeListsMicrosoftCheck: CheckModule<MicrosoftAdsAccountTarget> = {
  meta: {
    id: 'missing_negative_lists_microsoft',
    name: 'Missing Negative Lists (Microsoft Ads)',
    description:
      'Flags Microsoft Ads accounts that do not hold one of the two standard negative keyword lists.',
    dataSource: 'microsoft_ads',
    issue: MISSING_NEGATIVE_LISTS_MICROSOFT,
    // Spec: weekly. Shared lists are created by hand and rarely change, and the harm accrues
    // slowly. Monday, next to the other negative-list checks so a client reports together.
    defaultSchedule: { frequency: 'weekly', time: '05:30', weekdays: [1] },
    slackTagRole: 'sem_analyst',
  },
  profile: missingNegativeListsMicrosoftProfile,
  listTargets: () => listMicrosoftAdsAccountTargets(MISSING_NEGATIVE_LISTS_MICROSOFT.checkKey),
  evaluate,
  formatSlackMessage: ({ finding }, target) => ({
    text: `${finding.title} — ${target.clientName}`,
    mrkdwn: `⚠️ *${finding.title} — ${target.clientName}* (Microsoft Ads ${target.accountId})\n\n${finding.rationale}\n\n${MISSING_NEGATIVE_LISTS_MICROSOFT.nextStep}`,
  }),
};
