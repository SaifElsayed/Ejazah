// R3 T094 of specs/004-sessions — the chat's block in the contracts (SRS DEC-137, FR-SESS-22; FR-518).
// Written before the schemas, red first against a stub.
//
// The participant names the enrollment and nothing else (R-GENDER-4): `chat.block` and `chat.unblock`
// answer whether the caller's own block stands. `chat.list` says, additively, whether a block stands
// on the chat and whether it is the caller's, and whether the switch lets a new block be made. The
// administrator's schemas are `admin/chat-blocks.spec.ts`'s.
import { describe, expect, it } from 'vitest';

import { chatBlockInput, chatBlockOutput, chatListOutput } from './chat.js';
import { isIdempotentProcedure } from './idempotent-procedures.js';

const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000000e1';
const USER = '0199d0a0-0000-7000-8000-0000000000a1';
const OTHER = '0199d0a0-0000-7000-8000-0000000000a2';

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
