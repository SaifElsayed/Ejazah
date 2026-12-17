// T063 — the credential review (admin-surface.md "`credentials`"; FR-163, FR-164, ADR 0017 D1/D2/D5).
// Approval writes the transcription and the chain origin first, and refuses a second approved
// credential for the teacher's subject; it makes the subject the teacher's only when the teacher is
// already approved (an application's credentials become subjects at the application's approval,
// T068). Rejection and the request for another document carry the reason the teacher sees; a
// correction is an approved credential's alone and answers the transcription before and after, for
// the audit entry (FR-164). T174: each decision and correction writes one row of the credential's
// history, and the audit entry drawn from the answer holds no name and no chain. The reason's presence is the schema's (`credentials-admin.router.spec.ts`).
// Over a store held in memory that keeps the database's rules; the queries are probed in
// `tests/db-integrity/credential-review.spec.ts`.
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { DomainError } from '../../platform/errors/domain-error.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import {
  ADMIN,
  HAFS_RIWAYA,
  MemoryReviewStore,
  OTHER_SUBJECT,
  OTHER_TEACHER,
  SUBJECT,
  TEACHER,
  TX,
  UNLISTED_RIWAYA,
  WARSH_RIWAYA,
} from './credential-review.fixtures.js';
import { auditTranscriptionsOf, CredentialReviewService } from './credential-review.service.js';

const NOW = new Date('2026-10-22T10:00:00Z');
const PAGE_SIZE = 2;

const settings: SettingsReader = {
  read: async <T>(key: string, schema: z.ZodType<T>) => {
    if (key !== 'admin_list_page_size') throw new Error(`unexpected setting ${key}`);
    return schema.parse(PAGE_SIZE);
  },
};

/**
 * T006 of specs/005-certification: the credentials handed to the port
 * `OpenRequestsRefreeze`, with their call's transaction and the holder name the store held then.
 */
type Refrozen = {
  readonly tx: unknown;
  readonly credentialId: string;
  readonly heldHolderName: string | null;
}[];

function serviceOver(store: MemoryReviewStore, refrozen: Refrozen = []): CredentialReviewService {
  return new CredentialReviewService({
    store,
    settings,
    now: () => NOW,
    openRequestsRefreeze: {
      refreeze: async (tx, credentialId) => {
        refrozen.push({ tx, credentialId, heldHolderName: store.held(credentialId).holderName });
      },
    },
  });
}

const TRANSCRIPTION = {
  holderName: 'عمر بن فاروق الأنصاري',
  riwaya: 'حفص عن عاصم',
  tariq: 'الشاطبية',
  chain: [
    { names: ['رسول الله ﷺ'] },
    { names: ['جبريل', 'أبي بن كعب'] },
    { names: ['زر بن حبيش'] },
  ],
};

async function codeOf(call: Promise<unknown>): Promise<string> {
  const thrown: unknown = await call.then(
    () => undefined,
    (error: unknown) => error,
  );
  if (!(thrown instanceof DomainError)) throw new Error('expected a DomainError');
  return thrown.code;
}

