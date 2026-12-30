import { expect, it } from 'vitest';
import { ABILITY_UNLOCKS, FACTION_REPS, LOCATION_BY_ID, NPCS } from '@urba/shared';
import { quoteOath } from '../src/oath';

const ustav = FACTION_REPS.find(r => r.factionId === 'ustav')!;
const pepel = FACTION_REPS.find(r => r.factionId === 'pepel')!;
const start = {
  level: 11, locationId: ustav.locationId, gold: 0, factionId: null, hasSworn: false,
} as const;

it('у каждой фракции своё согласованное место присяги', () => {
  expect(new Set(FACTION_REPS.map(r => r.locationId)).size).toBe(5);
  expect(Object.fromEntries(FACTION_REPS.map(r => [r.factionId, r.locationId]))).toEqual({
    ustav: 'loc_shelter12',
    pepel: 'loc_salt',
    anarhiya: 'loc_salt_tract',
    kontur: 'loc_kuznya',
    oskolki: 'loc_old_city_ruins',
  });
});

it('каждый из пяти представителей достижим с возвратом, его ID свободен', () => {
  expect(FACTION_REPS).toHaveLength(5);
  expect(new Set(FACTION_REPS.map(r => r.factionId)).size).toBe(5);
  expect(new Set(FACTION_REPS.map(r => r.npcId)).size).toBe(5);
  for (const rep of FACTION_REPS) {
    expect(NPCS.some(n => n.id === rep.npcId)).toBe(false);
    const seen = new Set([rep.locationId]);
    for (const id of seen) for (const edge of LOCATION_BY_ID[id].neighbors) seen.add(edge.id);
    for (const other of FACTION_REPS) expect(seen.has(other.locationId)).toBe(true);
  }
});

it('присяга только с 11-го у выбранного представителя, навыки пока не открываются', () => {
  expect(ABILITY_UNLOCKS).toEqual([]);
  for (const rep of FACTION_REPS) {
    const hero = {...start, locationId: rep.locationId};
    expect(quoteOath({...hero, level: 10}, rep.npcId)).toEqual({ok: false, reason: 'level'});
    expect(quoteOath(hero, rep.npcId)).toEqual({
      ok: true, action: 'enter', cost: 0, next: {factionId: rep.factionId, hasSworn: true},
    });
  }
});

it('представитель принимает присягу только в своей локации, Мирон её не принимает', () => {
  for (const rep of FACTION_REPS) {
    for (const other of FACTION_REPS) {
      if (other.locationId === rep.locationId) continue;
      expect(quoteOath({...start, locationId: other.locationId}, rep.npcId))
        .toEqual({ok: false, reason: 'representative'});
    }
  }
  expect(quoteOath(start, 'npc_overseer')).toEqual({ok: false, reason: 'representative'});
});

it('до 11-го уровня проверка уровня предшествует проверкам места, NPC и денег', () => {
  const young = {...start, level: 10, hasSworn: true};
  for (const id of [pepel.npcId, 'npc_overseer', ustav.npcId]) {
    expect(quoteOath(young, id)).toEqual({ok: false, reason: 'level'});
  }
});

it('ровно 500 хватает и на выход, и на отдельное повторное вступление', () => {
  for (const rep of FACTION_REPS) {
    const neutral = {...start, locationId: rep.locationId, hasSworn: true, gold: 500} as const;
    const member = {...neutral, factionId: rep.factionId};
    expect(quoteOath(member, rep.npcId)).toEqual({
      ok: true, action: 'exit', cost: 500, next: {factionId: null, hasSworn: true},
    });
    expect(quoteOath(neutral, rep.npcId)).toEqual({
      ok: true, action: 'enter', cost: 500, next: {factionId: rep.factionId, hasSworn: true},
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
