// apps/server/src/modules/checks/checks/account-health/suspension-risk-violation-microsoft/services/campaign-management.ts
//
// The Campaign Management v13 reads this check makes per account (spec, Data sources).
//
// Every request body below is in the order the WSDL declares, because WCF validates by position.
// Reordering the four elements of GetAdExtensionsAssociations faults with InvalidAccountId,
// InvalidAdExtensionTypeFilter and InvalidAssociationType: three errors that look like bad values
// and are purely ordering. Verified against account 188281158 on 9 October 2026 and cross-checked
// against CampaignManagementService.svc?singleWsdl.
//
// Two further contract details that cost time, so they are stated here:
//   - GetAdsByEditorialStatus requires an explicit AdTypes list. Sending it nil faults with
//     CampaignServiceAdTypeInvalid (2805).
//   - AssetGroupIdToCampaignIdAssociations is typed ArrayOfEntityIdToParentIdAssociation, so its
//     items are <EntityIdToParentIdAssociation><EntityId/><ParentId/>, not the matching
//     <AssetGroupIdToCampaignIdAssociation>. The wrapper name does not describe its items.
//
// microsoftAdsSoap throws on a SOAP fault and on any BatchError in PartialErrors, so a failed
// read propagates and the caller decides between a partial and a failed run.

import type {
  MicrosoftEditorialAdGroup,
  MicrosoftEditorialAssetGroup,
  MicrosoftEditorialCampaign,
  MicrosoftEditorialEntityType,
  MicrosoftEditorialExtensionLink,
  MicrosoftEditorialItem,
  MicrosoftEditorialReasonCodes,
  MicrosoftExtensionAssociationType,
  MicrosoftSuspensionRiskSurface,
} from '@argos/types';
import {
  MicrosoftAdsError,
  microsoftAdsSoap,
  xmlElements,
  xmlEscape,
  xmlText,
} from '../../../../services/microsoft-ads';
import { directId, directText } from './xml';

/** Ad types GetAdsByEditorialStatus accepts; the request is rejected without them. */
const AD_TYPES = [
  'Text',
  'ExpandedText',
  'ResponsiveSearch',
  'ResponsiveAd',
  'Image',
  'Product',
  'AppInstall',
] as const;

/** The AdExtensionsTypeFilter flags string. Every type the account may carry. */
const AD_EXTENSION_TYPES = [
  'AppAdExtension',
  'CallAdExtension',
  'CalloutAdExtension',
  'ImageAdExtension',
  'LocationAdExtension',
  'PriceAdExtension',
  'ReviewAdExtension',
  'SitelinkAdExtension',
  'StructuredSnippetAdExtension',
  'ActionAdExtension',
  'FilterLinkAdExtension',
  'LogoAdExtension',
  'PromotionAdExtension',
].join(' ');

/** Spec, Data sources: the campaign types the check reads. */
const CAMPAIGN_TYPES = 'Search Shopping Audience PerformanceMax';

/** GetEditorialReasonsByIds takes up to 1,000 associations per call. */
const REASON_BATCH = 1000;

/** Ad groups are read concurrently; the run is ~18,000 sequential calls otherwise (23 minutes). */
export const AD_GROUP_CONCURRENCY = 8;

const chunk = <T>(items: readonly T[], size: number): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
};

/** Runs `worker` over `items` with at most `limit` in flight, preserving input order. */
export async function mapWithConcurrency<T, R>(
  items: readonly T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const index = next;
      next += 1;
      if (index >= items.length) return;
      results[index] = await worker(items[index]!, index);
    }
  });
  await Promise.all(runners);
  return results;
}

const parentAssociations = (pairs: ReadonlyArray<{ entityId: string; parentId: string }>) =>
  pairs
    .map(
      (p) =>
        `<EntityIdToParentIdAssociation><EntityId>${xmlEscape(p.entityId)}</EntityId><ParentId>${xmlEscape(p.parentId)}</ParentId></EntityIdToParentIdAssociation>`,
    )
    .join('');

/** Reason codes out of any of the three editorial-reason responses. */
function collectReasons(
  xml: string,
  collection: string,
  idElement: string,
): MicrosoftEditorialReasonCodes {
  const codes: MicrosoftEditorialReasonCodes = new Map();
  for (const block of xmlElements(xml, collection)) {
    const itemId = directId(block, idElement) ?? xmlText(block, idElement);
    if (!itemId) continue;
    const found = xmlElements(block, 'ReasonCode')
      .map((text) => Number(text.trim()))
      .filter((code) => Number.isFinite(code));
    if (found.length === 0) continue;
    codes.set(itemId, [...new Set([...(codes.get(itemId) ?? []), ...found])]);
  }
  return codes;
}