describe('approve', () => {
  it('writes the transcription and the chain origin first, numbered from the origin', async () => {
    const store = new MemoryReviewStore();
    const credentialId = store.plant();
    const answer = await serviceOver(store).approve(TX, ADMIN, { credentialId, ...TRANSCRIPTION });
    const held = store.held(credentialId);
    expect(held).toMatchObject({
      status: 'approved',
      holderName: TRANSCRIPTION.holderName,
      riwaya: TRANSCRIPTION.riwaya,
      tariq: TRANSCRIPTION.tariq,
      reviewedAt: NOW,
      reviewReason: null,
    });
    expect(held.chain).toEqual([
      { position: 1, names: ['رسول الله ﷺ'] },
      { position: 2, names: ['جبريل', 'أبي بن كعب'] },
      { position: 3, names: ['زر بن حبيش'] },
    ]);
    expect(answer).toEqual({
      // The pending credential's transcription before it (T116).
      before: { holderName: null, riwaya: null, tariq: null, chain: [] },
      after: {
        holderName: TRANSCRIPTION.holderName,
        riwaya: TRANSCRIPTION.riwaya,
        tariq: TRANSCRIPTION.tariq,
        chain: held.chain,
      },
    });
    // T174 (admin-surface.md:76 as amended): the audit entry's before and after carry no name and no
    // chain, only the riwaya, the tariq, the chain's length and whether the name changed.
    expect(auditTranscriptionsOf(answer)).toEqual({
      before: { riwaya: null, tariq: null, chainLength: 0, holderNameChanged: false },
      after: {
        riwaya: TRANSCRIPTION.riwaya,
        tariq: TRANSCRIPTION.tariq,
        chainLength: 3,
        holderNameChanged: true,
      },
    });
    // The name and the chain written go into the credential's history, in the same call (T174).
    expect(store.history).toEqual([
      {
        credentialId,
        action: 'approve',
        note: null,
        after: {
          holderName: TRANSCRIPTION.holderName,
          riwaya: TRANSCRIPTION.riwaya,
          tariq: TRANSCRIPTION.tariq,
          chain: held.chain,
        },
        adminId: ADMIN,
        at: NOW,
      },
    ]);
  });

  it('holds the note in the history only, and the audit entry drawn from the answer holds no name or chain (T174)', async () => {
    const store = new MemoryReviewStore();
    const credentialId = store.plant();
    const answer = await serviceOver(store).approve(TX, ADMIN, {
      credentialId,
      ...TRANSCRIPTION,
      note: 'السند مقروء كاملًا',
    });
    expect(store.history.map(({ note }) => note)).toEqual(['السند مقروء كاملًا']);
    const audited = JSON.stringify(auditTranscriptionsOf(answer));
    for (const text of [TRANSCRIPTION.holderName, 'جبريل', 'السند مقروء كاملًا']) {
      expect(audited).not.toContain(text);
    }
  });

  it('answers a missing tariq as null, the chain as written', async () => {
    const store = new MemoryReviewStore();
    const credentialId = store.plant();
    const { tariq: _omitted, ...withoutTariq } = TRANSCRIPTION;
    const answer = await serviceOver(store).approve(TX, ADMIN, { credentialId, ...withoutTariq });
    expect(answer.after.tariq).toBeNull();
    expect(store.held(credentialId).tariq).toBeNull();
  });

  // 002:T209 (Q-A3; ERD rule 23 as corrected, changelog row 113): more than one approved ijazah in
  // the same riwaya, on the launch subject; the cap is the upload's.
  it('approves a second ijazah of the teacher in the same riwaya', async () => {
    const store = new MemoryReviewStore();
    store.plant({ status: 'approved' });
    const second = store.plant();
    await serviceOver(store).approve(TX, ADMIN, { credentialId: second, ...TRANSCRIPTION });
    expect(store.held(second)).toMatchObject({ status: 'approved', riwayaId: HAFS_RIWAYA.id });
  });

  // 002:T209 (ERD `teacher_credentials.riwaya_id`): the administration may set or correct the
  // riwaya from the list at the approval; an old row without one needs it.
  it('approves with a riwaya chosen from the list, keeps the uploaded one when none is given, and refuses one off the list or none at all', async () => {
    const store = new MemoryReviewStore();
    const chosen = store.plant();
    const old = store.plant({ riwayaId: null });
    const service = serviceOver(store);
    await service.approve(TX, ADMIN, {
      credentialId: chosen,
      ...TRANSCRIPTION,
      riwaya: WARSH_RIWAYA.nameAr,
      riwayaId: WARSH_RIWAYA.id,
    });
    expect(store.held(chosen).riwayaId).toBe(WARSH_RIWAYA.id);
    for (const [riwayaId, code] of [
      [UNLISTED_RIWAYA, 'unknown'],
      [undefined, 'required'],
    ] as const) {
      await expect(
        service.approve(TX, ADMIN, {
          credentialId: old,
          ...TRANSCRIPTION,
          ...(riwayaId === undefined ? {} : { riwayaId }),
        }),
      ).rejects.toMatchObject({
        code: 'VALIDATION_FAILED',
        details: [{ path: 'riwayaId', code }],
      });
    }
    expect(store.held(old)).toMatchObject({ status: 'pending', riwayaId: null });
    expect(store.history.map(({ credentialId }) => credentialId)).toEqual([chosen]);
  });

  // 005:T046 (V7): the certificate prints the text, so an approval whose text is not the listed
  // riwaya's name is refused as the correction's is, before any write.
  it.each([
    ['the one chosen at the approval', { riwayaId: WARSH_RIWAYA.id, riwaya: 'قالون عن نافع' }],
    ['the uploaded one when none is chosen', { riwaya: WARSH_RIWAYA.nameAr }],
    ['the uploaded one, with a fuller wording', { riwaya: 'حفص عن عاصم من طريق الشاطبية' }],
  ])('refuses a text other than %s, writing nothing (005:T046)', async (_name, sent) => {
    const store = new MemoryReviewStore();
    const credentialId = store.plant();
    await expect(
      serviceOver(store).approve(TX, ADMIN, { credentialId, ...TRANSCRIPTION, ...sent }),
    ).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      details: [{ path: 'riwaya', code: 'mismatch' }],
    });
    expect(store.held(credentialId)).toMatchObject({
      status: 'pending',
      riwaya: null,
      riwayaId: HAFS_RIWAYA.id,
    });
    expect(store.history).toEqual([]);
  });

  it('allows the same subject for another teacher, and another subject for the same one', async () => {
    const store = new MemoryReviewStore();
    store.plant({ status: 'approved' });
    const otherTeacher = store.plant({ teacherUserId: OTHER_TEACHER });
    const otherSubject = store.plant({ subject: OTHER_SUBJECT });
    const service = serviceOver(store);
    await service.approve(TX, ADMIN, { credentialId: otherTeacher, ...TRANSCRIPTION });
    await service.approve(TX, ADMIN, { credentialId: otherSubject, ...TRANSCRIPTION });
    expect(store.held(otherTeacher).status).toBe('approved');
    expect(store.held(otherSubject).status).toBe('approved');
  });

  it.each(['needs_document', 'approved', 'rejected'] as const)(
    'refuses a credential that is %s',
    async (status) => {
      const store = new MemoryReviewStore();
      const credentialId = store.plant({ status, teacherUserId: OTHER_TEACHER });
      expect(
        await codeOf(serviceOver(store).approve(TX, ADMIN, { credentialId, ...TRANSCRIPTION })),
      ).toBe('CONFLICT');
    },
  );

  it('answers NOT_FOUND for a credential that is not there', async () => {
    const store = new MemoryReviewStore();
    expect(
      await codeOf(
        serviceOver(store).approve(TX, ADMIN, {
          credentialId: '0199d0a0-0000-7000-8000-0000000000ff',
          ...TRANSCRIPTION,
        }),
      ),
    ).toBe('NOT_FOUND');
  });

  it("makes the subject an approved teacher's at once (FR-153)", async () => {
    const store = new MemoryReviewStore();
    store.approveTeacher(TEACHER);
    const credentialId = store.plant({ submittedWithApplication: false });
    await serviceOver(store).approve(TX, ADMIN, { credentialId, ...TRANSCRIPTION });
    expect(store.granted).toEqual([{ teacherUserId: TEACHER, subjectIds: [SUBJECT.id] }]);
  });

  it("grants nothing to an applicant: the application's approval does (T068)", async () => {
    const store = new MemoryReviewStore();
    const credentialId = store.plant();
    await serviceOver(store).approve(TX, ADMIN, { credentialId, ...TRANSCRIPTION });
    expect(store.granted).toEqual([]);
  });

  it("locks the teacher's account, then the application, before the credential moves and the teacher's approval is read (T142)", async () => {
    // The account first (the owner's decision of 2026-11-01), as a ban takes them.
    const store = new MemoryReviewStore();
    store.approveTeacher(TEACHER);
    const credentialId = store.plant({ submittedWithApplication: false });
    await serviceOver(store).approve(TX, ADMIN, { credentialId, ...TRANSCRIPTION });
    // T174: the history row after the approval's conditional write, which holds the credential.
    expect(store.journal).toEqual([
      `lock-account:${TEACHER}`,
      `lock:${TEACHER}`,
      `approve:${credentialId}`,
      `history:${credentialId}`,
      `approved-teacher:${TEACHER}`,
    ]);
  });

  it('writes no history row for an approval refused (T174)', async () => {
    const store = new MemoryReviewStore();
    // 002:T209 (rule d): a second approved one is taken now; an old row with no riwaya is refused.
    const unset = store.plant({ riwayaId: null });
    const moved = store.plant({ status: 'rejected', subject: OTHER_SUBJECT });
    const service = serviceOver(store);
    for (const [credentialId, code] of [
      [unset, 'VALIDATION_FAILED'],
      [moved, 'CONFLICT'],
    ] as const) {
      expect(await codeOf(service.approve(TX, ADMIN, { credentialId, ...TRANSCRIPTION }))).toBe(
        code,
      );
    }
    expect(store.history).toEqual([]);
  });
});

