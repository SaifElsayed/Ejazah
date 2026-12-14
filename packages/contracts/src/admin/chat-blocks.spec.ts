// R3 T094 of specs/004-sessions — the administrator's chat blocks in the contracts (SRS DEC-137,
// FR-ADMIN-4 as amended; FR-518), moved beside their schemas on the owner's Q-E3 (2026-12-14). Read
// through `@ijazah/contracts/admin`'s entry, so a schema left out of it is red here.
import { describe, expect, it } from 'vitest';

import {
  chatBlockLiftInput,
  chatBlockRecord,
  chatBlocksOfEnrollmentInput,
  chatBlocksOfUserInput,
  chatBlocksPage,
} from './index.js';

const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000000e1';
const USER = '0199d0a0-0000-7000-8000-0000000000a1';
const OTHER = '0199d0a0-0000-7000-8000-0000000000a2';
const BLOCK = '0199d0a0-0000-7000-8000-0000000000b1';
const AT = '2026-12-14T10:00:00.000Z';

describe('the administrator’s blocks', () => {
  const lifted = {
    blockId: BLOCK,
    enrollmentId: ENROLLMENT,
    blockerUserId: USER,
    blockedUserId: OTHER,
    blockedAt: AT,
    liftedAt: AT,
    liftedBy: 'admin',
  } as const;

  it('reads a block standing, lifted by its blocker, or by an administrator', () => {
    const { liftedAt: _at, liftedBy: _by, ...standing } = lifted;
    expect(chatBlockRecord.parse(standing)).toEqual(standing);
    expect(chatBlockRecord.parse(lifted)).toEqual(lifted);
    expect(chatBlockRecord.parse({ ...lifted, liftedBy: 'blocker' }).liftedBy).toBe('blocker');
    expect(chatBlockRecord.safeParse({ ...lifted, liftedBy: 'teacher' }).success).toBe(false);
  });

  it('pages a user’s or an enrollment’s blocks, with a cursor while more follow', () => {
    expect(chatBlocksOfUserInput.parse({ targetUserId: USER })).toEqual({ targetUserId: USER });
    expect(chatBlocksOfUserInput.parse({ targetUserId: USER, cursor: BLOCK })).toEqual({
      targetUserId: USER,
      cursor: BLOCK,
    });
    expect(chatBlocksOfEnrollmentInput.parse({ enrollmentId: ENROLLMENT })).toEqual({
      enrollmentId: ENROLLMENT,
    });
    expect(chatBlocksPage.parse({ blocks: [lifted], nextCursor: BLOCK })).toEqual({
      blocks: [lifted],
      nextCursor: BLOCK,
    });
  });

  it('refuses an input naming anything else (the administrator’s strict inputs)', () => {
    expect(
      chatBlocksOfUserInput.safeParse({ targetUserId: USER, enrollmentId: ENROLLMENT }).success,
    ).toBe(false);
    expect(chatBlocksOfEnrollmentInput.safeParse({ enrollmentId: 'x' }).success).toBe(false);
  });

  it('lifts one block with a reason, never blank', () => {
    expect(chatBlockLiftInput.parse({ blockId: BLOCK, reason: '  أساء الاستخدام  ' })).toEqual({
      blockId: BLOCK,
      reason: 'أساء الاستخدام',
    });
    expect(chatBlockLiftInput.safeParse({ blockId: BLOCK, reason: '   ' }).success).toBe(false);
    expect(chatBlockLiftInput.safeParse({ blockId: BLOCK }).success).toBe(false);
    expect(chatBlockLiftInput.safeParse({ blockId: BLOCK, reason: 'x'.repeat(1001) }).success).toBe(
      false,
    );
  });
});
