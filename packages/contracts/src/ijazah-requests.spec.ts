// T006 of specs/005-certification: the `teacher.ijazahRequests` contracts (FR-603, FR-608, FR-627;
// contracts/app-surface.md, `teacher.ijazahRequests.*` and «Enrollment reads gain»).
//
// - The input names the enrollment and the completion date; `send` adds the kernel's idempotency key.
//   T038 (SRS DEC-141; FR-LOC-4 as amended): `language` is deprecated (R-API-9): any value is
//   accepted and dropped, since certificates are Arabic only.
// - The preview answers the filled certificate: the chain's generations, the teacher's printed name,
//   the riwaya and the tariq, the student's certificate name or null, and the two dates.
// - The request's state as a party reads it: its status, the reason once rejected, the ijazah once
//   approved; never the signature copy's key (R-SEC-3) or the frozen chain.
// - The refusals FR-603 names, one closed list.
import { randomUUID } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import {
  enrollmentIjazahRequest,
  ijazahRequestRefusal,
  ijazahRequestsGetInput,
  ijazahRequestsGetOutput,
  ijazahRequestsPreviewImageOutput,
  ijazahRequestsPreviewInput,
  ijazahRequestsPreviewOutput,
  ijazahRequestsSendInput,
  ijazahRequestsSendOutput,
} from './ijazah-requests.js';

const ENROLLMENT = '0199d0a0-0000-7000-8000-00000000e1a1';
const REQUEST = '0199d0a0-0000-7000-8000-00000000a1a1';
const IJAZAH = '0199d0a0-0000-7000-8000-00000000b1b1';
const KEY = `probe-request-${randomUUID()}`;

describe('teacher.ijazahRequests inputs (T006)', () => {
  // T038 (SRS DEC-141; FR-603, FR-LOC-4 as amended): certificates are Arabic only.
  it('carries no language: the enrollment and the completion date alone', () => {
    expect(
      ijazahRequestsPreviewInput.parse({ enrollmentId: ENROLLMENT, completionDate: '2026-11-10' }),
    ).toEqual({ enrollmentId: ENROLLMENT, completionDate: '2026-11-10' });
  });

  // The owner's answer of 2026-12-15: the field stays for the clients already installed (R-API-9).
  it.each(['ar', 'en', 'fr', null, 7])(
    'accepts a `language` (%s) from an installed client, reading no choice from it',
    (language) => {
      const input = { enrollmentId: ENROLLMENT, completionDate: '2026-11-10' };
      const send = { ...input, idempotencyKey: KEY };
      for (const parsed of [
        ijazahRequestsPreviewInput.safeParse({ ...input, language }),
        ijazahRequestsSendInput.safeParse({ ...send, language }),
      ]) {
        expect(parsed.error).toBeUndefined();
        expect(parsed.data?.language).toBeUndefined();
      }
    },
  );

  it('refuses a date that is not a calendar date and an id that is not one', () => {
    for (const input of [
      { enrollmentId: ENROLLMENT, completionDate: '2026-11-10T00:00:00Z' },
      { enrollmentId: ENROLLMENT, completionDate: '2026-13-01' },
      { enrollmentId: 'not an id', completionDate: '2026-11-10' },
    ]) {
      expect(ijazahRequestsPreviewInput.safeParse(input).success).toBe(false);
    }
  });

  it('keys send and refuses it without a key', () => {
    const input = { enrollmentId: ENROLLMENT, completionDate: '2026-11-10' };
    expect(ijazahRequestsSendInput.safeParse(input).success).toBe(false);
    expect(ijazahRequestsSendInput.parse({ ...input, idempotencyKey: KEY })).toEqual({
      ...input,
      idempotencyKey: KEY,
    });
  });

  it('takes the enrollment alone for get', () => {
    expect(ijazahRequestsGetInput.parse({ enrollmentId: ENROLLMENT, status: 'x' })).toEqual({
      enrollmentId: ENROLLMENT,
    });
  });
});