describe('reject and requestDocument', () => {
  it('reject stores the reason the teacher sees, from pending', async () => {
    const store = new MemoryReviewStore();
    const credentialId = store.plant();
    await serviceOver(store).reject(TX, ADMIN, { credentialId, reason: 'الملف غير مقروء' });
    expect(store.held(credentialId)).toMatchObject({
      status: 'rejected',
      reviewReason: 'الملف غير مقروء',
      reviewedAt: NOW,
    });
  });

  it('reject also ends a credential waiting on a document that never came', async () => {
    const store = new MemoryReviewStore();
    const credentialId = store.plant({ status: 'needs_document' });
    await serviceOver(store).reject(TX, ADMIN, { credentialId, reason: 'لم يصل ملف' });
    expect(store.held(credentialId).status).toBe('rejected');
  });

  it('requestDocument sets the credential waiting with the reason, from pending', async () => {
    const store = new MemoryReviewStore();
    const credentialId = store.plant();
    await serviceOver(store).requestDocument(TX, ADMIN, {
      credentialId,
      reason: 'الصفحة الأخيرة ناقصة',
    });
    expect(store.held(credentialId)).toMatchObject({
      status: 'needs_document',
      reviewReason: 'الصفحة الأخيرة ناقصة',
    });
  });

  it.each([
    ['reject', 'reject'],
    ['requestDocument', 'request_document'],
  ] as const)(
    '%s writes one history row with its reason, after the credential moved (T174)',
    async (procedure, action) => {
      const store = new MemoryReviewStore();
      const credentialId = store.plant();
      await serviceOver(store)[procedure](TX, ADMIN, { credentialId, reason: 'الختم غير واضح' });
      expect(store.history).toEqual([
        { credentialId, action, note: 'الختم غير واضح', adminId: ADMIN, at: NOW },
      ]);
      expect(store.journal.slice(-2)).toEqual([
        `decide:${credentialId}`,
        `history:${credentialId}`,
      ]);
    },
  );

  it.each([
    ['reject', 'approved'],
    ['reject', 'rejected'],
    ['requestDocument', 'needs_document'],
    ['requestDocument', 'approved'],
    ['requestDocument', 'rejected'],
  ] as const)(
    '%s refuses a credential that is %s, writing no history row',
    async (action, status) => {
      const store = new MemoryReviewStore();
      const credentialId = store.plant({ status });
      expect(
        await codeOf(serviceOver(store)[action](TX, ADMIN, { credentialId, reason: 'سبب' })),
      ).toBe('CONFLICT');
      expect(store.held(credentialId).status).toBe(status);
      expect(store.history).toEqual([]);
    },
  );

  it.each(['reject', 'requestDocument'] as const)(
    '%s answers NOT_FOUND for a credential that is not there',
    async (action) => {
      const store = new MemoryReviewStore();
      expect(
        await codeOf(
          serviceOver(store)[action](TX, ADMIN, {
            credentialId: '0199d0a0-0000-7000-8000-0000000000ff',
            reason: 'سبب',
          }),
        ),
      ).toBe('NOT_FOUND');
    },
  );
});

