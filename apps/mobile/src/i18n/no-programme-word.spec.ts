// 002:T256 (SRS DEC-170; the owner, 2026-12-22, «لا مفيش كلمة برنامج ولا حتى عند الاجازة، اسمها مسار»): the
// student and the teacher read a track's name, or «الاشتراك»; the word «برنامج» is the project's own.
import { describe, expect, it } from '@jest/globals';

import ar from './ar.json';
import en from './en.json';

/** Every text of a catalogue that `word` matches, by its key. */
function saying(word: RegExp, node: object, at = ''): string[] {
  return Object.entries(node).flatMap(([key, value]: [string, unknown]) =>
    typeof value === 'string'
      ? word.test(value)
        ? [`${at}${key}`]
        : []
      : saying(word, value as object, `${at}${key}.`),
  );
}

describe('the app’s texts never say «برنامج»', () => {
  it('in Arabic', () => expect(saying(/برنامج|برامج/, ar)).toEqual([]));
  it('in English', () => expect(saying(/programme/i, en)).toEqual([]));
});