describe('teacher.ijazahRequests outputs (T006)', () => {
  it('answers the preview’s pages, or null, and nothing else the server holds (005:T036)', () => {
    const pages = ['cGFnZQ=='];
    expect(ijazahRequestsPreviewImageOutput.parse({ pages, token: 't' })).toEqual({ pages });
    expect(ijazahRequestsPreviewImageOutput.parse({ pages: null })).toEqual({ pages: null });
    expect(ijazahRequestsPreviewImageOutput.safeParse({ pages: [] }).success).toBe(false);
  });

  it('answers the filled certificate, the student name null while none is held', () => {
    const preview = {
      chain: [['الأول'], ['الثاني', 'الثالث'], ['المعلم']],
      teacherName: 'المعلم',
      riwaya: 'حفص',
      tariq: null,
      studentName: null,
      dates: { completionDate: '2026-11-10', issueDate: '2026-11-17' },
      // 005:T036: the certificate's own sentences.
      words: { chainLine: 'السند متصل', beforeName: 'قرأ علي / ', afterName: ' القرآن' },
    };
    expect(ijazahRequestsPreviewOutput.parse(preview)).toEqual(preview);
    expect(ijazahRequestsPreviewOutput.safeParse({ ...preview, chain: [[]] }).success).toBe(false);
  });

  // Review 3, L3-1: additive (R-API-9): an app that does not know it reads the name's null.
  it('says a name withheld from the teacher, beside its null', () => {
    const preview = {
      chain: [['المعلم']],
      teacherName: 'المعلم',
      riwaya: 'حفص',
      tariq: null,
      dates: { completionDate: '2026-11-10', issueDate: '2026-11-17' },
      words: { chainLine: 'السند متصل', beforeName: 'قرأ علي / ', afterName: ' القرآن' },
    };
    const withheld = { ...preview, studentName: null, studentNameWithheld: true };
    expect(ijazahRequestsPreviewOutput.parse(withheld)).toEqual(withheld);
    const known = ijazahRequestsPreviewOutput.omit({ studentNameWithheld: true });
    expect(known.parse(withheld)).toEqual({ ...preview, studentName: null });
  });

  it('answers the request and its status after a send', () => {
    expect(
      ijazahRequestsSendOutput.parse({ requestId: REQUEST, status: 'awaiting_student_name' }),
    ).toEqual({ requestId: REQUEST, status: 'awaiting_student_name' });
    expect(ijazahRequestsSendOutput.safeParse({ requestId: REQUEST, status: 'sent' }).success).toBe(
      false,
    );
  });

  it('strips the copy key and the frozen chain from what a party reads', () => {
    const read = {
      requestId: REQUEST,
      status: 'approved',
      ijazahId: IJAZAH,
      signatureStorageKey: `ijazah-requests/${REQUEST}/signature.png`,
      chainSnapshot: [['الأول']],
    };
    expect(ijazahRequestsGetOutput.parse({ request: read })).toEqual({
      request: { requestId: REQUEST, status: 'approved', ijazahId: IJAZAH },
    });
    expect(ijazahRequestsGetOutput.parse({ request: null })).toEqual({ request: null });
    expect(enrollmentIjazahRequest.parse({ status: 'rejected', reason: 'سبب', extra: 1 })).toEqual({
      status: 'rejected',
      reason: 'سبب',
    });
  });

  // 005:T010 (B46, Q-E2 (a); FR-609, R-HONEST-6): an approved request whose ijazah was revoked
  // carries the flag only, so no party reads it as a valid certificate; never the revocation's reason.
  it('keeps `revoked: true` on a revoked ijazah, refuses any other value, and carries no reason of it', () => {
    const read = { status: 'approved', ijazahId: IJAZAH, revoked: true };
    expect(enrollmentIjazahRequest.parse(read)).toEqual(read);
    expect(ijazahRequestsGetOutput.parse({ request: { requestId: REQUEST, ...read } })).toEqual({
      request: { requestId: REQUEST, ...read },
    });
    expect(enrollmentIjazahRequest.safeParse({ ...read, revoked: false }).success).toBe(false);
    expect(
      enrollmentIjazahRequest.parse({ ...read, revokedReason: 'خطأ في السند' }),
    ).not.toHaveProperty('revokedReason');
  });

  it('lists the eight refusals of FR-603 and nothing else (005:T035: `not_completed`)', () => {
    expect(ijazahRequestRefusal.options).toEqual([
      'not_active',
      'not_ijazah_track',
      'not_completed',
      'no_credential',
      'no_signature',
      'student_barred',
      'request_open',
      'already_issued',
    ]);
  });
});