describe("requestDocument and the teacher's application (T155)", () => {
  it('moves an application in review to needs_document with the note and the moment, in the same call', async () => {
    const store = new MemoryReviewStore();
    const credentialId = store.plant();
    store.applyingAs(TEACHER, 'in_review');
    const move = await serviceOver(store).requestDocument(TX, ADMIN, {
      credentialId,
      reason: 'الصفحة الأخيرة ناقصة',
    });
    expect(store.held(credentialId).status).toBe('needs_document');
    expect(store.applications.get(TEACHER)).toEqual({
      status: 'needs_document',
      note: 'الصفحة الأخيرة ناقصة',
      decidedAt: NOW,
      decidedBy: ADMIN,
    });
    expect(move).toEqual({
      before: { applicationStatus: 'in_review' },
      after: { applicationStatus: 'needs_document' },
    });
    // T174 (N10): the note written on the application is not a second decision: the credential's
    // history holds the one row, and nothing here writes the application's.
    expect(store.history).toEqual([
      {
        credentialId,
        action: 'request_document',
        note: 'الصفحة الأخيرة ناقصة',
        adminId: ADMIN,
        at: NOW,
      },
    ]);
  });

  it('leaves an application already waiting on the applicant as it is', async () => {
    const store = new MemoryReviewStore();
    const first = store.plant();
    const second = store.plant({ subject: OTHER_SUBJECT });
    store.applyingAs(TEACHER, 'in_review');
    const service = serviceOver(store);
    await service.requestDocument(TX, ADMIN, { credentialId: first, reason: 'الختم غير واضح' });
    const move = await service.requestDocument(TX, ADMIN, {
      credentialId: second,
      reason: 'الصفحة الأولى ناقصة',
    });
    expect(store.held(second).status).toBe('needs_document');
    expect(store.applications.get(TEACHER)).toMatchObject({
      status: 'needs_document',
      note: 'الختم غير واضح',
    });
    expect(move).toEqual({});
  });

  it("leaves an approved teacher's application unchanged for an added subject", async () => {
    const store = new MemoryReviewStore();
    const credentialId = store.plant({ submittedWithApplication: false });
    store.approveTeacher(TEACHER);
    store.applyingAs(TEACHER, 'approved');
    const move = await serviceOver(store).requestDocument(TX, ADMIN, {
      credentialId,
      reason: 'الملف غير مقروء',
    });
    expect(store.held(credentialId).status).toBe('needs_document');
    expect(store.applications.get(TEACHER)).toEqual({
      status: 'approved',
      note: null,
      decidedAt: null,
      decidedBy: null,
    });
    expect(move).toEqual({});
  });

  it('moves no application when the credential was not pending', async () => {
    const store = new MemoryReviewStore();
    const credentialId = store.plant({ status: 'rejected' });
    store.applyingAs(TEACHER, 'in_review');
    expect(
      await codeOf(serviceOver(store).requestDocument(TX, ADMIN, { credentialId, reason: 'سبب' })),
    ).toBe('CONFLICT');
    expect(store.applications.get(TEACHER)?.status).toBe('in_review');
  });

  it("locks the teacher's application before it moves the credential (T161)", async () => {
    const store = new MemoryReviewStore();
    const credentialId = store.plant();
    store.applyingAs(TEACHER, 'in_review');
    await serviceOver(store).requestDocument(TX, ADMIN, { credentialId, reason: 'سبب' });
    // T174: the credential's history row once the credential moved; Q-A2-1: the account first.
    expect(store.journal).toEqual([
      `lock-account:${TEACHER}`,
      `lock:${TEACHER}`,
      `decide:${credentialId}`,
      `history:${credentialId}`,
    ]);
  });
});

