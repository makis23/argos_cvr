// apps/server/src/modules/checks/checks/account-health/suspension-risk-violation-microsoft/check.ts
//
// Suspension Risk Policy Violation (Microsoft): a live Microsoft Ads ad, keyword, asset group or
// extension carrying an editorial reason code Microsoft issues strikes or immediate suspensions
// for. The Microsoft twin of Suspension Risk Policy Violation; a new check, not a port, because
// no legacy alert reads Microsoft editorial data.
// Spec: https://statbid.atlassian.net/wiki/spaces/sb/pages/976683009
//
// Microsoft enforces harder than Google: a first strike suspends every ad in the account, with no
// fixed end. That is why this check reads item-level disapprovals, which are the only early
// signal the API exposes. No element in the v13 WSDL names a strike or an account-level policy
// state.
//
// Run outcomes (spec, Run Recording and Closure):
//   every bing_accounts row ended within the last 7 days -> success, no findings (closes)
//   the account status call failed                       -> failed (thrown)
//   AccountLifeCycleStatus not Active                    -> success, no findings (closes)
//   every surface returned                               -> success
//   one surface returned and another failed              -> partial (opens / updates, never closes)
//   every surface failed                                 -> failed (thrown)

import type {
  CheckModule,
  CheckRunContext,
  IssueCheckDefinition,
  IssueRunResult,
  MicrosoftAdsAccountTarget,
  MicrosoftEditorialCampaign,
  MicrosoftExtensionAssociationType,
  MicrosoftSuspensionRiskItem,
  MicrosoftSuspensionRiskSurface,
} from '@argos/types';
import { log } from '../../../../../utils/log';
import { getAccountStatus, microsoftAdsAccessToken } from '../../../services/microsoft-ads';
import { listMicrosoftAdsAccountTargets } from '../../../services/targets';
import { buildPayload, describe, detect } from './detect';
import {
  AD_GROUP_CONCURRENCY,
  assetGroupReasons,
  editorialReasons,
  extensionAssociations,
  extensionReasons,
  extensionSurface,
  itemsByEditorialStatus,
  listAdGroups,
  listAssetGroups,
  listCampaigns,
  mapWithConcurrency,
} from './services/campaign-management';
import { suspensionRiskViolationMicrosoftProfile } from './profile';

const MODULE = 'suspension_risk_violation_microsoft';

// Copied from the spec's Check definition table.
export const SUSPENSION_RISK_VIOLATION_MICROSOFT: IssueCheckDefinition = {
  checkKey: 'paid_search.suspension_risk_violation_microsoft',
  module: 'paid_search',
  area: 'account_health',
  issueClass: 'policy',
  grain: 'account',
  sourceSystem: 'microsoft_ads',
  primaryMeasureKey: 'live_items_affected',
  blocksTrust: false,
  blocksReports: [],
  staleAfterDays: 3,
  nextStep:
    'A live ad, keyword, asset group or extension on this Microsoft Ads account breaks a policy Microsoft issues ' +
    'strikes or suspensions for. One strike suspends every ad in the account, so treat it as urgent. Remove or fix ' +
    'the items and whatever they point at, then appeal once the fix is complete. Tell the AM and CSM within 24 hours.',
};

/** Spec, Issue identity: `bing/{account_id}`, digits only. */
const entityIdFor = (accountId: string) => `bing/${accountId}`;

const EDITORIAL_STATUSES = ['Disapproved', 'ActiveLimited'] as const;

const errorMessage = (error: unknown) => (error instanceof Error ? error.message : String(error));

interface SurfaceRead {
  surface: MicrosoftSuspensionRiskSurface;
  items: MicrosoftSuspensionRiskItem[];
  error: string | null;
}

interface AdsAndKeywords {
  ads: SurfaceRead;
  keywords: SurfaceRead;
  /** Every live ad group found, so ad-group-linked extensions can be filtered to live ones. */
  liveAdGroupIds: Set<string>;
  adGroupError: string | null;
}

