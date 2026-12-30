// #12, аудит PR #26. У каждого кода отказа присяги (включая dungeon) есть понятный текст.
import { describe, expect, it } from 'vitest';
import { OATH_RULES } from '@urba/shared';
import { OATH_ERROR_TEXT, oathErrorText } from './oathText';

describe('#12 · тексты отказов присяги', () => {
  it('все коды движка имеют непустой текст', () => {
    const codes = ['legacy', 'level', 'representative', 'leave-first', 'dungeon', 'gold', 'travel', 'battle', 'intent'];
    for (const code of codes) {
      expect(OATH_ERROR_TEXT[code], code).toBeTruthy();
      expect(oathErrorText(code).length, code).toBeGreaterThan(10);
    }
  });

  it('запрет в подземелье объяснён в UI', () => {
    expect(oathErrorText('dungeon')).toContain('подземел');
    expect(oathErrorText('dungeon')).not.toBe(oathErrorText('unknown-code'));
    expect(oathErrorText('dungeon')).not.toBe(OATH_ERROR_TEXT.gold);
  });

  it('порог уровня берётся из OATH_RULES, неизвестный код — общий текст', () => {
    expect(oathErrorText('level')).toContain(String(OATH_RULES.minLevel));
    expect(oathErrorText('unknown-code')).toBe('Не удалось оформить присягу.');
  });
});
