// 002:T209 (FR-VERIFY-1 as amended, SRS DEC-131; the owner's «Approve all six», 2, 2026-12-14): the
// identity document is one upload, «وثيقة هويتك», with no choice of its type, so the type is
// optional in the application's `identityDocument.type` and in
// `account.identityVerification.submit.documentType`. Additive: an older build that still names a
// type is read as before, and a type off the list is still refused.
import { describe, expect, it } from 'vitest';

import { identityVerificationSubmitInput } from './account.js';
import { applicationReapplyInput, applicationSubmitInput } from './teacher-application.js';

const ids = {
  identity: '0199d0a0-0000-7000-8000-0000000000d1',
  ijazah: '0199d0a0-0000-7000-8000-0000000000d2',
  riwaya: '0199d0a0-0000-7000-8000-0000000000e1',
};

const application = {
  tracks: ['ijazah_track'],
  qualificationSummary: 'إجازة في حفظ القرآن برواية حفص، أدرّس منذ ثماني سنوات',
  credentials: [{ riwayaId: ids.riwaya, documentId: ids.ijazah }],
};

describe('the application’s identity document (002:T209)', () => {
  it('is taken with no type', () => {
    const submit = applicationSubmitInput.safeParse({
      ...application,
      identityDocument: { documentId: ids.identity },
      idempotencyKey: 'apply-0199d0a0-0000-7000',
    });
    expect(submit.success).toBe(true);
    expect(submit.data?.identityDocument).toEqual({ documentId: ids.identity });
    expect(
      applicationReapplyInput.safeParse({
        ...application,
        identityDocument: { documentId: ids.identity },
      }).success,
    ).toBe(true);
  });

  it('keeps a type an older build still names', () => {
    const parsed = applicationReapplyInput.parse({
      ...application,
      identityDocument: { type: 'passport', documentId: ids.identity },
    });
    expect(parsed.identityDocument).toEqual({ type: 'passport', documentId: ids.identity });
  });

  it('refuses a type off the list', () => {
    expect(
      applicationReapplyInput.safeParse({
        ...application,
        identityDocument: { type: 'driving_licence', documentId: ids.identity },
      }).success,
    ).toBe(false);
  });
});

describe('account.identityVerification.submit (002:T209)', () => {
  it('is taken with the document alone', () => {
    const parsed = identityVerificationSubmitInput.safeParse({ documentId: ids.identity });
    expect(parsed.success).toBe(true);
    expect(parsed.data).toEqual({ documentId: ids.identity });
  });

  it('keeps a type an older build still names', () => {
    expect(
      identityVerificationSubmitInput.parse({ documentType: 'passport', documentId: ids.identity }),
    ).toEqual({ documentType: 'passport', documentId: ids.identity });
  });

  it('refuses a type off the list, and no document', () => {
    expect(
      identityVerificationSubmitInput.safeParse({
        documentType: 'driving_licence',
        documentId: ids.identity,
      }).success,
    ).toBe(false);
    expect(identityVerificationSubmitInput.safeParse({}).success).toBe(false);
  });
});