/** Ads and keywords across every live ad group of every live campaign. */
async function readAdsAndKeywords(
  accountId: string,
  accessToken: string,
  liveCampaigns: MicrosoftEditorialCampaign[],
): Promise<AdsAndKeywords> {
  const ads: MicrosoftSuspensionRiskItem[] = [];
  const keywords: MicrosoftSuspensionRiskItem[] = [];
  const adPairs: Array<{ entityId: string; parentId: string }> = [];
  const keywordPairs: Array<{ entityId: string; parentId: string }> = [];
  let adGroupError: string | null = null;
  let adError: string | null = null;
  let keywordError: string | null = null;

  // Non-PMax campaigns only: a Performance Max campaign has asset groups, not ad groups.
  const searchLike = liveCampaigns.filter((c) => c.campaignType !== 'PerformanceMax');
  const groups: Array<{ campaign: MicrosoftEditorialCampaign; adGroupId: string; name: string }> =
    [];
  const perCampaign = await mapWithConcurrency(
    searchLike,
    AD_GROUP_CONCURRENCY,
    async (campaign) => {
      try {
        const found = await listAdGroups(accountId, campaign.campaignId, accessToken);
        return found
          .filter((g) => g.status === 'Active')
          .map((g) => ({ campaign, adGroupId: g.adGroupId, name: g.name }));
      } catch (error) {
        adGroupError ??= errorMessage(error);
        return [];
      }
    },
  );
  for (const list of perCampaign) groups.push(...list);

  await mapWithConcurrency(groups, AD_GROUP_CONCURRENCY, async (group) => {
    for (const status of EDITORIAL_STATUSES) {
      try {
        const found = await itemsByEditorialStatus(
          accountId,
          group.adGroupId,
          'Ad',
          status,
          accessToken,
        );
        for (const item of found) {
          if (item.status !== 'Active') continue;
          ads.push({
            surface: 'ad',
            itemId: item.itemId,
            campaignId: group.campaign.campaignId,
            campaignName: group.campaign.name,
            groupName: group.name,
            editorialStatus: item.editorialStatus,
            codes: [],
          });
          adPairs.push({ entityId: item.itemId, parentId: group.adGroupId });
        }
      } catch (error) {
        adError ??= errorMessage(error);
      }
      try {
        const found = await itemsByEditorialStatus(
          accountId,
          group.adGroupId,
          'Keyword',
          status,
          accessToken,
        );
        for (const item of found) {
          if (item.status !== 'Active') continue;
          keywords.push({
            surface: 'keyword',
            itemId: item.itemId,
            campaignId: group.campaign.campaignId,
            campaignName: group.campaign.name,
            groupName: group.name,
            editorialStatus: item.editorialStatus,
            codes: [],
          });
          keywordPairs.push({ entityId: item.itemId, parentId: group.adGroupId });
        }
      } catch (error) {
        keywordError ??= errorMessage(error);
      }
    }
  });

  for (const [entityType, items, pairs, setError] of [
    [
      'Ad',
      ads,
      adPairs,
      (m: string) => {
        adError ??= m;
      },
    ],
    [
      'Keyword',
      keywords,
      keywordPairs,
      (m: string) => {
        keywordError ??= m;
      },
    ],
  ] as const) {
    if (pairs.length === 0) continue;
    try {
      const codes = await editorialReasons(accountId, entityType, pairs, accessToken);
      for (const item of items) item.codes = codes.get(item.itemId) ?? [];
    } catch (error) {
      setError(errorMessage(error));
    }
  }

  return {
    ads: { surface: 'ad', items: ads, error: adError },
    keywords: { surface: 'keyword', items: keywords, error: keywordError },
    liveAdGroupIds: new Set(groups.map((g) => g.adGroupId)),
    adGroupError,
  };
}

