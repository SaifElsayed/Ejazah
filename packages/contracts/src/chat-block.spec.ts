// R3 T094 of specs/004-sessions — the chat's block in the contracts (SRS DEC-137, FR-SESS-22; FR-518).
// Written before the schemas, red first against a stub.
//
// The participant names the enrollment and nothing else (R-GENDER-4): `chat.block` and `chat.unblock`
// answer whether the caller's own block stands. `chat.list` says, additively, whether a block stands
// on the chat and whether it is the caller's, and whether the switch lets a new block be made. The
// administrator reads the blocks of a user or of an enrollment, a page at a time, and lifts one with
// a mandatory reason.
import { describe, expect, it } from 'vitest';

import {
  chatBlockInput,
  chatBlockLiftInput,
  chatBlockOutput,
  chatBlockRecord,
  chatBlocksOfEnrollmentInput,
  chatBlocksOfUserInput,
  chatBlocksPage,
  chatListOutput,
} from './chat.js';
import { isIdempotentProcedure } from './idempotent-procedures.js';

const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000000e1';
const USER = '0199d0a0-0000-7000-8000-0000000000a1';
const OTHER = '0199d0a0-0000-7000-8000-0000000000a2';
const BLOCK = '0199d0a0-0000-7000-8000-0000000000b1';
const AT = '2026-12-14T10:00:00.000Z';

describe('chat.block and chat.unblock', () => {
  it('take the enrollment alone and answer whether the caller’s block stands', () => {
    expect(chatBlockInput.parse({ enrollmentId: ENROLLMENT })).toEqual({
      enrollmentId: ENROLLMENT,
    });
    expect(chatBlockOutput.parse({ blockedByMe: true })).toEqual({ blockedByMe: true });
    expect(chatBlockOutput.parse({ blockedByMe: false })).toEqual({ blockedByMe: false });
  });

  it.each([
    ['an enrollment that is not an id', { enrollmentId: 'mine' }],
    ['no enrollment', {}],
  ])('refuses %s', (_name, input) => {
    expect(chatBlockInput.safeParse(input).success).toBe(false);
  });

  it('strips anything the input says of a user', () => {
    expect(chatBlockInput.parse({ enrollmentId: ENROLLMENT, userId: USER })).toEqual({
      enrollmentId: ENROLLMENT,
    });
  });

  it('are not keyed: a block or a lift twice leaves one state', () => {
    expect(isIdempotentProcedure('chat.block')).toBe(false);
    expect(isIdempotentProcedure('chat.unblock')).toBe(false);
  });
});

describe('chat.list’s block, additive', () => {
  it('takes a page with no block and no switch, as before', () => {
    expect(chatListOutput.parse({ messages: [] })).toEqual({ messages: [] });
  });

  it('says a standing block and whose it is, and whether a new block can be made', () => {
    expect(
      chatListOutput.parse({ messages: [], block: { byMe: false }, blockEnabled: true }),
    ).toEqual({ messages: [], block: { byMe: false }, blockEnabled: true });
    expect(
      chatListOutput.parse({ messages: [], block: { byMe: true }, blockEnabled: false }),
    ).toEqual({ messages: [], block: { byMe: true }, blockEnabled: false });
  });

  it('carries no account of the other party in the block', () => {
    expect(
      chatListOutput.parse({ messages: [], block: { byMe: false, blockerUserId: OTHER } }),
    ).toEqual({ messages: [], block: { byMe: false } });
  });
});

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
