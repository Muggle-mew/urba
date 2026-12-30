import { FACTION_REPS, OATH_RULES, type FactionId } from '@urba/shared';

export type Membership =
  | { factionId: null; hasSworn: boolean }
  | { factionId: FactionId; hasSworn: true };

type OathQuote =
  | { ok: false; reason: 'level' | 'representative' | 'leave-first' | 'gold' }
  | { ok: true; action: 'enter' | 'exit'; cost: number; next: Membership };

// Только предварительный расчёт. При подтверждении нужно заново проверить текущее состояние.
export function quoteOath(
  hero: Membership & { level: number; locationId: string; gold: number },
  npcId: string,
): OathQuote {
  if (hero.level < OATH_RULES.minLevel) return { ok: false, reason: 'level' };
  const rep = FACTION_REPS.find(r => r.npcId === npcId && r.locationId === hero.locationId);
  if (!rep) return { ok: false, reason: 'representative' };
  if (hero.factionId !== null && hero.factionId !== rep.factionId) {
    return { ok: false, reason: 'leave-first' };
  }
  const leaving = hero.factionId !== null;
  const cost = leaving ? OATH_RULES.exitCost : hero.hasSworn ? OATH_RULES.reentryCost : 0;
  if (hero.gold < cost) return { ok: false, reason: 'gold' };
  return {
    ok: true, action: leaving ? 'exit' : 'enter', cost,
    next: { factionId: leaving ? null : rep.factionId, hasSworn: true },
  };
}
