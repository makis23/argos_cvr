// apps/server/src/modules/checks/checks/budget-constrained/services/argos.ts
//
// The one Argos read: reporting_targets for the account's websites. A failure here makes the run
// partial, not failed (spec, Run Recording), so the caller catches it.

import { RowDataPacket } from 'mysql2';
import type { BudgetConstrainedTierTarget, BudgetConstrainedTierTargets } from '@argos/types';
import { argosPool } from '../../../../../config/database';
import { parseTarget } from '../detect';

interface TargetRow extends RowDataPacket {
  site_id: number;
  tier_name: string | null;
  target: string | null;
}

/**
 * Targets for these websites, in the order given (the pinned website first), the same rule
 * cpc-spike uses. `raw` keeps the rejected values so the payload can say "this tier is marked
 * ExCOS" rather than "no target", which are different facts for whoever reads the issue.
 */
export async function tierTargets(
  websiteIds: readonly number[],
): Promise<BudgetConstrainedTierTargets> {
  if (websiteIds.length === 0) return { usable: [], raw: new Map(), anyRows: false };

  const [rows] = await argosPool.query<TargetRow[]>(
    `SELECT site_id, tier_name, target FROM reporting_targets
      WHERE site_id IN (?) AND tier_name IS NOT NULL AND tier_name <> ''`,
    [websiteIds],
  );

  const usable: BudgetConstrainedTierTarget[] = [];
  const raw = new Map<string, number>();
  for (const websiteId of websiteIds) {
    for (const row of rows) {
      if (Number(row.site_id) !== websiteId) continue;
      const tierName = String(row.tier_name);
      const numeric = Number(String(row.target ?? '').trim());
      if (Number.isFinite(numeric) && !raw.has(tierName)) raw.set(tierName, numeric);
      const target = parseTarget(row.target);
      if (target !== null) usable.push({ websiteId, tierName, target });
    }
  }
  return { usable, raw, anyRows: rows.length > 0 };
}
