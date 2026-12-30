import { expect, it } from 'vitest';
import { ABILITY_UNLOCKS, FACTION_REPS, LOCATION_BY_ID, NPCS } from '@urba/shared';
import { quoteOath } from '../src/oath';

const [ustav, pepel] = FACTION_REPS;
const start = {
  level: 11, locationId: ustav.locationId, gold: 0, factionId: null, hasSworn: false,
} as const;

it('каждый из пяти представителей достижим с возвратом, его NPC заведён в данных', () => {
  expect(FACTION_REPS).toHaveLength(5);
  expect(new Set(FACTION_REPS.map(r => r.factionId)).size).toBe(5);
  expect(new Set(FACTION_REPS.map(r => r.npcId)).size).toBe(5);
  for (const rep of FACTION_REPS) {
    // #12, PR5: представители заведены в NPC и стоят в своей локации.
    const npc = NPCS.find(n => n.id === rep.npcId);
    expect(npc, rep.npcId).toBeTruthy();
    expect(npc?.role).toBe('representative');
    expect(npc?.locationId).toBe(rep.locationId);
    expect(LOCATION_BY_ID[rep.locationId].npcs).toContain(rep.npcId);
    const seen = new Set([rep.locationId]);
    for (const id of seen) for (const edge of LOCATION_BY_ID[id].neighbors) seen.add(edge.id);
    for (const other of FACTION_REPS) expect(seen.has(other.locationId)).toBe(true);
  }
});

it('присяга только с 11-го у выбранного представителя, навыки пока не открываются', () => {
  expect(ABILITY_UNLOCKS).toEqual([]);
  expect(quoteOath(start, pepel.npcId)).toEqual({ok: false, reason: 'representative'});
  for (const rep of FACTION_REPS) {
    const hero = {...start, locationId: rep.locationId};
    expect(quoteOath({...hero, level: 10}, rep.npcId)).toEqual({ok: false, reason: 'level'});
    expect(quoteOath(hero, rep.npcId)).toEqual({
      ok: true, action: 'enter', cost: 0, next: {factionId: rep.factionId, hasSworn: true},
    });
  }
});

it('прямой переход запрещён, выход и новое вступление считаются отдельно', () => {
  const member = {...start, factionId: ustav.factionId, hasSworn: true, gold: 1000} as const;
  expect(quoteOath({...member, locationId: pepel.locationId}, pepel.npcId))
    .toEqual({ok: false, reason: 'leave-first'});
  expect(quoteOath({...member, gold: 499}, ustav.npcId)).toEqual({ok: false, reason: 'gold'});
  const leave = quoteOath(member, ustav.npcId);
  expect(leave).toEqual({ok: true, action: 'exit', cost: 500, next: {factionId: null, hasSworn: true}});
  if (!leave.ok) throw Error('Ожидался выход');
  for (const rep of [ustav, pepel]) {
    const neutral = {...member, ...leave.next, locationId: rep.locationId, gold: member.gold - leave.cost};
    expect(quoteOath({...neutral, gold: 499}, rep.npcId)).toEqual({ok: false, reason: 'gold'});
    expect(quoteOath(neutral, rep.npcId)).toEqual({
      ok: true, action: 'enter', cost: 500, next: {factionId: rep.factionId, hasSworn: true},
    });
  }
  expect(member.gold).toBe(1000);
});
