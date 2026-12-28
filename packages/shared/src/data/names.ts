// Генератор собственных случайных имён по фракциям (пост-апокалипсис).
import type { Faction } from '../types';

const SYLLABLES: Record<Faction, string[]> = {
  ark: ['арк', 'тор', 'рен', 'инж', 'дар', 'мил', 'ир', 'вен', 'аль', 'эль', 'мон', 'тер'],
  ash: ['пеп', 'мор', 'векс', 'нуар', 'уголь', 'тен', 'зар', 'чад', 'рэй', 'вен', 'тор', 'лэй'],
  rusted: ['зир', 'фрак', 'ксал', 'хар', 'вих', 'нор', 'гро', 'пси', 'рей', 'ур', 'шра', 'мал'],
  anarchy: ['бунт', 'рог', 'клык', 'сор', 'дик', 'вол', 'скай', 'джо', 'хак', 'рев', 'шок', 'бар'],
  circuit: ['вольт', 'ток', 'неон', 'конт', 'байт', 'чип', 'сиг', 'мод', 'дуг', 'зер', 'код', 'линк'],
};

const SUFFIXES = ['', 'а', 'ий', 'он', 'ар', 'эль', 'ин', 'орн'];

export function randomName(faction: Faction, rand: () => number = Math.random): string {
  const roots = SYLLABLES[faction];
  const first = roots[Math.floor(rand() * roots.length)];
  const second = roots[Math.floor(rand() * roots.length)];
  const suffix = SUFFIXES[Math.floor(rand() * SUFFIXES.length)];
  const raw = first + second + suffix;
  return raw.charAt(0).toUpperCase() + raw.slice(1);
}
