// 002:T218 (N6): what the shared text rule takes and refuses (`text.ts`).
import { describe, expect, it } from 'vitest';

import { chatSendInput } from './chat.js';
import { discoveryBrowseInput } from './discovery.js';
import { displayName, onboardingCompleteInput } from './onboarding.js';
import { typedLine, typedName, typedText } from './text.js';

const text = typedText({ min: 1, max: 40 });
const line = typedLine({ min: 1, max: 40 });
const takes = (schema: { safeParse(value: unknown): { success: boolean } }, value: unknown) =>
  schema.safeParse(value).success;

describe('the shared text rule (002:T218)', () => {
  it('refuses a NUL and the other control characters in a text, a line and a name', () => {
    for (const value of ['a\u0000b', 'a\u0007b', 'a\u001bb', 'a\u0085b']) {
      expect([takes(text, value), takes(line, value), takes(displayName, value)]).toEqual([
        false,
        false,
        false,
      ]);
    }
  });

  it('keeps a message’s line breaks, tabs and emoji, and refuses a break in a line', () => {
    const message = 'السلام عليكم\r\n\tكيف حالك؟ 👨‍👩‍👧';
    expect(text.parse(message)).toBe(message);
    expect(takes(line, 'one\ntwo')).toBe(false);
    expect(takes(displayName, 'محمد\nأحمد')).toBe(false);
  });

  it('trims, then counts', () => {
    expect(text.parse('  a  ')).toBe('a');
    expect(takes(text, '   ')).toBe(false);
    expect(takes(text, 'a'.repeat(41))).toBe(false);
    expect(typedText({ max: 5 }).parse('  ')).toBe('');
  });

  it('asks a name for a visible letter and refuses what is not seen or turns the line round', () => {
    for (const name of ['سارة عادل', 'محمد\u200cرضا', "O'Neil 2", '李雷']) {
      expect(takes(displayName, name), name).toBe(true);
    }
    for (const name of [
      '\u200b\u200b',
      '\u200d\u200d',
      '\u202eمحمد',
      'محمد\u2028أحمد',
      'محمد\u2066',
      '123',
      '🙂🙂',
    ]) {
      expect(takes(displayName, name), JSON.stringify(name)).toBe(false);
    }
    expect(takes(typedName({ min: 2, max: 3 }), 'abcd')).toBe(false);
  });

  it('reaches the message, the search and the birth year', () => {
    const on = {
      enrollmentId: '018f3a52-7a3b-7c1e-9d2f-3b5a6c7d8e9f',
      idempotencyKey: 'k'.repeat(20),
    };
    expect(takes(chatSendInput, { ...on, body: 'a\nb' })).toBe(true);
    expect(takes(chatSendInput, { ...on, body: 'a\u0000b' })).toBe(false);
    expect(takes(discoveryBrowseInput, { query: 'a\u0000' })).toBe(false);
    const { dateOfBirth } = onboardingCompleteInput.shape;
    expect(takes(dateOfBirth, '1900-01-01')).toBe(true);
    for (const date of ['1899-12-31', '0000-01-01', '1990-02-30']) {
      expect(takes(dateOfBirth, date), date).toBe(false);
    }
  });
});