async function readAssetGroups(
  accountId: string,
  accessToken: string,
  liveCampaigns: MicrosoftEditorialCampaign[],
): Promise<SurfaceRead> {
  const pmax = liveCampaigns.filter((c) => c.campaignType === 'PerformanceMax');
  if (pmax.length === 0) return { surface: 'asset_group', items: [], error: null };

  const items: MicrosoftSuspensionRiskItem[] = [];
  const pairs: Array<{ entityId: string; parentId: string }> = [];
  let error: string | null = null;

  await mapWithConcurrency(pmax, AD_GROUP_CONCURRENCY, async (campaign) => {
    try {
      for (const group of await listAssetGroups(accountId, campaign.campaignId, accessToken)) {
        if (group.status !== 'Active' || group.editorialStatus === 'Active') continue;
        items.push({
          surface: 'asset_group',
          itemId: group.assetGroupId,
          campaignId: campaign.campaignId,
          campaignName: campaign.name,
          groupName: group.name,
          editorialStatus: group.editorialStatus,
          codes: [],
        });
        pairs.push({ entityId: group.assetGroupId, parentId: campaign.campaignId });
      }
    } catch (err) {
      error ??= errorMessage(err);
    }
  });

  if (pairs.length > 0) {
    try {
      const codes = await assetGroupReasons(accountId, pairs, accessToken);
      for (const item of items) item.codes = codes.get(item.itemId) ?? [];
    } catch (err) {
      error ??= errorMessage(err);
    }
  }
  return { surface: 'asset_group', items, error };
}

/**
 * Extensions linked at one level. An account-linked extension is live because the link exists;
 * a campaign or ad group link is live only when that campaign or ad group is.
 */
async function readExtensions(
  accountId: string,
  accessToken: string,
  associationType: MicrosoftExtensionAssociationType,
  liveEntityIds: Set<string> | null,
  campaignNames: Map<string, string>,
): Promise<SurfaceRead> {
  const surface = extensionSurface(associationType);
  const items: MicrosoftSuspensionRiskItem[] = [];
  const pairs: Array<{ adExtensionId: string; entityId: string }> = [];
  try {
    for (const link of await extensionAssociations(accountId, associationType, accessToken)) {
      if (link.editorialStatus === 'Active') continue;
      if (liveEntityIds && !liveEntityIds.has(link.entityId)) continue;
      items.push({
        surface,
        itemId: link.adExtensionId,
        campaignId: associationType === 'Campaign' ? link.entityId : null,
        campaignName:
          associationType === 'Campaign' ? (campaignNames.get(link.entityId) ?? null) : null,
        groupName: null,
        editorialStatus: link.editorialStatus,
        codes: [],
      });
      pairs.push({ adExtensionId: link.adExtensionId, entityId: link.entityId });
    }
  } catch (error) {
    return { surface, items: [], error: errorMessage(error) };
  }

  if (pairs.length > 0) {
    try {
      const codes = await extensionReasons(accountId, associationType, pairs, accessToken);
      for (const item of items) item.codes = codes.get(item.itemId) ?? [];
    } catch (error) {
      return { surface, items, error: errorMessage(error) };
    }
  }
  return { surface, items, error: null };
}

