import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// Только таблицы симулятора с простыми ID и числами без кавычек и запятых в полях.
function rows(file: string) {
  const [header, ...lines] = readFileSync(new URL('../../../docs/' + file + '.csv', import.meta.url), 'utf8')
    .trim().split(/\r?\n/);
  const keys = header.split(',');
  return lines.map(line => {
    const values = line.split(',');
    if (values.length !== keys.length) throw Error(file + ': неверное число полей');
    return Object.fromEntries(keys.map((key, i) => [key, values[i]]));
  });
}

it('C1: вторая фаза не определяет знаменатель побед', () => {
  const r = rows('bunker-neutral').find(x => x.faction === 'neutral' && x.level === '7' && x.mode === 'noStim');
  expect(r).toMatchObject({trials: '3000', reached: '3000', phase2: '2999', victory: '2522'});
  const mixed = rows('mixed').find(x => x.mode === 'route')!;
  const novice = rows('novice').find(x => x.level === '4' && x.plan === 'mixed' &&
    x.bought === 'true' && x.single === 'false')!;
  expect(mixed.starts).toBe(novice.trials);
  for (const key of ['victory', 'defeat', 'draw', 'reached', 'phase2']) expect(mixed[key]).toBe(novice[key]);
});

it('D50: отдельный подсчёт по победам, C5: разница до округления', () => {
  const data = rows('variants');
  const singles = data.filter(x => x.zone.length === 2);
  const pairs = data.filter(x => x.variant === 'D50');
  expect(pairs).toHaveLength(75);
  expect(pairs.filter(p => singles.some(s => s.enemy === p.enemy && s.faction === p.faction &&
    Number(s.victory) > Number(p.victory)))).toHaveLength(56);
  const wins = (v: string) => data.filter(x => x.zone === 'Z12' && x.variant === v)
    .reduce((sum, r) => sum + Number(r.victory), 0);
  expect(wins('base') - wins('C5')).toBe(39);
});
