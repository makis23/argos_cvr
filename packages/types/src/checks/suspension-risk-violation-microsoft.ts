// packages/types/src/checks/suspension-risk-violation-microsoft.ts
//
// Types for Suspension Risk Policy Violation Microsoft
// (paid_search.suspension_risk_violation_microsoft): a live Microsoft Ads item carrying an
// editorial reason code Microsoft issues strikes or immediate suspensions for.
//
// The tier vocabulary is shared with the Google check, so the two read alike on the board.

import type { IssueSeverity } from '../jobs/issues';
import type { SuspensionRiskTier } from './suspension-risk-violation';

/** The five surfaces the check reads (spec, "Live when" table). */
export type MicrosoftSuspensionRiskSurface =
  | 'ad'
  | 'keyword'
  | 'asset_group'
  | 'account_extension'
  | 'campaign_extension'
  | 'ad_group_extension';

/** One live, not-approved item with the reason codes Microsoft returned for it. */
export interface MicrosoftSuspensionRiskItem {
  surface: MicrosoftSuspensionRiskSurface;
  /** Ad, keyword, asset group or ad extension id. */
  itemId: string;
  campaignId: string | null;
  campaignName: string | null;
  /** The ad group or asset group name; null for an account-linked extension. */
  groupName: string | null;
  /** Disapproved or ActiveLimited, as Microsoft reports it. */
  editorialStatus: string;
  /** Every reason code on the item, listed or not. */
  codes: number[];
}

export interface MicrosoftSuspensionRiskSample {
  surface: MicrosoftSuspensionRiskSurface;
  campaignName: string | null;
  groupName: string | null;
  itemId: string;
  code: number;
  editorialStatus: string;
}

// ── Campaign Management v13 rows, as the check reads them ────────────────────

/** Ads and keywords are fetched per editorial status; asset groups and extensions are not. */
export type MicrosoftEditorialEntityType = 'Ad' | 'Keyword';

/** The level an ad extension is linked at. Decides which surface its issue belongs to. */
export type MicrosoftExtensionAssociationType = 'Account' | 'Campaign' | 'AdGroup';

export interface MicrosoftEditorialCampaign {
  campaignId: string;
  name: string;
  status: string;
  campaignType: string;
}

export interface MicrosoftEditorialAdGroup {
  adGroupId: string;
  name: string;
  status: string;
}

/** One ad or keyword at a not-approved editorial status. */
export interface MicrosoftEditorialItem {
  itemId: string;
  status: string;
  editorialStatus: string;
}

export interface MicrosoftEditorialAssetGroup {
  assetGroupId: string;
  campaignId: string;
  name: string;
  status: string;
  editorialStatus: string;
}

export interface MicrosoftEditorialExtensionLink {
  adExtensionId: string;
  entityId: string;
  editorialStatus: string;
}

/** `{ itemId -> reason codes }`. An item with no reasons is absent. */
export type MicrosoftEditorialReasonCodes = Map<string, number[]>;

/** What `detect` concluded from one account's live items. */
export interface MicrosoftSuspensionRiskDetection {
  /** Live items carrying at least one listed code. */
  qualifying: MicrosoftSuspensionRiskItem[];
  /** code -> how many live items carry it. Listed codes only. */
  codeCounts: Map<number, number>;
  /** Codes on live items that are not on the list, sorted. */
  unlistedCodes: number[];
  severity: IssueSeverity;
  /** The distinct themes of the listed codes found, for the title. */
  themes: string[];
  hasEgregious: boolean;
}

/** Stored as the suspension_risk_violation_microsoft issue payload. */
export interface MicrosoftSuspensionRiskPayload {
  accountId: string;
  accountName: string | null;
  codes: Array<{ code: number; tier: SuspensionRiskTier; message: string; liveItems: number }>;
  /** Up to 20 rows, one per item and listed code. */
  samples: MicrosoftSuspensionRiskSample[];
  rowsBeyondSample: number;
  /**
   * Codes on live items that are not on the list: recorded for review, never flagged. Includes
   * codes missing from Microsoft's published list (8675, 8681 and 8729 in the portfolio today).
   */
  unlistedCodes: number[];
  /** Surfaces that failed on a partial run; the counts cover only the others. */
  failedSurfaces: MicrosoftSuspensionRiskSurface[];
}
