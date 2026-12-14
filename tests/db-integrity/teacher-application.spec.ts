// T056, T057 — the teacher's application and credentials over the real tables, as `main.ts`
// composes them: the verification module's services over the identity module's application entry
// (`teacher_profiles`), the catalog module's credential rows and subjects, its own documents, and
// the kernel's idempotency keys (R-121, R-API-6, FR-106). The service specs prove the rules over
// stores in memory; this proves the real stores keep them: each write conditional on the state it
// moves from, decided by the database, so two requests racing from one state cannot both move it,
// and a keyed retry answers the first outcome. Rows are committed (the services open their own
// transactions) and every probe's rows are its own, so a probe asserts its rows, not totals.
// T155: the credential review's request for another ijazah over the same tables, which sets the
// application in review waiting on the applicant, and the resubmission that returns both.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createCredentialReviewService,
  type CredentialReviewService,
  grantSubjects,
} from '../../apps/api/src/modules/catalog/index.js';
import { readApplication } from '../../apps/api/src/modules/identity/index.js';
import {
  createVerificationServices,
  type VerificationServices,
} from '../../apps/api/src/modules/verification/index.js';
import { ColumnCipher } from '../../apps/api/src/platform/crypto/encryption.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import { IdempotencyRepository } from '../../apps/api/src/platform/idempotency/idempotency.repository.js';
import { IdempotencyService } from '../../apps/api/src/platform/idempotency/idempotency.service.js';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader.js';
import {
  connectAsApplication,
  type Db,
  insertRow,
  makeAdmin,
  makeSubject,
  makeUser,
} from './harness';

const cipher = new ColumnCipher(Buffer.alloc(32, 7).toString('base64'));
const SETTINGS: Readonly<Record<string, unknown>> = {
  idempotency_key_ttl_hours: 24,
  document_link_ttl_seconds: 300,
  // 002:T209 (rule d): the ijazahs cap, its seed value.
  teacher_ijazahs_max: 10,
};

/** 002:T209 (rule d): two riwayat of the seeded list (`20261214100000_riwayat`) and the launch subject. */
const HAFS = '01a1231c-0000-7000-8000-000000000210';
const QALUN = '01a1231c-0000-7000-8000-000000000201';
const LAUNCH_SUBJECT = '01a1231c-0000-7000-8000-000000000101';
const settings: SettingsReader = {
  read: async (key, schema) => schema.parse(SETTINGS[key]),
};

let db: Db;
let database: Database;
let services: VerificationServices;
let review: CredentialReviewService;

