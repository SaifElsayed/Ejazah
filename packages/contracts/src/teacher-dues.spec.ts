// 003:T142 (FR-419; SRS DEC-134, DEC-89 as amended): the paged «وصلك» read of `teacher.dues`, the
// teacher's paid releases newest first, 20 a load. Written before the schemas, and run red first
// against a stub. The cursor is opaque to the phone (letters, digits, `-` and `_`, at most 128); the
// input names nothing but it, so no teacher, enrollment or student is ever asked for; an item is
// the part, the amount and the date it was paid, and nothing else crosses (no order, no student).
import { describe, expect, it } from 'vitest';

import {
  TEACHER_DUES_PAID_PAGE_SIZE,
  teacherDuesPaidInput,
  teacherDuesPaidItem,
  teacherDuesPaidOutput,
} from './teacher-dues.js';

const CURSOR = 'MjAyNi0xMS0wMlQwOTowMDowMC4wMDBafjAxOTlkMGEwLTAwMDA';

const item = {
  part: 'recitation_end',
  amount_piasters: 700_000,
  paidAt: '2026-11-02T09:00:00.000Z',
} as const;

describe('teacher.dues.paid: «وصلك», 20 a load (003:T142)', () => {
  it('pages by 20, a code constant (DEC-134: the counts are code constants)', () => {
    expect(TEACHER_DUES_PAID_PAGE_SIZE).toBe(20);
  });

  it('takes no cursor or an opaque one, and nothing else', () => {
    expect(teacherDuesPaidInput.parse({})).toEqual({});
    expect(teacherDuesPaidInput.parse({ cursor: CURSOR })).toEqual({ cursor: CURSOR });
    expect(
      teacherDuesPaidInput.safeParse({ teacherUserId: '0199d0a0-0000-7000-8000-000000000011' })
        .success,
    ).toBe(false);
  });

  it('refuses a cursor that is not opaque text, or too long', () => {
    expect(teacherDuesPaidInput.safeParse({ cursor: '' }).success).toBe(false);
    expect(teacherDuesPaidInput.safeParse({ cursor: 'a b' }).success).toBe(false);
    expect(teacherDuesPaidInput.safeParse({ cursor: 'a'.repeat(129) }).success).toBe(false);
    expect(teacherDuesPaidInput.safeParse({ cursor: 'a'.repeat(128) }).success).toBe(true);
  });

  it('answers the part, the amount and the date paid, and nothing more', () => {
    expect(teacherDuesPaidItem.parse(item)).toEqual(item);
    expect(
      teacherDuesPaidItem.safeParse({
        ...item,
        studentUserId: '0199d0a0-0000-7000-8000-000000000021',
      }).success,
    ).toBe(false);
    expect(teacherDuesPaidItem.safeParse({ ...item, amount_piasters: 1.5 }).success).toBe(false);
    expect(teacherDuesPaidItem.safeParse({ ...item, paidAt: 'yesterday' }).success).toBe(false);
  });

  it('answers at most a page of items, and a cursor only while more follow', () => {
    const page = Array.from({ length: TEACHER_DUES_PAID_PAGE_SIZE }, () => item);
    expect(teacherDuesPaidOutput.parse({ items: page, nextCursor: CURSOR })).toEqual({
      items: page,
      nextCursor: CURSOR,
    });
    expect(teacherDuesPaidOutput.parse({ items: [] })).toEqual({ items: [] });
    expect(teacherDuesPaidOutput.safeParse({ items: [...page, item] }).success).toBe(false);
  });
});
