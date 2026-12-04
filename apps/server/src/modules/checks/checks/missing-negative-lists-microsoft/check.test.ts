// apps/server/src/modules/checks/checks/missing-negative-lists-microsoft/check.test.ts
//
// The naming rule, and the three cases the spec says the check turns on: zero lists is an issue
// rather than silence, the second branded spelling is load-bearing, and a disqualifying word
// voids a match.

import { describe as group, expect, it } from 'vitest';
import type { MicrosoftNegativeList } from '@argos/types';
import { detect, DISQUALIFIERS, normalise } from './rule';

const lists = (...names: string[]): MicrosoftNegativeList[] =>
  names.map((name) => ({ name, associations: null }));

const BRANDED = '[SB] Standard Branded Negation List';
const ACCOUNT_WIDE = '[SB] Account Wide Negatives';

group('normalise', () => {
  it('lowercases, turns hyphens into spaces and drops punctuation', () => {
    // The brackets go but the letters stay, so the prefix survives as "sb". That is why the
    // required phrases are matched as substrings rather than compared whole.
    expect(normalise('[SB] Account-wide Negatives')).toBe('sb account wide negatives');
  });

  it('collapses runs of spaces and trims', () => {
    expect(normalise('  [SB]   Account   Wide  Negatives  ')).toBe('sb account wide negatives');
  });
});

group('detect', () => {
  it('passes an account holding both lists under their standard names', () => {
    const d = detect(lists(BRANDED, ACCOUNT_WIDE));
    expect(d.missing).toEqual([]);
    expect(d.satisfiedBy.map((s) => s.name)).toEqual([BRANDED, ACCOUNT_WIDE]);
  });

  it('treats zero lists as both missing, not as nothing to report', () => {
    // The spec is explicit: an account with no negative lists genuinely has neither required one.
    expect(detect([]).missing).toEqual([BRANDED, ACCOUNT_WIDE]);
  });

  it('matches as a substring, so a longer descriptive name still counts', () => {
    // Live on Link Imaging 36004548 and ScaffoldMart, 9 October 2026.
    const d = detect(
      lists(
        '[SB] Standard Branded Negation List of Branded Phrasal Negatives for Non-Brand Campaigns',
        ACCOUNT_WIDE,
      ),
    );
    expect(d.missing).toEqual([]);
  });

  it('accepts the second branded spelling, which one account depends on', () => {
    // Link Imaging 2544740 carries "Negative", not "Negation", and nothing else satisfies it.
    // The Google twin accepts "negation" only and would raise a false issue here.
    const d = detect(lists('[SB] Standard Branded Negative List', ACCOUNT_WIDE));
    expect(d.missing).toEqual([]);
    expect(d.satisfiedBy[0]!.name).toBe('[SB] Standard Branded Negative List');
  });

  it('voids a match carrying a disqualifying word, and says which word', () => {
    const d = detect(lists(BRANDED, '[SB] (Minor) Account Wide Negatives'));
    expect(d.missing).toEqual([ACCOUNT_WIDE]);
    expect(d.disqualified).toEqual([
      { name: '[SB] (Minor) Account Wide Negatives', standard: ACCOUNT_WIDE, word: 'minor' },
    ]);
  });

  it('still passes when a clean list sits alongside a disqualified variant', () => {
    // This is why the qualifier rule changes no outcome today: every account holding a
    // disqualified variant also holds a clean one.
    const d = detect(lists(BRANDED, '[SB] Minor Account Wide Negatives', ACCOUNT_WIDE));
    expect(d.missing).toEqual([]);
    expect(d.disqualified).toHaveLength(1);
  });

  it('reports one missing list when the other is held', () => {
    // MonkeySports 14092, 9 October 2026.
    const d = detect(lists('[SB] Account Wide Negatives, All Sports'));
    expect(d.missing).toEqual([BRANDED]);
  });

  it('passes a list whose name only says Non-Standard, which is the known false pass', () => {
    // My Binding 189206024. "non standard" is NOT a disqualifier yet: the convention has not been
    // confirmed. The satisfying name is recorded in the payload so a reader can see it.
    const name =
      "[SB] Non-Standard ' [SB] Standard Branded Negation List' - because of Binding101 Terms";
    const d = detect(lists(name, ACCOUNT_WIDE));
    expect(d.missing).toEqual([]);
    expect(d.satisfiedBy[0]!.name).toBe(name);
    expect(DISQUALIFIERS).not.toContain('non standard');
  });

  it('records the first clean match when several satisfy one requirement', () => {
    const d = detect(lists(BRANDED, '[SB] Standard Branded Negative List', ACCOUNT_WIDE));
    expect(d.satisfiedBy[0]!.name).toBe(BRANDED);
  });
});
