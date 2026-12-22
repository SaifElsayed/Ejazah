// T258: the letters an avatar draws: one for another person, two for the person's own, the Arabic ones
// apart so that they do not join into one shape.
import { describe, expect, it } from '@jest/globals';

import { initialOf, initialsOf } from './index';

describe('initialOf', () => {
  it.each([
    ['أحمد المصري', 'أ'],
    ['  Sara Adel', 'S'],
    ['', ''],
  ])('of «%s» is «%s»', (name, letter) => {
    expect(initialOf(name)).toBe(letter);
  });
});

describe('initialsOf', () => {
  it.each([
    ['عمرو خالد ناصر', 'ع خ'],
    ['Sara Adel', 'SA'],
    ['يوسف', 'ي'],
    ['', ''],
  ])('of «%s» are «%s»', (name, letters) => {
    expect(initialsOf(name)).toBe(letters);
  });
});
