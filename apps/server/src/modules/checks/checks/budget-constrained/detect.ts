// apps/server/src/modules/checks/checks/budget-constrained/detect.ts
//
// The rule, kept pure so it can be tested without the API.
// Spec: https://statbid.atlassian.net/wiki/spaces/sb/pages/964231172

import type {
  BudgetConstrainedCampaign,
  BudgetConstrainedDetection,
  BudgetConstrainedFinding,
  BudgetConstrainedSkipped,
  BudgetConstrainedTierTarget,
} from '@argos/types';

/** Spec, Calculation Steps. PMax always takes the non-brand threshold. */
export const BRAND_THRESHOLD = 0.05;
export const NONBRAND_THRESHOLD = 0.1;

/** Too little data to average a share over. */
export const MIN_TOTAL_SPEND = 100;

/** Performance is near enough to target that the cap is treated as deliberate. */
export const COS_ACCEPTABLE_FRACTION = 0.8;

/**
 * Lost share is clamped before projecting the extra spend. The ratio explodes near 1 — 0.99 would
 * project 99x the current spend — and the figure is directional, not a bid simulation. This is the
 * legacy handler's LOST_IS_RECOVERY_CAP, carried across deliberately. The spec's measure table had
 * the uncapped formula until 9 October 2026; the difference decides severity on the largest issue
 * in the portfolio ($288 clamped against $526 uncapped, either side of the $500 cut).
 */
export const LOST_SHARE_CLAMP = 0.8;

/**
 * A target of 1 or more is a marker, not a target.
 *
 * reporting_targets stores fractions: 148 of 150 rows are between 0.03 and 0.86. The four that
 * hold exactly 1 are named ExCOS, exCOS, DemGen and Tactical Spend USA — tiers deliberately kept
 * out of cost-of-sale reporting. Read as a 100% target the raise condition becomes "cost of sale
 * under 80%", which nearly every campaign meets, so such a tier would raise an opportunity every
 * week forever. Measured 9 October 2026: it already does. ScaffoldMart's
 * "[SB] Tier exCOS: PMax Non-Menards Area" is 1 of the 30 issues, matched to tier exCOS at
 * target 1. The legacy handler excludes a target of 0 and not this.
 */
export const EXCLUDED_TARGET_MARKER = 1;

/** Name first, then labels; non-brand wins over brand so "Non-Brand ... Brand Adj" is non-brand. */
export function isBrandCampaign(name: string, tierLabels: readonly string[]): boolean {
  const text = `${name} ${tierLabels.join(' ')}`;
  if (/non.?brand/i.test(text)) return false;
  return /brand/i.test(text);
}

/** A usable target, or null. Zero, blank and the >= 1 marker are all "no target". */
export function parseTarget(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null;
  const text = String(raw).trim();
  if (text === '') return null;
  const value = Number(text);
  if (!Number.isFinite(value) || value <= 0) return null;
  return value >= EXCLUDED_TARGET_MARKER ? null : value;
}

/**
 * The first tier target matching one of the campaign's labels. `targets` is ordered with the
 * pinned website first, so a tier name present on two websites of a shared account resolves to
 * the pinned one — the same rule cpc-spike uses.
 */
function findTarget(
  tierLabels: readonly string[],
  targets: readonly BudgetConstrainedTierTarget[],
): BudgetConstrainedTierTarget | null {
  for (const target of targets) {
    if (tierLabels.includes(target.tierName)) return target;
  }
  return null;
}

/**
 * Whether a campaign past the threshold matched a tier whose target is the excluded marker. Used
 * only to tell "no target at all" from "deliberately excluded" in the payload.
 */
function matchedExcludedTier(
  tierLabels: readonly string[],
  rawTargets: ReadonlyMap<string, number>,
): string | null {
  for (const label of tierLabels) {
    const raw = rawTargets.get(label);
    if (raw !== undefined && raw >= EXCLUDED_TARGET_MARKER) return label;
  }
  return null;
}

export function detect(
  campaigns: readonly BudgetConstrainedCampaign[],
  targets: readonly BudgetConstrainedTierTarget[],
  rawTargetsByTier: ReadonlyMap<string, number>,
): BudgetConstrainedDetection {
  const findings: BudgetConstrainedFinding[] = [];
  const skipped: BudgetConstrainedSkipped[] = [];

  for (const campaign of campaigns) {
    const totalCost = campaign.days.reduce((sum, day) => sum + day.cost, 0);
    if (totalCost < MIN_TOTAL_SPEND) continue;

    const withShare = campaign.days.filter((day) => day.budgetLostImpressionShare !== null);
    if (withShare.length === 0) continue;
    const avgLostImpressionShare =
      withShare.reduce((sum, day) => sum + (day.budgetLostImpressionShare ?? 0), 0) /
      withShare.length;

    const isPmax = campaign.channelType === 'PERFORMANCE_MAX';
    const isBrand = !isPmax && isBrandCampaign(campaign.name, campaign.tierLabels);
    const threshold = isBrand ? BRAND_THRESHOLD : NONBRAND_THRESHOLD;
    if (avgLostImpressionShare <= threshold) continue;

    const target = findTarget(campaign.tierLabels, targets);
    if (target === null) {
      const excludedTier = matchedExcludedTier(campaign.tierLabels, rawTargetsByTier);
      skipped.push({
        campaignName: campaign.name,
        reason: excludedTier === null ? 'no_target' : 'excluded_tier_marker',
        tierName: excludedTier,
      });
      continue;
    }

    const totalRevenue = campaign.days.reduce((sum, day) => sum + day.conversionValue, 0);
    if (totalRevenue <= 0) {
      // The fixed next step says the campaign converts better than its target, which cannot be
      // said of one with no conversions. Measured 9 October 2026: 3 campaigns.
      skipped.push({
        campaignName: campaign.name,
        reason: 'no_revenue',
        tierName: target.tierName,
      });
      continue;
    }

    const currentCos = totalCost / totalRevenue;
    if (currentCos >= COS_ACCEPTABLE_FRACTION * target.target) {
      skipped.push({
        campaignName: campaign.name,
        reason: 'cos_near_target',
        tierName: target.tierName,
      });
      continue;
    }

    // Zero-cost days never arrive: the query filters on cost_micros > 0.
    const avgDailySpend = totalCost / campaign.days.length;
    const clamped = Math.min(avgLostImpressionShare, LOST_SHARE_CLAMP);

    findings.push({
      campaign,
      avgLostImpressionShare,
      threshold,
      isBrand,
      avgDailySpend,
      currentCos,
      targetCos: target.target,
      tierName: target.tierName,
      websiteId: target.websiteId,
      impliedExtraDailySpend: avgDailySpend * (clamped / (1 - clamped)),
      cosHeadroom: target.target - currentCos,
      daysWithShare: withShare.length,
    });
  }

  findings.sort((a, b) => b.impliedExtraDailySpend - a.impliedExtraDailySpend);
  return { findings, skipped };
}