async function evaluate(
  target: MicrosoftAdsAccountTarget,
  ctx: CheckRunContext,
): Promise<IssueRunResult> {
  const sourceDataAsof = ctx.startedAt;
  if (target.ended) {
    log.info(MODULE, `${target.accountId}: account ended in Client Management`);
    return { findings: [], sourceDataAsof };
  }

  // Throws on a fault: failed run, closes nothing.
  const accessToken = await microsoftAdsAccessToken(ctx);
  const account = await getAccountStatus(target.accountId, accessToken);
  if (account.lifeCycleStatus !== 'Active') {
    // An account that serves nothing carries no live violation. Account Not Enabled Microsoft
    // Check raises the account itself (spec, decided 6 October 2026).
    log.info(
      MODULE,
      `${target.accountId}: AccountLifeCycleStatus=${account.lifeCycleStatus ?? 'missing'}, nothing serving`,
    );
    return { findings: [], sourceDataAsof };
  }

  const campaigns = await listCampaigns(target.accountId, accessToken);
  const liveCampaigns = campaigns.filter((c) => c.status === 'Active');
  const campaignNames = new Map(campaigns.map((c) => [c.campaignId, c.name]));
  const liveCampaignIds = new Set(liveCampaigns.map((c) => c.campaignId));

  const { ads, keywords, liveAdGroupIds, adGroupError } = await readAdsAndKeywords(
    target.accountId,
    accessToken,
    liveCampaigns,
  );
  const assetGroups = await readAssetGroups(target.accountId, accessToken, liveCampaigns);
  const accountExtensions = await readExtensions(
    target.accountId,
    accessToken,
    'Account',
    null,
    campaignNames,
  );
  const campaignExtensions = await readExtensions(
    target.accountId,
    accessToken,
    'Campaign',
    liveCampaignIds,
    campaignNames,
  );
  const adGroupExtensions = await readExtensions(
    target.accountId,
    accessToken,
    'AdGroup',
    liveAdGroupIds,
    campaignNames,
  );

  const reads: SurfaceRead[] = [
    ads,
    keywords,
    assetGroups,
    accountExtensions,
    campaignExtensions,
    adGroupExtensions,
  ];
  const failed = reads.filter((r) => r.error !== null);
  if (failed.length === reads.length) {
    throw new Error(
      `Every editorial surface failed: ${failed.map((r) => `${r.surface}: ${r.error}`).join(' | ')}`,
    );
  }
  const reasons = [
    ...failed.map((r) => `${r.surface}: ${r.error}`),
    ...(adGroupError ? [`ad groups: ${adGroupError}`] : []),
  ];
  const partial = reasons.length > 0 ? reasons.join(' | ') : undefined;

  const detection = detect(reads.flatMap((r) => r.items));
  if (detection.unlistedCodes.length > 0) {
    // Recorded for review, never flagged (spec, Flagging Logic).
    log.info(MODULE, `${target.accountId}: unlisted reason codes on live items`, {
      codes: detection.unlistedCodes,
    });
  }
  if (detection.qualifying.length === 0) {
    return partial ? { findings: [], sourceDataAsof, partial } : { findings: [], sourceDataAsof };
  }

  const entityId = entityIdFor(target.accountId);
  const { title, rationale } = describe(detection, target.websiteName, partial !== undefined);
  const finding = {
    entityId,
    severity: detection.severity,
    title,
    rationale,
    measures: {
      // A floor on a partial run: it covers only the surfaces that answered.
      live_items_affected: detection.qualifying.length,
      listed_codes_affected: detection.codeCounts.size,
    },
    payload: buildPayload(
      detection,
      target.accountId,
      target.websiteName,
      failed.map((r) => r.surface),
    ),
  };
  return partial
    ? { findings: [finding], sourceDataAsof, partial }
    : { findings: [finding], sourceDataAsof };
}

export const suspensionRiskViolationMicrosoftCheck: CheckModule<MicrosoftAdsAccountTarget> = {
  meta: {
    id: 'suspension_risk_violation_microsoft',
    name: 'Microsoft Ads Suspension Risk Policy Violation',
    description:
      'Flags Microsoft Ads accounts with a live ad, keyword, asset group or extension carrying an editorial reason code Microsoft issues strikes or immediate suspensions for.',
    dataSource: 'microsoft_ads',
    // Spec: after the Google check, which runs at 05:05.
    defaultSchedule: { frequency: 'daily', time: '05:35', weekdays: null },
    issue: SUSPENSION_RISK_VIOLATION_MICROSOFT,
    slackTagRole: 'sem_analyst',
  },
  profile: suspensionRiskViolationMicrosoftProfile,
  listTargets: () => listMicrosoftAdsAccountTargets(SUSPENSION_RISK_VIOLATION_MICROSOFT.checkKey),
  evaluate,
  formatSlackMessage: ({ finding }, target) => ({
    text: `${finding.title} — ${target.clientName}`,
    mrkdwn: `⚠️ *${finding.title} — ${target.clientName}* (Microsoft Ads ${target.accountId})\n\n${finding.rationale}\n\n${SUSPENSION_RISK_VIOLATION_MICROSOFT.nextStep}`,
  }),
};