describe('correct', () => {
  const HELD = {
    holderName: 'عمر بن فاروق',
    riwaya: 'حفص عن عاصم',
    tariq: 'الشاطبية',
    chain: [
      { position: 1, names: ['رسول الله ﷺ'] },
      { position: 2, names: ['جبريل', 'ابن مسعود'] },
    ],
  };

  it('changes only the fields given; the history holds the transcription before and after, the answer neither (T174)', async () => {
    const store = new MemoryReviewStore();
    const credentialId = store.plant({ status: 'approved' });
    const answer = await serviceOver(store).correct(TX, ADMIN, {
      credentialId,
      chain: [{ names: ['رسول الله ﷺ'] }, { names: ['جبريل'] }],
      reason: 'اسم زائد في الجيل الثاني',
    });
    const corrected = {
      ...HELD,
      chain: [
        { position: 1, names: ['رسول الله ﷺ'] },
        { position: 2, names: ['جبريل'] },
      ],
    };
    expect(store.held(credentialId).chain).toEqual(corrected.chain);
    expect(store.history).toEqual([
      {
        credentialId,
        action: 'correct',
        note: 'اسم زائد في الجيل الثاني',
        before: HELD,
        after: corrected,
        adminId: ADMIN,
        at: NOW,
      },
    ]);
    expect(answer).toEqual({ before: HELD, after: corrected });
    // admin-surface.md:76 as amended: `correct`'s before and after carry no name and no chain.
    expect(auditTranscriptionsOf(answer)).toEqual({
      before: {
        riwaya: 'حفص عن عاصم',
        tariq: 'الشاطبية',
        chainLength: 2,
        holderNameChanged: false,
      },
      after: { riwaya: 'حفص عن عاصم', tariq: 'الشاطبية', chainLength: 2, holderNameChanged: false },
    });
  });

  it('corrects the holder name alone and keeps the chain: the history shows the old and the new name', async () => {
    const store = new MemoryReviewStore();
    const credentialId = store.plant({ status: 'approved' });
    const answer = await serviceOver(store).correct(TX, ADMIN, {
      credentialId,
      holderName: 'عمر بن فاروق الأنصاري',
      reason: 'الاسم كما في الملف',
    });
    expect(store.held(credentialId).holderName).toBe('عمر بن فاروق الأنصاري');
    expect(store.history.map(({ before, after }) => [before, after])).toEqual([
      [HELD, { ...HELD, holderName: 'عمر بن فاروق الأنصاري' }],
    ]);
    const audited = auditTranscriptionsOf(answer);
    expect(audited.after).toEqual({ ...audited.before, holderNameChanged: true });
    expect(JSON.stringify(audited)).not.toContain('عمر');
  });

  // 002:T209 (ERD `teacher_credentials.riwaya_id`): the riwaya corrected from the list, audited in
  // the history as the transcription's riwaya before and after.
  it('corrects the riwaya from the list: the riwaya written and its name in the history after; one off the list refused', async () => {
    const store = new MemoryReviewStore();
    const credentialId = store.plant({ status: 'approved' });
    const service = serviceOver(store);
    await expect(
      service.correct(TX, ADMIN, { credentialId, riwayaId: UNLISTED_RIWAYA, reason: 'رواية أخرى' }),
    ).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      details: [{ path: 'riwayaId', code: 'unknown' }],
    });
    expect(store.history).toEqual([]);
    const answer = await service.correct(TX, ADMIN, {
      credentialId,
      riwayaId: WARSH_RIWAYA.id,
      reason: 'الرواية كما في الملف',
    });
    expect(store.held(credentialId)).toMatchObject({
      riwayaId: WARSH_RIWAYA.id,
      riwaya: WARSH_RIWAYA.nameAr,
    });
    expect(store.history.map(({ before, after }) => [before?.riwaya, after?.riwaya])).toEqual([
      [HELD.riwaya, WARSH_RIWAYA.nameAr],
    ]);
    expect(answer.after.riwaya).toBe(WARSH_RIWAYA.nameAr);
  });

  // PR #174 r1 A3: a typed riwaya and a listed one that disagree would split the record (the link
  // changed, the history and the audit holding the text only), so the correction is refused whole.
  it('refuses a typed riwaya that disagrees with the listed one sent beside it, writing nothing; one that agrees is corrected', async () => {
    const store = new MemoryReviewStore();
    const credentialId = store.plant({ status: 'approved' });
    const service = serviceOver(store);
    await expect(
      service.correct(TX, ADMIN, {
        credentialId,
        riwaya: 'حفص عن عاصم من طريق الشاطبية',
        riwayaId: WARSH_RIWAYA.id,
        reason: 'رواية أخرى',
      }),
    ).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      details: [{ path: 'riwaya', code: 'mismatch' }],
    });
    expect(store.held(credentialId)).toMatchObject({ riwaya: HELD.riwaya });
    expect(store.held(credentialId).riwayaId).not.toBe(WARSH_RIWAYA.id);
    expect(store.history).toEqual([]);
    await service.correct(TX, ADMIN, {
      credentialId,
      riwaya: WARSH_RIWAYA.nameAr,
      riwayaId: WARSH_RIWAYA.id,
      reason: 'الرواية كما في الملف',
    });
    expect(store.held(credentialId)).toMatchObject({
      riwayaId: WARSH_RIWAYA.id,
      riwaya: WARSH_RIWAYA.nameAr,
    });
  });

  // 005:T046: the text alone is compared with the riwaya the row already names.
  it('refuses a corrected text alone that is not the listed riwaya; an old row with none is free', async () => {
    const store = new MemoryReviewStore();
    const listed = store.plant({ status: 'approved' });
    const old = store.plant({ status: 'approved', riwayaId: null });
    const service = serviceOver(store);
    const changes = { riwaya: 'قالون عن نافع', reason: 'الرواية كما في الملف' };
    await expect(
      service.correct(TX, ADMIN, { credentialId: listed, ...changes }),
    ).rejects.toMatchObject({
      code: 'VALIDATION_FAILED',
      details: [{ path: 'riwaya', code: 'mismatch' }],
    });
    expect(store.held(listed).riwaya).toBe(HELD.riwaya);
    expect(store.history).toEqual([]);
    await service.correct(TX, ADMIN, { credentialId: old, ...changes });
    expect(store.held(old)).toMatchObject({ riwaya: 'قالون عن نافع', riwayaId: null });
  });

  it('locks the credential before it reads the transcription before, and writes the history after the correction (T174)', async () => {
    const store = new MemoryReviewStore();
    const credentialId = store.plant({ status: 'approved' });
    await serviceOver(store).correct(TX, ADMIN, {
      credentialId,
      riwayaId: WARSH_RIWAYA.id,
      reason: 'سبب',
    });
    // Q-A2-1: the account first, then the credential (`row-lock.ts`'s order).
    expect(store.journal).toEqual([
      `lock-account:${TEACHER}`,
      `lock-credential:${credentialId}`,
      `correct:${credentialId}`,
      `history:${credentialId}`,
    ]);
  });

  it.each(['pending', 'needs_document', 'rejected'] as const)(
    'refuses a credential that is %s: only an approved chain is corrected',
    async (status) => {
      const store = new MemoryReviewStore();
      const credentialId = store.plant({ status });
      expect(
        await codeOf(
          serviceOver(store).correct(TX, ADMIN, { credentialId, riwaya: 'ورش', reason: 'سبب' }),
        ),
      ).toBe('CONFLICT');
      expect(store.history).toEqual([]);
    },
  );

  // T006 of specs/005-certification (P4 (a); the note under T006): the correction re-freezes the
  // credential's open requests through the port, on the correction's own transaction, after its write.
  it('hands the corrected credential to OpenRequestsRefreeze on its transaction, after the write', async () => {
    const store = new MemoryReviewStore();
    const credentialId = store.plant({ status: 'approved' });
    const refrozen: Refrozen = [];
    await serviceOver(store, refrozen).correct(TX, ADMIN, {
      credentialId,
      holderName: 'عمر بن فاروق الأنصاري',
      reason: 'الاسم كما في الملف',
    });
    expect(refrozen).toEqual([{ tx: TX, credentialId, heldHolderName: 'عمر بن فاروق الأنصاري' }]);
  });

  it('hands nothing to OpenRequestsRefreeze when the correction is refused', async () => {
    const store = new MemoryReviewStore();
    const credentialId = store.plant({ status: 'pending' });
    const refrozen: Refrozen = [];
    await serviceOver(store, refrozen)
      .correct(TX, ADMIN, { credentialId, riwaya: 'ورش', reason: 'سبب' })
      .catch(() => undefined);
    expect(refrozen).toEqual([]);
  });

  it('answers NOT_FOUND for a credential that is not there', async () => {
    const store = new MemoryReviewStore();
    expect(
      await codeOf(
        serviceOver(store).correct(TX, ADMIN, {
          credentialId: '0199d0a0-0000-7000-8000-0000000000ff',
          riwaya: 'ورش',
          reason: 'سبب',
        }),
      ),
    ).toBe('NOT_FOUND');
  });
});

