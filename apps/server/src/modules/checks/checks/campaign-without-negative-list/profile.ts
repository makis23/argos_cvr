// apps/server/src/modules/checks/checks/campaign-without-negative-list/profile.ts
//
// How the issue detail and its AI analysis treat this check's issues (docs/CHECK_PORTING.md).

import type { CampaignWithoutNegativeListPayload, IssueAnalysisCheckProfile } from '@argos/types';
import { last30Days } from '../../services/profile';

export const campaignWithoutNegativeListGoogleProfile: IssueAnalysisCheckProfile = {
  payloadNotes: [
    'One issue per ENABLED [SB] Google Ads campaign with no enabled shared NEGATIVE_KEYWORDS list attached (campaign_shared_set). Demand Gen and COS-exempt tiers ("[SB] Tier NoCOS:" / "[SB] Tier ExCOS…:") are not checked.',
    'Only whether a list is attached is tested; the list contents are never read, so a campaign attached to an empty list passes.',
    'payload.campaignId / campaignName / channelType (AdvertisingChannelType name, e.g. SEARCH, PERFORMANCE_MAX).',
    'payload.negativeListsAvailable: names of the enabled negative keyword lists the account owns. Usually the fix is attaching one of these; an empty list means one has to be created first.',
    'payload.cost30d: campaign spend over the last 30 days, in the account currency.',
    'A list may have been detached recently: look for CAMPAIGN_SHARED_SET changes on this campaign.',
    'Measures: cost_30d (primary; severity high at 1,000 or more), negative_lists_available.',
    'issue.firstSeen is when this check first found the problem; the check is new, so the problem may be older.',
  ].join('\n'),
  changeResourceTypes: ['CAMPAIGN_SHARED_SET', 'SHARED_SET', 'CAMPAIGN'],
  products: null,
  sources: [
    {
      // What the campaign is paying for without negatives: the costliest searches, 30 days.
      // Performance Max search terms are a different resource and are not read.
      source: 'google_ads_search_terms',
      params: (issue) => {
        const p = issue.payload as CampaignWithoutNegativeListPayload;
        if (!p?.campaignId || p.channelType === 'PERFORMANCE_MAX') return null;
        return { customerId: p.customerId, campaignIds: [p.campaignId], range: last30Days(issue.lastSeen) };
      },
    },
  ],
};
