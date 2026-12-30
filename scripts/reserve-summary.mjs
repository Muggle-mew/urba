// Node 24. Проверяем каждую строку против исходной серии до агрегирования.
import { readFileSync } from 'node:fs';
import assert from 'node:assert/strict';
const read = file => {
  const [head, ...lines] = readFileSync(file, 'utf8').trim().split(/\r?\n/);
  const keys = head.split(',');
  return lines.map(line => {
    const cells = line.split(',');
    assert.equal(cells.length, keys.length);
    return Object.fromEntries(keys.map((k,i) => [k,cells[i]]));
  });
};
const old = read('docs/charge.csv');
const runs = read(process.argv[2] ?? 'docs/reserve.csv');
assert.equal(runs.length, 60);
console.log('|Ур.|Цена|Резерв|В/П/Н|Ходы/старт|Ходы/бой|Лечений|Одиночных|Без лечения¹|Оплата|Заряд²|Босс %|Фаза 2 %|');
console.log('|---|---|---|---|---|---|---|---|---|---|---|---|---|');
for (const level of ['4','7']) for (const rule of ['base','C3','C5']) for (const save of ['false','true']) {
  const group = runs.filter(r => r.level === level && r.rule === rule && r.save === save);
  assert.equal(group.length,5);
  assert.equal(new Set(group.map(r => r.faction)).size,5);
  for (const r of group) {
    const ref = old.find(o => o.level === level && o.rule === rule && o.faction === r.faction && o.heal === 'true');
    assert.ok(ref);
    for (const key of Object.keys(ref)) {
      if (key === 'index') continue;
      if (save === 'true' && rule === 'C3' && Object.keys(ref).indexOf(key) >= Object.keys(ref).indexOf('reached')) continue;
      assert.equal(r[key],ref[key],r.index+' '+key);
    }
    assert.equal(+r.trials,3000);
    assert.equal(+r.victory + +r.defeat + +r.draw,3000);
    assert.ok(+r.phase2 <= +r.reached && +r.reached <= 3000);
    assert.equal(+r.paid,({base:0,C3:3,C5:5})[rule]*(r.turns-r.heals-r.singles));
    if(save === 'true') assert.ok(+r.singles >= +r.missedHeal);
  }
  const sum = k => group.reduce((a,r)=>a+Number(r[k]),0);
  const ratio = (k,den,scale=1) => (scale*sum(k)/sum(den)).toFixed(2).replace('.',',');
  console.log('|'+[level,rule,save==='true'?'да':'нет',['victory','defeat','draw'].map(sum).join('/'),
    ratio('turns','trials'),ratio('turns','fights'),...['heals','singles','missedHeal','paid'].map(sum),
    ratio('chargeAtBoss','reached'),ratio('reached','trials',100),ratio('phase2','trials',100)].join('|')+'|');
}