describe('list and get', () => {
  it('lists one tab, oldest submitted first, in pages of admin_list_page_size', async () => {
    const store = new MemoryReviewStore();
    const second = store.plant({ createdAt: new Date('2026-10-19T09:00:00Z') });
    const first = store.plant({
      createdAt: new Date('2026-10-18T09:00:00Z'),
      submittedWithApplication: false,
      teacherUserId: OTHER_TEACHER,
    });
    const third = store.plant({
      createdAt: new Date('2026-10-20T09:00:00Z'),
      teacherUserId: OTHER_TEACHER,
      subject: OTHER_SUBJECT,
    });
    store.plant({ status: 'rejected' });
    const service = serviceOver(store);
    const one = await service.list(TX, { tab: 'pending', page: 1 });
    expect(one.total).toBe(3);
    // The pager's size (B14c, the owner's decision): the panel needs no setting of its own.
    expect(one.pageSize).toBe(2);
    expect(one.rows.map((row) => row.credentialId)).toEqual([first, second]);
    expect(one.rows[0]).toEqual({
      credentialId: first,
      teacher: { userId: OTHER_TEACHER, displayName: 'عمر فاروق' },
      subject: SUBJECT,
      origin: 'added',
      submittedAt: '2026-10-18T09:00:00.000Z',
      status: 'pending',
      listedRiwaya: HAFS_RIWAYA,
    });
    const two = await service.list(TX, { tab: 'pending', page: 2 });
    expect(two.rows.map((row) => row.credentialId)).toEqual([third]);
  });

  it('lists a decided tab by the latest review first', async () => {
    const store = new MemoryReviewStore();
    const older = store.plant({
      status: 'rejected',
      reviewedAt: new Date('2026-10-19T09:00:00Z'),
    });
    const newer = store.plant({
      status: 'rejected',
      reviewedAt: new Date('2026-10-21T09:00:00Z'),
    });
    const { rows } = await serviceOver(store).list(TX, { tab: 'rejected', page: 1 });
    expect(rows.map((row) => row.credentialId)).toEqual([newer, older]);
    // A decided row says when it was decided (the board's «وُثّقت» column; B14c).
    expect(rows[0]?.reviewedAt).toBe('2026-10-21T09:00:00.000Z');
  });

  // 002:T209 (Q-A2-2): the queue's column names each credential's riwaya of the list.
  it('lists each row with its riwaya of the list, and none on an old row not set yet', async () => {
    const store = new MemoryReviewStore();
    const set = store.plant({
      createdAt: new Date('2026-10-18T09:00:00Z'),
      riwayaId: WARSH_RIWAYA.id,
    });
    const unset = store.plant({ createdAt: new Date('2026-10-19T09:00:00Z'), riwayaId: null });
    const { rows } = await serviceOver(store).list(TX, { tab: 'pending', page: 1 });
    expect(rows.map((row) => row.credentialId)).toEqual([set, unset]);
    expect(rows[0]?.listedRiwaya).toEqual(WARSH_RIWAYA);
    expect(rows[1]).not.toHaveProperty('listedRiwaya');
  });

  it("filters by the teacher's name", async () => {
    const store = new MemoryReviewStore();
    store.plant({ displayName: 'عمر فاروق' });
    const found = store.plant({ displayName: 'سالم الحداد', teacherUserId: OTHER_TEACHER });
    const { rows, total } = await serviceOver(store).list(TX, {
      tab: 'pending',
      search: 'الحداد',
      page: 1,
    });
    expect(total).toBe(1);
    expect(rows.map((row) => row.credentialId)).toEqual([found]);
  });

  it('gets an approved credential with its transcription, chain and reviewer', async () => {
    const store = new MemoryReviewStore();
    const credentialId = store.plant();
    const service = serviceOver(store);
    await service.approve(TX, ADMIN, { credentialId, ...TRANSCRIPTION });
    const credential = await service.get(TX, credentialId);
    expect(credential).toMatchObject({
      credentialId,
      status: 'approved',
      origin: 'application',
      documentId: store.held(credentialId).documentId,
      holderName: TRANSCRIPTION.holderName,
      riwaya: TRANSCRIPTION.riwaya,
      tariq: TRANSCRIPTION.tariq,
      reviewedAt: NOW.toISOString(),
      reviewedByName: 'هالة سعيد',
    });
    expect(credential.chain).toHaveLength(3);
    expect(credential).not.toHaveProperty('reviewReason');
    // 002:T209: the riwaya of the list.
    expect(credential.listedRiwaya).toEqual(HAFS_RIWAYA);
  });

  it("gets the credential's history oldest first: each note, a correction's reason, the name and chain before and after (T174)", async () => {
    const store = new MemoryReviewStore();
    const credentialId = store.plant();
    const service = serviceOver(store);
    await service.requestDocument(TX, ADMIN, { credentialId, reason: 'الختم غير واضح' });
    store.held(credentialId).status = 'pending';
    await service.approve(TX, ADMIN, { credentialId, ...TRANSCRIPTION, note: 'مقروء' });
    await service.correct(TX, ADMIN, {
      credentialId,
      holderName: 'عمر الأنصاري',
      reason: 'الاسم كما في الملف',
    });
    const written = {
      holderName: TRANSCRIPTION.holderName,
      riwaya: TRANSCRIPTION.riwaya,
      tariq: TRANSCRIPTION.tariq,
      chain: store.held(credentialId).chain,
    };
    const { history } = await service.get(TX, credentialId);
    expect(history).toEqual([
      {
        action: 'request_document',
        note: 'الختم غير واضح',
        adminName: 'هالة سعيد',
        at: NOW.toISOString(),
      },
      {
        action: 'approve',
        note: 'مقروء',
        after: written,
        adminName: 'هالة سعيد',
        at: NOW.toISOString(),
      },
      {
        action: 'correct',
        reason: 'الاسم كما في الملف',
        before: written,
        after: { ...written, holderName: 'عمر الأنصاري' },
        adminName: 'هالة سعيد',
        at: NOW.toISOString(),
      },
    ]);
  });

  it('gets an approval without a note as a row with no note (T174)', async () => {
    const store = new MemoryReviewStore();
    const credentialId = store.plant();
    const service = serviceOver(store);
    await service.approve(TX, ADMIN, { credentialId, ...TRANSCRIPTION });
    const [row] = (await service.get(TX, credentialId)).history;
    expect(row).not.toHaveProperty('note');
    expect(row).not.toHaveProperty('reason');
    expect(row).not.toHaveProperty('before');
  });

  it('gets a pending credential without a transcription or a chain', async () => {
    const store = new MemoryReviewStore();
    const credentialId = store.plant();
    const credential = await serviceOver(store).get(TX, credentialId);
    for (const field of [
      'holderName',
      'riwaya',
      'tariq',
      'chain',
      'reviewedAt',
      'reviewedByName',
    ]) {
      expect(credential).not.toHaveProperty(field);
    }
  });

  it('answers NOT_FOUND for a credential that is not there', async () => {
    const store = new MemoryReviewStore();
    expect(await codeOf(serviceOver(store).get(TX, '0199d0a0-0000-7000-8000-0000000000ff'))).toBe(
      'NOT_FOUND',
    );
  });
});

