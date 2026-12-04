// apps/server/src/modules/checks/checks/conflicting-negative-keywords/profile.ts
//
// How the issue detail and its AI analysis treat this check's issues (docs/CHECK_PORTING.md).

import type { ConflictingNegativeKeywordPayload, IssueAnalysisCheckProfile } from '@argos/types';
import { last30Days } from '../../services/profile';

export const conflictingNegativeKeywordsProfile: IssueAnalysisCheckProfile = {
  payloadNotes: [
    'One issue per enabled keyword in an [SB] campaign × each negative keyword in scope whose text matches it (ad group negative, campaign negative, or a shared negative list attached to the campaign).',
    'payload.positive: the keyword — text, matchType (EXACT/PHRASE/BROAD), ad group and campaign ids and names, resourceName (= entityId).',
    'payload.negative: the matching negative — text, matchType, level ("ad_group" | "campaign" | "shared_set"), sharedSetId/sharedSetName for lists, resourceName (= discriminator).',
    'The rule compares keyword text to keyword text, never search queries. It does NOT prove the keyword is blocked: negatives do not match close variants, so many matched keywords keep serving.',
    'payload.impressions30d / servedLastDay / windowLastDay: the keyword’s own traffic over LAST_30_DAYS and whether it served on the window’s last day. Serving means the overlap is not stopping it; zero means tidy-up.',
    'A negative from a shared list applies to every campaign the list is attached to; a broad single-word list negative catching a long-tail keyword is usually fixed on the keyword, not the list.',
    'Measures: impressions_30d (primary; medium when > 0, low when 0), conflicts_on_account.',
    'issue.firstSeen is when this check first found the overlap; the check is new, so it may be older.',
  ].join('\n'),
  changeResourceTypes: ['AD_GROUP_CRITERION', 'CAMPAIGN_CRITERION', 'SHARED_SET', 'CAMPAIGN_SHARED_SET', 'CAMPAIGN', 'AD_GROUP'],
  products: null,
  sources: [
    {
      // The ad group's real searches: are queries containing the negative still showing (ADDED / NONE)
      // or already excluded? That is what the text-to-text rule cannot tell.
      source: 'google_ads_search_terms',
      params: (issue) => {
        const p = issue.payload as ConflictingNegativeKeywordPayload;
        if (!p?.positive?.adGroupId) return null;
        return { customerId: p.customerId, adGroupIds: [p.positive.adGroupId], range: last30Days(issue.lastSeen) };
      },
    },
  ],
};