beforeAll(async () => {
  db = await connectAsApplication();
  database = openDatabase(process.env['DATABASE_URL'] ?? '', {
    poolMax: 4,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
  services = createVerificationServices({
    database,
    storage: { temporaryLink: async (key) => `https://storage.invalid/${key}` },
    cipher,
    settings,
    idempotency: new IdempotencyService({ store: new IdempotencyRepository(database), settings }),
  });
  review = createCredentialReviewService({
    settings,
    // 005:T006 (rule d): the correction's re-freeze, which this spec does not assert.
    openRequestsRefreeze: { refreeze: async () => undefined },
  });
});

afterAll(async () => {
  await closeDatabase(database);
  await db.end();
});

const refused = (code: string) => expect.objectContaining({ code });
const key = () => `probe-${randomUUID()}`;

/** A PDF `userId` uploaded, with its size recorded unless said otherwise. */
function upload(userId: string, sizeBytes: number | null = 4096): Promise<string> {
  return insertRow(db, 'verification_documents', {
    user_id: userId,
    document_type: 'credential',
    storage_key_encrypted: Buffer.from('probe'),
    size_bytes: sizeBytes,
  });
}

/**
 * A teacher applying on both tracks with two ijazahs (002:T209, rule d: the tracks and the riwayat
 * replace the subjects) and the application's documents uploaded.
 */
async function applicant() {
  const userId = await makeUser(db);
  const application = {
    tracks: ['ijazah_track', 'recitation'] as ('ijazah_track' | 'recitation')[],
    qualificationSummary: 'إجازة في حفظ القرآن',
    identityDocument: { type: 'national_id' as const, documentId: await upload(userId) },
    credentials: [
      { riwayaId: HAFS, documentId: await upload(userId) },
      { riwayaId: QALUN, documentId: await upload(userId) },
    ],
  };
  return { userId, application };
}

async function profileOf(userId: string) {
  const { rows } = await db.query(
    `SELECT verification_status, application_status, qualification_summary, identity_document_id,
            identity_document_type, application_note, verification_call_completed_on,
            verification_call_outcome
       FROM teacher_profiles WHERE user_id = $1`,
    [userId],
  );
  return rows;
}

async function credentialsOf(userId: string) {
  const { rows } = await db.query(
    `SELECT id, subject_id, riwaya_id, document_id, status, submitted_with_application
       FROM teacher_credentials WHERE teacher_user_id = $1 ORDER BY created_at, id`,
    [userId],
  );
  return rows as {
    id: string;
    subject_id: string;
    riwaya_id: string | null;
    document_id: string;
    status: string;
    submitted_with_application: boolean;
  }[];
}

/** An administrator's decision, written as B13's procedures will write it. */
async function decide(userId: string, status: string, note: string | null): Promise<void> {
  await db.query(
    `UPDATE teacher_profiles
        SET application_status = $2, application_note = $3, application_decided_at = now()
      WHERE user_id = $1`,
    [userId, status, note],
  );
}

describe('the application over the tables (T056)', () => {
  it('writes the profile in_review and one pending credential per ijazah, its riwaya on the launch subject; a keyed retry answers the first outcome', async () => {
    const { userId, application } = await applicant();
    const idempotencyKey = key();
    await services.application.submit(userId, { ...application, idempotencyKey });
    await services.application.submit(userId, { ...application, idempotencyKey });

    expect(await profileOf(userId)).toEqual([
      {
        verification_status: 'pending',
        application_status: 'in_review',
        qualification_summary: application.qualificationSummary,
        identity_document_id: application.identityDocument.documentId,
        identity_document_type: 'national_id',
        application_note: null,
        verification_call_completed_on: null,
        verification_call_outcome: null,
      },
    ]);
    expect(
      (await credentialsOf(userId)).map(
        ({ subject_id, riwaya_id, document_id, status, submitted_with_application }) => ({
          subject_id,
          riwaya_id,
          document_id,
          status,
          submitted_with_application,
        }),
      ),
    ).toEqual(
      application.credentials.map(({ riwayaId, documentId }) => ({
        subject_id: LAUNCH_SUBJECT,
        riwaya_id: riwayaId,
        document_id: documentId,
        status: 'pending',
        submitted_with_application: true,
      })),
    );
    await expect(services.application.get(userId)).resolves.toMatchObject({
      status: 'in_review',
      subjectCount: 2,
    });
    // 002:T209 (Q-A2 (a)): the tracks chosen, stored.
    const { rows: tracks } = await db.query(
      'SELECT chosen_tracks::text AS tracks FROM teacher_profiles WHERE user_id = $1',
      [userId],
    );
    expect(tracks).toEqual([{ tracks: '{ijazah_track,recitation}' }]);
  });

  it('lets one of two applications racing from none through, the other CONFLICT, leaving one set of rows', async () => {
    const { userId, application } = await applicant();
    const outcomes = await Promise.allSettled([
      services.application.submit(userId, { ...application, idempotencyKey: key() }),
      services.application.submit(userId, { ...application, idempotencyKey: key() }),
    ]);
    expect(outcomes.filter(({ status }) => status === 'fulfilled')).toHaveLength(1);
    expect(outcomes.find(({ status }) => status === 'rejected')).toMatchObject({
      reason: refused('CONFLICT'),
    });
    expect(await profileOf(userId)).toHaveLength(1);
    expect(await credentialsOf(userId)).toHaveLength(2);
  });

  it('refuses another person’s document with DOCUMENT_NOT_OWNED, writing nothing', async () => {
    const { userId, application } = await applicant();
    const foreign = await upload(await makeUser(db));
    await expect(
      services.application.submit(userId, {
        ...application,
        identityDocument: { type: 'passport', documentId: foreign },
        idempotencyKey: key(),
      }),
    ).rejects.toEqual(refused('DOCUMENT_NOT_OWNED'));
    expect(await profileOf(userId)).toEqual([]);
    await expect(readApplication(database, userId)).resolves.toBeNull();
  });

  it('returns the application from needs_document to in_review with the PDF asked for replaced', async () => {
    const { userId, application } = await applicant();
    await services.application.submit(userId, { ...application, idempotencyKey: key() });
    const [asked] = await credentialsOf(userId);
    await db.query(
      `UPDATE teacher_credentials SET status = 'needs_document', review_reason = 'غير واضح',
              reviewed_by_admin_id = $2, reviewed_at = now() WHERE id = $1`,
      [asked!.id, await makeAdmin(db)],
    );
    await decide(userId, 'needs_document', 'نحتاج نسخة أوضح');

    const documentId = await upload(userId);
    await services.application.resubmit(userId, {
      credentials: [{ credentialId: asked!.id, documentId }],
    });
    expect((await profileOf(userId))[0]).toMatchObject({ application_status: 'in_review' });
    expect((await credentialsOf(userId))[0]).toMatchObject({
      document_id: documentId,
      status: 'pending',
    });
  });

  it('reapplies from rejected: the earlier credentials kept, the call record and the approved screen cleared, the status pending', async () => {
    const { userId, application } = await applicant();
    await services.application.submit(userId, { ...application, idempotencyKey: key() });
    await db.query(
      `UPDATE teacher_credentials SET status = 'rejected', review_reason = 'لا تطابق',
                    reviewed_by_admin_id = $2, reviewed_at = now() WHERE teacher_user_id = $1`,
      [userId, await makeAdmin(db)],
    );
    // A revoked approval, its once-only screen already shown, then rejected (admin-surface
    // `teachers.revokeApproval` sets `rejected`, B13).
    await db.query(
      `UPDATE teacher_profiles SET verification_status = 'revoked', verification_call_completed_on = current_date,
              verification_call_outcome = 'suitable', approved_shown_at = now()
        WHERE user_id = $1`,
      [userId],
    );
    await decide(userId, 'rejected', 'الوثائق لا تطابق الاسم');

    const again = {
      ...application,
      identityDocument: { type: 'passport' as const, documentId: await upload(userId) },
      credentials: [
        { riwayaId: HAFS, documentId: await upload(userId) },
        { riwayaId: QALUN, documentId: await upload(userId) },
      ],
    };
    await services.application.reapply(userId, again);
    await expect(services.application.reapply(userId, again)).rejects.toEqual(refused('CONFLICT'));

    expect((await profileOf(userId))[0]).toMatchObject({
      verification_status: 'pending',
      application_status: 'in_review',
      application_note: null,
      verification_call_completed_on: null,
      verification_call_outcome: null,
      identity_document_type: 'passport',
    });
    const { rows: shown } = await db.query(
      'SELECT approved_shown_at FROM teacher_profiles WHERE user_id = $1',
      [userId],
    );
    expect(shown).toEqual([{ approved_shown_at: null }]);
    expect((await credentialsOf(userId)).map(({ status }) => status)).toEqual([
      'rejected',
      'rejected',
      'pending',
      'pending',
    ]);
    await expect(services.application.get(userId)).resolves.toMatchObject({ subjectCount: 2 });
  });

  it('refuses a reapplication from a teacher revoked then banned, whose application stays rejected (T142)', async () => {
    const { userId, application } = await applicant();
    await services.application.submit(userId, { ...application, idempotencyKey: key() });
    // `teachers.revokeApproval` leaves `revoked` and `rejected`; `teachers.ban` then writes only
    // `verification_status` (`banTeacherProfile`), so the application is still `rejected`.
    await db.query(
      `UPDATE teacher_profiles SET verification_status = 'banned', application_status = 'rejected',
              application_note = 'سُحب الاعتماد', application_decided_at = now()
        WHERE user_id = $1`,
      [userId],
    );
    const again = {
      ...application,
      identityDocument: { type: 'passport' as const, documentId: await upload(userId) },
      credentials: [
        { riwayaId: HAFS, documentId: await upload(userId) },
        { riwayaId: QALUN, documentId: await upload(userId) },
      ],
    };
    await expect(services.application.reapply(userId, again)).rejects.toEqual(refused('CONFLICT'));
    expect((await profileOf(userId))[0]).toMatchObject({
      verification_status: 'banned',
      application_status: 'rejected',
    });
    expect(await credentialsOf(userId)).toHaveLength(2);
  });

  it('marks the approved screen shown once, while approved', async () => {
    const { userId, application } = await applicant();
    await services.application.submit(userId, { ...application, idempotencyKey: key() });
    await decide(userId, 'approved', null);
    await services.application.markApprovedShown(userId);
    await services.application.markApprovedShown(userId);
    await expect(services.application.get(userId)).resolves.toMatchObject({
      status: 'approved',
      approvedShown: true,
    });
  });
});

describe('the credentials over the tables (T057)', () => {
  it('lists each credential with its subject, size, and the chain on an approved one only', async () => {
    const { userId, application } = await applicant();
    await services.application.submit(userId, { ...application, idempotencyKey: key() });
    const [approved, pending] = await credentialsOf(userId);
    const admin = await makeAdmin(db);
    await db.query(
      `UPDATE teacher_credentials SET status = 'approved', reviewed_by_admin_id = $2, reviewed_at = now(),
              holder_name = 'سارة عادل', riwaya = 'حفص عن عاصم' WHERE id = $1`,
      [approved!.id, admin],
    );
    for (const [position, names] of [
      [2, ['عثمان بن عفان']],
      [1, ['النبي ﷺ']],
    ] as const) {
      await insertRow(db, 'isnad_entries', {
        credential_id: approved!.id,
        position,
        names,
        created_by_admin_id: admin,
      });
    }

    const list = await services.credentials.list(userId);
    expect(
      list.map(({ credentialId, status, chain, holderName, document }) => ({
        credentialId,
        status,
        chain,
        holderName,
        document,
      })),
    ).toEqual([
      {
        credentialId: approved!.id,
        status: 'approved',
        chain: [
          { position: 1, names: ['النبي ﷺ'] },
          { position: 2, names: ['عثمان بن عفان'] },
        ],
        holderName: 'سارة عادل',
        document: { sizeBytes: 4096 },
      },
      {
        credentialId: pending!.id,
        status: 'pending',
        chain: undefined,
        holderName: undefined,
        document: { sizeBytes: 4096 },
      },
    ]);
  });

  // 002:T209 (rule d): an ijazah by its riwaya; a second in the same riwaya is taken.
  it('adds an ijazah by its riwaya, takes a second in the same riwaya, and takes a new PDF only while one is asked for', async () => {
    const userId = await makeUser(db);
    const { credentialId } = await services.credentials.add(userId, {
      riwayaId: HAFS,
      documentId: await upload(userId, null),
    });
    const second = await services.credentials.add(userId, {
      riwayaId: HAFS,
      documentId: await upload(userId),
    });
    await expect(
      services.credentials.replaceDocument(userId, {
        credentialId,
        documentId: await upload(userId),
      }),
    ).rejects.toEqual(refused('CONFLICT'));

    await db.query(
      `UPDATE teacher_credentials SET status = 'needs_document', review_reason = 'ملف آخر',
              reviewed_by_admin_id = $2, reviewed_at = now() WHERE id = $1`,
      [credentialId, await makeAdmin(db)],
    );
    const documentId = await upload(userId);
    await services.credentials.replaceDocument(userId, { credentialId, documentId });
    expect(await credentialsOf(userId)).toEqual([
      expect.objectContaining({
        id: credentialId,
        document_id: documentId,
        status: 'pending',
        riwaya_id: HAFS,
        subject_id: LAUNCH_SUBJECT,
      }),
      expect.objectContaining({ id: second.credentialId, riwaya_id: HAFS }),
    ]);
  });

  it('grants the subjects of an approval, a subject already the teacher’s kept as it is', async () => {
    const userId = await makeUser(db);
    const subjects = [await makeSubject(db), await makeSubject(db)];
    await database.$transaction((tx) => grantSubjects(tx, userId, subjects.slice(0, 1)));
    await database.$transaction((tx) => grantSubjects(tx, userId, subjects));
    const { rows } = await db.query(
      'SELECT subject_id FROM teacher_subjects WHERE teacher_user_id = $1 ORDER BY subject_id',
      [userId],
    );
    expect(rows.map(({ subject_id }) => subject_id)).toEqual([...subjects].sort());
  });
});

describe('a request for another ijazah and the application (T155)', () => {
  /** `credentials.requestDocument` as the administrator kind runs it, on one committed transaction. */
  function requestDocument(adminId: string, credentialId: string, reason: string) {
    return database.$transaction((tx) =>
      review.requestDocument(tx, adminId, { credentialId, reason }),
    );
  }

  async function decidedOf(userId: string) {
    const { rows } = await db.query(
      `SELECT application_status, application_note, application_decided_by_admin_id,
              application_decided_at IS NOT NULL AS decided
         FROM teacher_profiles WHERE user_id = $1`,
      [userId],
    );
    return rows[0];
  }

  it('sets the application in review waiting on the applicant, and a resubmission returns both', async () => {
    const { userId, application } = await applicant();
    await services.application.submit(userId, { ...application, idempotencyKey: key() });
    const adminId = await makeAdmin(db);
    const [asked, other] = await credentialsOf(userId);

    await expect(requestDocument(adminId, asked!.id, 'الصفحة الأخيرة ناقصة')).resolves.toEqual({
      before: { applicationStatus: 'in_review' },
      after: { applicationStatus: 'needs_document' },
    });
    expect(await decidedOf(userId)).toEqual({
      application_status: 'needs_document',
      application_note: 'الصفحة الأخيرة ناقصة',
      application_decided_by_admin_id: adminId,
      decided: true,
    });
    await expect(services.application.get(userId)).resolves.toMatchObject({
      status: 'needs_document',
      note: 'الصفحة الأخيرة ناقصة',
    });

    // A second request leaves the application waiting with the first one's note.
    await expect(requestDocument(adminId, other!.id, 'الختم غير واضح')).resolves.toEqual({});
    expect(await decidedOf(userId)).toMatchObject({
      application_status: 'needs_document',
      application_note: 'الصفحة الأخيرة ناقصة',
    });

    const replaced = [await upload(userId), await upload(userId)];
    await services.application.resubmit(userId, {
      credentials: [
        { credentialId: asked!.id, documentId: replaced[0]! },
        { credentialId: other!.id, documentId: replaced[1]! },
      ],
    });
    expect((await profileOf(userId))[0]).toMatchObject({ application_status: 'in_review' });
    expect(
      (await credentialsOf(userId)).map(({ id, document_id, status }) => ({
        id,
        document_id,
        status,
      })),
    ).toEqual([
      { id: asked!.id, document_id: replaced[0], status: 'pending' },
      { id: other!.id, document_id: replaced[1], status: 'pending' },
    ]);
  });

  it("leaves an approved teacher's application as it is for an added subject", async () => {
    const { userId, application } = await applicant();
    await services.application.submit(userId, { ...application, idempotencyKey: key() });
    await db.query(
      `UPDATE teacher_profiles SET application_status = 'approved', verification_status = 'approved'
        WHERE user_id = $1`,
      [userId],
    );
    const { credentialId } = await services.credentials.add(userId, {
      riwayaId: QALUN,
      documentId: await upload(userId),
    });

    await expect(
      requestDocument(await makeAdmin(db), credentialId, 'الملف غير مقروء'),
    ).resolves.toEqual({});
    expect(await decidedOf(userId)).toEqual({
      application_status: 'approved',
      application_note: null,
      application_decided_by_admin_id: null,
      decided: false,
    });
    expect((await credentialsOf(userId)).find(({ id }) => id === credentialId)).toMatchObject({
      status: 'needs_document',
      submitted_with_application: false,
    });
  });
});