// Q-A2-1 (the owner's approval of 2026-11-22, «موافق على التلاتة»): every decision locks the teacher's
// account first, then reads the credential again (rule 1), so a never-approved teacher's deletion
// that committed while it waited leaves it NOT_FOUND (admin-surface.md: a soft-deleted teacher's
// credential), writing nothing.
describe("a decision and its teacher's deletion (Q-A2-1)", () => {
  const decisions = {
    approve: (service: CredentialReviewService, credentialId: string) =>
      service.approve(TX, ADMIN, { credentialId, ...TRANSCRIPTION, note: 'ملاحظة' }),
    reject: (service: CredentialReviewService, credentialId: string) =>
      service.reject(TX, ADMIN, { credentialId, reason: 'الختم غير واضح' }),
    requestDocument: (service: CredentialReviewService, credentialId: string) =>
      service.requestDocument(TX, ADMIN, { credentialId, reason: 'الختم غير واضح' }),
    correct: (service: CredentialReviewService, credentialId: string) =>
      service.correct(TX, ADMIN, { credentialId, holderName: 'اسم آخر', reason: 'الاسم' }),
  } as const;

  it.each(Object.keys(decisions) as (keyof typeof decisions)[])(
    '%s locks the account first and answers NOT_FOUND once the teacher was deleted meanwhile, writing nothing',
    async (decision) => {
      const store = new MemoryReviewStore();
      store.applyingAs(TEACHER, 'in_review');
      const credentialId = store.plant(decision === 'correct' ? { status: 'approved' } : {});
      const held = structuredClone(store.held(credentialId));
      store.deletedWhileWaiting(TEACHER);
      expect(await codeOf(decisions[decision](serviceOver(store), credentialId))).toBe('NOT_FOUND');
      // A correction takes the credential's lock after the account's, before it reads (row-lock.ts).
      expect(store.journal).toEqual([
        `lock-account:${TEACHER}`,
        ...(decision === 'correct' ? [`lock-credential:${credentialId}`] : []),
      ]);
      expect(store.held(credentialId)).toEqual(held);
      expect(store.history).toEqual([]);
      expect(store.applications.get(TEACHER)?.status).toBe('in_review');
    },
  );
});
