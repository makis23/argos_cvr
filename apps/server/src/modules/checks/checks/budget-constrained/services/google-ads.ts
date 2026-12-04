// apps/server/src/modules/checks/checks/budget-constrained/services/google-ads.ts
//
// The two GAQL reads this check makes per account: the account's labels, and 30 days of daily
// rows for enabled Search, Shopping and Performance Max campaigns with spend.
//
// Two details of the query are load-bearing and are carried from the legacy handler:
//   - `metrics.cost_micros > 0`, so zero-cost days never arrive. Average daily spend is therefore
//     total cost over the number of rows, which is days the campaign actually spent.
//   - labels arrive as resource names, so they are resolved through the label query, filtered to
//     those starting `reporting_`, and the prefix stripped. That stripped value is the key into
//     reporting_targets. The spec records a probe that skipped this and reported the check 96%
//     inert; the label handling is the rule, not plumbing.
//
// Every failure throws, so the run is failed and closes nothing. NO_DATA_TO_DISPLAY reads as
// empty, which is a real answer: the account has no qualifying campaigns.

import type { BudgetConstrainedCampaign } from '@argos/types';
import { asError, describeGoogleAdsError, googleAdsCustomer } from '../../../services/google-ads';

interface Row {
  label?: { id?: unknown; name?: string | null };
  campaign?: {
    id?: unknown;
    name?: string | null;
    resource_name?: string | null;
    advertising_channel_type?: unknown;
    labels?: string[] | null;
  };
  campaign_budget?: { amount_micros?: unknown };
  segments?: { date?: string | null };
  metrics?: {
    cost_micros?: unknown;
    conversions_value?: unknown;
    search_budget_lost_impression_share?: unknown;
  };
}

const REPORTING_PREFIX = 'reporting_';

/** google-ads-api 24.1.0 returns enums as numbers, so the name has to be mapped back. */
const CHANNEL_TYPE: Record<number, string> = {
  2: 'SEARCH',
  4: 'SHOPPING',
  10: 'PERFORMANCE_MAX',
};

async function query(customerId: string, gaql: string, what: string): Promise<Row[]> {
  try {
    return (await googleAdsCustomer(customerId).query(gaql)) as unknown as Row[];
  } catch (error) {
    if (describeGoogleAdsError(error).includes('NO_DATA_TO_DISPLAY')) return [];
    throw asError(error, `${what} query failed for ${customerId}`);
  }
}

/** label id → name. */
export async function accountLabels(customerId: string): Promise<Map<string, string>> {
  const rows = await query(customerId, 'SELECT label.id, label.name FROM label', 'Label');
  const labels = new Map<string, string>();
  for (const row of rows) {
    if (row.label?.id != null) labels.set(String(row.label.id), String(row.label.name ?? ''));
  }
  return labels;
}

/**
 * Daily rows from `from` to `to` ('YYYY-MM-DD', inclusive), grouped per campaign with days oldest
 * first. Only ENABLED Search, Shopping and Performance Max campaigns, and only days with spend.
 */
export async function campaignDays(
  customerId: string,
  from: string,
  to: string,
  labels: ReadonlyMap<string, string>,
): Promise<BudgetConstrainedCampaign[]> {
  const rows = await query(
    customerId,
    `SELECT campaign.id, campaign.name, campaign.resource_name,
            campaign.advertising_channel_type, campaign.labels,
            campaign_budget.amount_micros, segments.date,
            metrics.cost_micros, metrics.conversions_value,
            metrics.search_budget_lost_impression_share
       FROM campaign
      WHERE campaign.status = 'ENABLED'
        AND campaign.advertising_channel_type IN ('SEARCH', 'SHOPPING', 'PERFORMANCE_MAX')
        AND segments.date BETWEEN '${from}' AND '${to}'
        AND metrics.cost_micros > 0
      ORDER BY campaign.id, segments.date`,
    'Campaign',
  );

  const campaigns = new Map<string, BudgetConstrainedCampaign>();
  for (const row of rows) {
    const campaignId = row.campaign?.id == null ? '' : String(row.campaign.id);
    const date = String(row.segments?.date ?? '');
    if (campaignId === '' || date === '') continue;

    if (!campaigns.has(campaignId)) {
      const channel = Number(row.campaign?.advertising_channel_type);
      campaigns.set(campaignId, {
        campaignId,
        resourceName:
          row.campaign?.resource_name ?? `customers/${customerId}/campaigns/${campaignId}`,
        name: String(row.campaign?.name ?? ''),
        channelType: CHANNEL_TYPE[channel] ?? String(row.campaign?.advertising_channel_type ?? ''),
        dailyBudget: Number(row.campaign_budget?.amount_micros ?? 0) / 1e6,
        tierLabels: (row.campaign?.labels ?? [])
          .map((resource) => labels.get(String(resource).split('/').pop() ?? '') ?? '')
          .filter((name) => name.startsWith(REPORTING_PREFIX))
          .map((name) => name.slice(REPORTING_PREFIX.length)),
        days: [],
      });
    }

    const share = row.metrics?.search_budget_lost_impression_share;
    campaigns.get(campaignId)!.days.push({
      date,
      cost: Number(row.metrics?.cost_micros ?? 0) / 1e6,
      conversionValue: Number(row.metrics?.conversions_value ?? 0),
      budgetLostImpressionShare: share === null || share === undefined ? null : Number(share),
    });
  }

  for (const campaign of campaigns.values()) {
    campaign.days.sort((a, b) => a.date.localeCompare(b.date));
  }
  return [...campaigns.values()];
}
