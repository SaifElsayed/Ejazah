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

// One name for a track wherever it stands: a page had «مسار إجازة» on its badge beside «مسار الإجازة».
describe('a track has one name', () => {
  it.each([ar, en])('on a badge, a tab, a package and the enrollment’s card', (catalogue) => {
    const { track } = catalogue.common;
    const { tabs } = catalogue.student.discovery;
    expect([track.ijazah, track.ijazahTrack, track.recitation]).toEqual([
      tabs.ijazahTrack,
      tabs.ijazahTrack,
      tabs.recitation,
    ]);
    for (const { title } of [catalogue.programme.student, catalogue.programme.teacher]) {
      expect(title).toContain(`{${track.recitation}}`);
      expect(title).toContain(`{${track.ijazahTrack}}`);
    }
  });
});