export async function listCampaigns(
  accountId: string,
  accessToken: string,
): Promise<MicrosoftEditorialCampaign[]> {
  const xml = await microsoftAdsSoap({
    service: 'campaign_management',
    action: 'GetCampaignsByAccountId',
    accountId,
    accessToken,
    body: `<AccountId>${xmlEscape(accountId)}</AccountId><CampaignType>${CAMPAIGN_TYPES}</CampaignType>`,
  });
  return xmlElements(xml, 'Campaign').flatMap((block) => {
    const campaignId = directId(block, 'Id');
    const status = directText(block, 'Status');
    if (!campaignId || !status) {
      throw new MicrosoftAdsError(
        `GetCampaignsByAccountId returned a campaign without Id or Status (account ${accountId})`,
        'GetCampaignsByAccountId',
      );
    }
    return [
      {
        campaignId,
        name: directText(block, 'Name') ?? '',
        status,
        campaignType: directText(block, 'CampaignType') ?? 'Unknown',
      },
    ];
  });
}

export async function listAdGroups(
  accountId: string,
  campaignId: string,
  accessToken: string,
): Promise<MicrosoftEditorialAdGroup[]> {
  const xml = await microsoftAdsSoap({
    service: 'campaign_management',
    action: 'GetAdGroupsByCampaignId',
    accountId,
    accessToken,
    body: `<CampaignId>${xmlEscape(campaignId)}</CampaignId>`,
  });
  return xmlElements(xml, 'AdGroup').flatMap((block) => {
    const adGroupId = directId(block, 'Id');
    const status = directText(block, 'Status');
    if (!adGroupId || !status) return [];
    return [{ adGroupId, name: directText(block, 'Name') ?? '', status }];
  });
}

/** Ads or keywords in one ad group at one editorial status. */
export async function itemsByEditorialStatus(
  accountId: string,
  adGroupId: string,
  entityType: MicrosoftEditorialEntityType,
  editorialStatus: 'Disapproved' | 'ActiveLimited',
  accessToken: string,
): Promise<MicrosoftEditorialItem[]> {
  const action = entityType === 'Ad' ? 'GetAdsByEditorialStatus' : 'GetKeywordsByEditorialStatus';
  const adTypes =
    entityType === 'Ad'
      ? `<AdTypes>${AD_TYPES.map((t) => `<AdType>${t}</AdType>`).join('')}</AdTypes>`
      : '';
  const xml = await microsoftAdsSoap({
    service: 'campaign_management',
    action,
    accountId,
    accessToken,
    body: `<AdGroupId>${xmlEscape(adGroupId)}</AdGroupId><EditorialStatus>${editorialStatus}</EditorialStatus>${adTypes}`,
  });
  return xmlElements(xml, entityType).flatMap((block) => {
    const itemId = directId(block, 'Id');
    if (!itemId) return [];
    return [
      {
        itemId,
        status: directText(block, 'Status') ?? 'Unknown',
        editorialStatus: directText(block, 'EditorialStatus') ?? editorialStatus,
      },
    ];
  });
}

/** Reason codes for ads or keywords, batched at the operation's 1,000-association limit. */
export async function editorialReasons(
  accountId: string,
  entityType: MicrosoftEditorialEntityType,
  pairs: ReadonlyArray<{ entityId: string; parentId: string }>,
  accessToken: string,
): Promise<MicrosoftEditorialReasonCodes> {
  const codes: MicrosoftEditorialReasonCodes = new Map();
  for (const batch of chunk(pairs, REASON_BATCH)) {
    const xml = await microsoftAdsSoap({
      service: 'campaign_management',
      action: 'GetEditorialReasonsByIds',
      accountId,
      accessToken,
      body:
        `<AccountId>${xmlEscape(accountId)}</AccountId>` +
        `<EntityIdToParentIdAssociations>${parentAssociations(batch)}</EntityIdToParentIdAssociations>` +
        `<EntityType>${entityType}</EntityType>`,
    });
    for (const [id, found] of collectReasons(xml, 'EditorialReasonCollection', 'AdOrKeywordId')) {
      codes.set(id, [...new Set([...(codes.get(id) ?? []), ...found])]);
    }
  }
  return codes;
}

