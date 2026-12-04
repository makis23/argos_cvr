// apps/server/src/services/microsoft-ads-api/index.ts
export { msAdsRequest, MicrosoftAdsApiError } from './client';
export { runReport } from './reports';
export {
  getAccount,
  getCampaignsByAccountId,
  getCampaignsByIds,
  getLabelsByIds,
  getLabelAssociationsByLabelIds,
  getLabelAssociationsByEntityIds,
  getSharedEntities,
  getSharedEntityAssociationsByEntityIds,
} from './resources';
