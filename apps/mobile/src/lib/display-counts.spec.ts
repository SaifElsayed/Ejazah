// T197 (ADR 0030 Consequences; docs/design/screens.md, «Rules decided on 2026-12-09»): how many
// cards or rows a list shows is a code constant, not a setting.
import { describe, expect, it } from '@jest/globals';

import {
  AVAILABLE_TEACHERS_ON_HOME,
  EXPECTED_DUES_CARDS,
  HERO_HALAQAT,
  NEEDS_YOU_ROWS,
  PAGE_SIZE,
  UPCOMING_ON_ENROLLMENT,
  UPCOMING_ON_HOME,
} from './display-counts';

describe('the display counts', () => {
  it('show up to 3 rows of «مطلوب منك» on both homes', () => {
    expect(NEEDS_YOU_ROWS).toBe(3);
  });

  it('show 1 halaqa in the hero card', () => {
    expect(HERO_HALAQAT).toBe(1);
  });

  it('show exactly the next 3 in «مواعيدك القادمة» after the hero', () => {
    expect(UPCOMING_ON_HOME).toBe(3);
  });

  it('show 2 teachers in «معلمون متاحون هذا الأسبوع»', () => {
    expect(AVAILABLE_TEACHERS_ON_HOME).toBe(2);
  });

  it('show at most 4 upcoming halaqat in an enrollment’s details', () => {
    expect(UPCOMING_ON_ENROLLMENT).toBe(4);
  });

  it('show 3 cards of «قادم لك» in the teacher’s «مستحقاتي»', () => {
    expect(EXPECTED_DUES_CARDS).toBe(3);
  });

  it('load a full page 20 at a time', () => {
    expect(PAGE_SIZE).toBe(20);
  });
});