export async function listAssetGroups(
  accountId: string,
  campaignId: string,
  accessToken: string,
): Promise<MicrosoftEditorialAssetGroup[]> {
  const xml = await microsoftAdsSoap({
    service: 'campaign_management',
    action: 'GetAssetGroupsByCampaignId',
    accountId,
    accessToken,
    body: `<CampaignId>${xmlEscape(campaignId)}</CampaignId>`,
  });
  // directId / directText, never xmlText: an AssetGroup's Descriptions precede its own Id and
  // EditorialStatus and carry nested ones (see services/xml.ts).
  return xmlElements(xml, 'AssetGroup').flatMap((block) => {
    const assetGroupId = directId(block, 'Id');
    if (!assetGroupId) return [];
    return [
      {
        assetGroupId,
        campaignId,
        name: directText(block, 'Name') ?? '',
        status: directText(block, 'Status') ?? 'Unknown',
        editorialStatus: directText(block, 'EditorialStatus') ?? 'Unknown',
      },
    ];
  });
}

export async function assetGroupReasons(
  accountId: string,
  pairs: ReadonlyArray<{ entityId: string; parentId: string }>,
  accessToken: string,
): Promise<MicrosoftEditorialReasonCodes> {
  const codes: MicrosoftEditorialReasonCodes = new Map();
  for (const batch of chunk(pairs, REASON_BATCH)) {
    const xml = await microsoftAdsSoap({
      service: 'campaign_management',
      action: 'GetAssetGroupsEditorialReasons',
      accountId,
      accessToken,
      // Named for asset groups, typed ArrayOfEntityIdToParentIdAssociation: the items are generic.
      body:
        `<AccountId>${xmlEscape(accountId)}</AccountId>` +
        `<AssetGroupIdToCampaignIdAssociations>${parentAssociations(batch)}</AssetGroupIdToCampaignIdAssociations>`,
    });
    for (const [id, found] of collectReasons(
      xml,
      'AssetGroupEditorialReasonCollection',
      'AssetGroupId',
    )) {
      codes.set(id, [...new Set([...(codes.get(id) ?? []), ...found])]);
    }
  }
  return codes;
}

export async function extensionAssociations(
  accountId: string,
  associationType: MicrosoftExtensionAssociationType,
  accessToken: string,
): Promise<MicrosoftEditorialExtensionLink[]> {
  const xml = await microsoftAdsSoap({
    service: 'campaign_management',
    action: 'GetAdExtensionsAssociations',
    accountId,
    accessToken,
    body:
      `<AccountId>${xmlEscape(accountId)}</AccountId>` +
      `<AdExtensionType>${AD_EXTENSION_TYPES}</AdExtensionType>` +
      `<AssociationType>${associationType}</AssociationType>`,
  });
  // The association's own EditorialStatus and EntityId are direct children; its nested
  // <AdExtension> carries the extension's Id and its own Status.
  return xmlElements(xml, 'AdExtensionAssociation').flatMap((block) => {
    const [extension] = xmlElements(block, 'AdExtension');
    const adExtensionId = extension ? directId(extension, 'Id') : null;
    const entityId = directText(block, 'EntityId');
    if (!adExtensionId || !entityId) return [];
    return [
      {
        adExtensionId,
        entityId,
        editorialStatus: directText(block, 'EditorialStatus') ?? 'Unknown',
      },
    ];
  });
}

export async function extensionReasons(
  accountId: string,
  associationType: MicrosoftExtensionAssociationType,
  pairs: ReadonlyArray<{ adExtensionId: string; entityId: string }>,
  accessToken: string,
): Promise<MicrosoftEditorialReasonCodes> {
  const codes: MicrosoftEditorialReasonCodes = new Map();
  for (const batch of chunk(pairs, REASON_BATCH)) {
    const items = batch
      .map(
        (p) =>
          `<AdExtensionIdToEntityIdAssociation><AdExtensionId>${xmlEscape(p.adExtensionId)}</AdExtensionId><EntityId>${xmlEscape(p.entityId)}</EntityId></AdExtensionIdToEntityIdAssociation>`,
      )
      .join('');
    const xml = await microsoftAdsSoap({
      service: 'campaign_management',
      action: 'GetAdExtensionsEditorialReasons',
      accountId,
      accessToken,
      body:
        `<AccountId>${xmlEscape(accountId)}</AccountId>` +
        `<AdExtensionIdToEntityIdAssociations>${items}</AdExtensionIdToEntityIdAssociations>` +
        `<AssociationType>${associationType}</AssociationType>`,
    });
    for (const [id, found] of collectReasons(
      xml,
      'AdExtensionEditorialReasonCollection',
      'AdExtensionId',
    )) {
      codes.set(id, [...new Set([...(codes.get(id) ?? []), ...found])]);
    }
  }
  return codes;
}

/** The surface an extension association belongs to, by the level it is linked at. */
export const extensionSurface = (
  associationType: MicrosoftExtensionAssociationType,
): MicrosoftSuspensionRiskSurface =>
  associationType === 'Account'
    ? 'account_extension'
    : associationType === 'Campaign'
      ? 'campaign_extension'
      : 'ad_group_extension';
