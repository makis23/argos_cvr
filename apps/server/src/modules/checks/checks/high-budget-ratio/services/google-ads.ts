// apps/server/src/modules/checks/checks/high-budget-ratio/services/google-ads.ts
//
// The one GAQL read per account: 49 days of daily cost for enabled, non-Performance Max campaigns
// with their budget.
//
// The end-date field is `campaign.end_date_time`. `campaign.end_date` is not a field in v24 and
// the query is rejected outright with "Unrecognized field in the query" (query_error 32).
//
// The query segments by date and filters on cost, so it only ever returns campaigns that spent in
// the window. A campaign with no spend at all never reaches any rule — it is invisible rather than
// excluded, which the spec records as a blind spot: a campaign spending nothing is holding all of
// its budget.
//
// Every failure throws, so the run is failed and closes nothing. NO_DATA_TO_DISPLAY reads as
// empty, which is a real answer.

import type { HighBudgetRatioCampaign } from '@argos/types';
import { asError, describeGoogleAdsError, googleAdsCustomer } from '../../../services/google-ads';

interface Row {
  campaign?: {
    id?: unknown;
    name?: string | null;
    resource_name?: string | null;
    advertising_channel_type?: unknown;
    end_date_time?: string | null;
  };
  campaign_budget?: { amount_micros?: unknown; explicitly_shared?: unknown };
  segments?: { date?: string | null };
  metrics?: { cost_micros?: unknown };
}

/** google-ads-api 24.1.0 returns enums as numbers. */
const CHANNEL_TYPE: Record<number, string> = {
  2: 'SEARCH',
  3: 'DISPLAY',
  4: 'SHOPPING',
  6: 'VIDEO',
  8: 'LOCAL',
  9: 'SMART',
  11: 'LOCAL_SERVICES',
  13: 'TRAVEL',
  14: 'DEMAND_GEN',
};

/** Daily rows from `from` to `to` ('YYYY-MM-DD', inclusive), grouped per campaign, oldest first. */
export async function campaignDays(
  customerId: string,
  from: string,
  to: string,
): Promise<HighBudgetRatioCampaign[]> {
  let rows: Row[];
  try {
    rows = (await googleAdsCustomer(customerId).query(
      `SELECT campaign.id, campaign.name, campaign.resource_name,
              campaign.advertising_channel_type, campaign.end_date_time,
              campaign_budget.amount_micros, campaign_budget.explicitly_shared,
              segments.date, metrics.cost_micros
         FROM campaign
        WHERE campaign.status = 'ENABLED'
          AND campaign.advertising_channel_type != 'PERFORMANCE_MAX'
          AND segments.date BETWEEN '${from}' AND '${to}'
          AND metrics.cost_micros > 0
        ORDER BY campaign.id, segments.date`,
    )) as unknown as Row[];
  } catch (error) {
    if (describeGoogleAdsError(error).includes('NO_DATA_TO_DISPLAY')) return [];
    throw asError(error, `Campaign query failed for ${customerId}`);
  }

  const campaigns = new Map<string, HighBudgetRatioCampaign>();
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
        sharedBudget: Boolean(row.campaign_budget?.explicitly_shared),
        endDate: row.campaign?.end_date_time ?? null,
        days: [],
      });
    }

    campaigns.get(campaignId)!.days.push({
      date,
      cost: Number(row.metrics?.cost_micros ?? 0) / 1e6,
    });
  }

  for (const campaign of campaigns.values())
    campaign.days.sort((a, b) => a.date.localeCompare(b.date));
  return [...campaigns.values()];
}
