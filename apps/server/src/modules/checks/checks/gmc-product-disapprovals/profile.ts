// apps/server/src/modules/checks/checks/gmc-product-disapprovals/profile.ts
//
// How the issue detail and its AI analysis treat this check's issues (docs/CHECK_PORTING.md).

import type { IssueAnalysisCheckProfile } from '@argos/types';
import { SHOPPING_STRUCTURE } from '../../services/profile';

/** Example products sent to Google's issue explanation: one call each. */
const MAX_PRODUCTS = 6;

export const gmcProductDisapprovalsProfile: IssueAnalysisCheckProfile = {
  payloadNotes: [
    'One issue per Merchant Center account while its Shopping disapprovals are alert-worthy.',
    'payload.countries: per country and channel (online/local) — total products, disapproved products, disapproval rate %, severity.',
    'payload.topIssues: the largest item-level issue codes with the number of products each affects.',
    'payload.disapprovedIssueCodes: every disapproving issue code with its product count.',
    'payload.revenueFromAffectedProducts: conversion value of the disapproved products over the last 30 days (null when unavailable).',
    'payload.baseSeverity / elevatedByRevenue: severity from the rates, and whether revenue at risk raised it.',
    'payload.hasHighPriorityCode: a policy violation code that is always treated as urgent.',
    'Measures: disapproved_products, total_products, disapproval_rate_pct, countries_affected, revenue_at_risk_30d.',
    'issue.firstSeen is when this check first found the problem, not when products were disapproved — the check is new. Use products.onset for when disapprovals actually started.',
  ].join('\n'),
  changeResourceTypes: SHOPPING_STRUCTURE,
  products: 'disapproved',
  sources: [
    {
      // Google's own explanation of the account's issues and of the example products' issues.
      source: 'merchant_issue_resolution',
      params: (issue) => {
        const merchantId = issue.productsMerchantId ?? issue.entityId;
        if (!merchantId) return null;
        return { merchantId, includeAccount: true, productIds: issue.exampleProductIds.slice(0, MAX_PRODUCTS) };
      },
    },
  ],
};
