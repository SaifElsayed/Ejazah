// T065 — the admin home's two queue cards over the real tables, as the admin module reads them
// through the identity and catalog modules' entries (`readApplicationQueue`, `readCredentialQueue`;
// R-API-6, FR-176), a deleted account left out as the lists leave it (T121), and a banned
// account's credential too (T122). A count is over the
// whole table, which other probes fill while this one runs, so each probe reads inside one
// REPEATABLE READ transaction: it counts, writes its own rows through the owning modules' entries
// on that transaction, counts again and rolls everything back. The
// snapshot is the transaction's, so the difference is exactly its own rows. The parents the entries
// need (a person, a document) are committed first, as every probe here writes them.
//
// Not probed: `waitingOnApplicant`, the applications needing a document. No entry moves an
// application to `needs_document` before the admin's request for one (T068), and a row committed
// for it would be counted by both reads; its filter is the one beside `in_review`.
//
// 004:T102: the eight other cards (`admin/home-waiting.ts`) by the same method: each probe writes the
// rows its queue's page lists as open and, beside them, the rows it must not count.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { addCredential, readCredentialQueue } from '../../apps/api/src/modules/catalog/index.js';
import { readProgrammeItemQueue } from '../../apps/api/src/modules/booking/index.js';
import { readIjazahRequestQueue } from '../../apps/api/src/modules/certification/index.js';
import {
  readCaseQueue,
  readGenderFlagQueue,
  readSessionDisputeQueue,
  readUserReportQueue,
} from '../../apps/api/src/modules/moderation/index.js';
import { readPayableReleaseQueue } from '../../apps/api/src/modules/payments/index.js';
import { readReviewQueue } from '../../apps/api/src/modules/sessions/index.js';
import { readApplicationQueue, setApplication } from '../../apps/api/src/modules/identity/index.js';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository.js';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader.js';
import {
  connectAsApplication,
  type Db,
  insertRow,
  makeAdmin,
  makeEnrollment,
  makeSession,
  makeSubject,
  makeUser,
} from './harness';

let db: Db;
let database: Database;

beforeAll(async () => {
  db = await connectAsApplication();
  database = openDatabase(process.env['DATABASE_URL'] ?? '', {
    poolMax: 2,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
});

afterAll(async () => {
  await db.end();
  await closeDatabase(database);
});

const ROLLED_BACK = Symbol('rolled back');

/** Runs `probe` on one REPEATABLE READ snapshot and rolls back whatever it wrote. */
async function onOneSnapshot<T>(probe: (tx: Transaction) => Promise<T>): Promise<T> {
  let answer: { readonly value: T } | undefined;
  try {
    await database.$transaction(
      async (tx) => {
        answer = { value: await probe(tx) };
        throw ROLLED_BACK;
      },
      { isolationLevel: 'RepeatableRead' },
    );
  } catch (thrown) {
    if (thrown !== ROLLED_BACK) throw thrown;
  }
  if (answer === undefined) throw new Error('the probe answered nothing');
  return answer.value;
}

/** A committed person with a committed document of `type`, for an entry to point at. */
async function personWithDocument(type: 'national_id' | 'credential') {
  const userId = await makeUser(db);
  const documentId = await insertRow(db, 'verification_documents', {
    user_id: userId,
    document_type: type,
    storage_key_encrypted: Buffer.from('probe'),
  });
  return { userId, documentId };
}

describe('the applications card', () => {
  it('counts the applications in review and answers the oldest submission among them', async () => {
    const first = await personWithDocument('national_id');
    const second = await personWithDocument('national_id');
    // Older than any application another probe opens, so it is the oldest on the snapshot.
    const oldest = new Date('1971-01-01T00:00:00Z');
    const [before, after] = await onOneSnapshot(async (tx) => {
      const counted = await readApplicationQueue(tx);
      for (const [person, submittedAt] of [
        [first, oldest],
        [second, new Date('2026-10-20T09:00:00Z')],
      ] as const) {
        const opened = await setApplication(tx, person.userId, {
          kind: 'open',
          from: null,
          qualificationSummary: 'Probe summary',
          identityDocumentId: person.documentId,
          identityDocumentType: 'national_id',
          submittedAt,
          // 002:T209 (rule d): the tracks the application now writes.
          chosenTracks: ['recitation', 'ijazah_track'],
        });
        expect(opened).toBe(true);
      }
      return [counted, await readApplicationQueue(tx)] as const;
    });
    expect(after.open - before.open).toBe(2);
    expect(after.oldestSubmittedAt).toEqual(oldest);
    expect(after.waitingOnApplicant).toBe(before.waitingOnApplicant);
  });

  it("leaves out a deleted account's application, as the applications list does (T121)", async () => {
    const person = await personWithDocument('national_id');
    const [before, after] = await onOneSnapshot(async (tx) => {
      const counted = await readApplicationQueue(tx);
      await setApplication(tx, person.userId, {
        kind: 'open',
        from: null,
        qualificationSummary: 'Probe summary',
        identityDocumentId: person.documentId,
        identityDocumentType: 'national_id',
        submittedAt: new Date('1970-06-01T00:00:00Z'),
        // 002:T209 (rule d): the tracks the application now writes.
        chosenTracks: ['recitation', 'ijazah_track'],
      });
      await tx.user.update({ where: { id: person.userId }, data: { deletedAt: new Date() } });
      return [counted, await readApplicationQueue(tx)] as const;
    });
    expect(after).toEqual(before);
  });
});

describe('the credentials card', () => {
  it('counts the pending credentials, and those of them for a subject added after approval', async () => {
    const teacher = await personWithDocument('credential');
    const another = await insertRow(db, 'verification_documents', {
      user_id: teacher.userId,
      document_type: 'credential',
      storage_key_encrypted: Buffer.from('probe'),
    });
    const subjects = [await makeSubject(db), await makeSubject(db)];
    const [before, after] = await onOneSnapshot(async (tx) => {
      const counted = await readCredentialQueue(tx);
      const createdAt = new Date('2026-10-20T09:00:00Z');
      await addCredential(tx, {
        teacherUserId: teacher.userId,
        subjectId: subjects[0] ?? randomUUID(),
        documentId: teacher.documentId,
        submittedWithApplication: true,
        createdAt,
      });
      await addCredential(tx, {
        teacherUserId: teacher.userId,
        subjectId: subjects[1] ?? randomUUID(),
        documentId: another,
        submittedWithApplication: false,
        createdAt,
      });
      return [counted, await readCredentialQueue(tx)] as const;
    });
    expect(after.open - before.open).toBe(2);
    expect(after.addedSubjects - before.addedSubjects).toBe(1);
    // The oldest pending credential's moment, for the card's age (B14d): none later than these two.
    expect(after.oldestSubmittedAt).toBeInstanceOf(Date);
    expect(after.oldestSubmittedAt?.getTime()).toBeLessThanOrEqual(
      Date.parse('2026-10-20T09:00:00Z'),
    );
  });

  it("leaves out a deleted account's credential, as the credentials list does (T121)", async () => {
    const teacher = await personWithDocument('credential');
    const subject = await makeSubject(db);
    const [before, after] = await onOneSnapshot(async (tx) => {
      const counted = await readCredentialQueue(tx);
      await addCredential(tx, {
        teacherUserId: teacher.userId,
        subjectId: subject,
        documentId: teacher.documentId,
        submittedWithApplication: false,
        createdAt: new Date('1970-06-01T00:00:00Z'),
      });
      await tx.user.update({ where: { id: teacher.userId }, data: { deletedAt: new Date() } });
      return [counted, await readCredentialQueue(tx)] as const;
    });
    expect(after).toEqual(before);
  });

  it("leaves out a banned account's credential, as the credentials list does (T122)", async () => {
    const teacher = await personWithDocument('credential');
    const subject = await makeSubject(db);
    const [before, after] = await onOneSnapshot(async (tx) => {
      const counted = await readCredentialQueue(tx);
      await addCredential(tx, {
        teacherUserId: teacher.userId,
        subjectId: subject,
        documentId: teacher.documentId,
        submittedWithApplication: false,
        createdAt: new Date('1970-06-01T00:00:00Z'),
      });
      await tx.user.update({
        where: { id: teacher.userId },
        data: { accountStatus: 'banned' },
      });
      return [counted, await readCredentialQueue(tx)] as const;
    });
    expect(after).toEqual(before);
  });
});

/** 004:T113: the payouts' count reads the dispute window, for a half no longer reached. */
const disputeWindow: SettingsReader = {
  read: async (key, schema) => {
    if (key !== 'dispute_window_hours') throw new Error(`unexpected setting ${key}`);
    return schema.parse(72);
  },
};

describe('004:T102: the eight other queues', () => {
  /** The reads `admin/home-waiting.ts` hands the home, through their modules' entries (R-API-3). */
  const homeWaiting = {
    cases: readCaseQueue,
    disputes: readSessionDisputeQueue,
    reviews: readReviewQueue,
    reports: readUserReportQueue,
    genderFlags: readGenderFlagQueue,
    ijazahRequests: readIjazahRequestQueue,
    programmes: readProgrammeItemQueue,
    payouts: (tx: Transaction) => readPayableReleaseQueue(tx, disputeWindow),
  };

  // Older than any row another probe writes, so it is the oldest on the snapshot; the rows that must
  // not be counted are older still, so one taken in would move the oldest too.
  const OLDEST = new Date('1971-01-01T00:00:00Z');
  const LATER = new Date('1971-02-01T00:00:00Z');
  const LEFT_OUT = new Date('1970-01-01T00:00:00Z');
  const DECIDED_AT = new Date('2026-12-01T08:00:00Z');

  /** The queue counted, then `write`'s rows, then the queue again, on one rolled-back snapshot. */
  async function around<Queue extends keyof typeof homeWaiting>(
    queue: Queue,
    write: (tx: Transaction) => Promise<void>,
  ) {
    return onOneSnapshot(async (tx) => {
      const before = await homeWaiting[queue](tx);
      await write(tx);
      return { before, after: await homeWaiting[queue](tx) };
    });
  }

  it('cases: the open cases and complaints, not a closed one, nor a session dispute', async () => {
    const admin = await makeAdmin(db);
    const { enrollmentId, sessionId, studentId } = await makeSession(db);
    const closed = { resolvedAt: DECIDED_AT, resolutionNotes: 'Probe', resolvedByAdminId: admin };
    const { before, after } = await around('cases', async (tx) => {
      const complaint = { kind: 'absence_complaint', raisedByUserId: studentId } as const;
      const compensation = { kind: 'compensation_case' } as const;
      await tx.dispute.createMany({
        data: [
          { ...compensation, status: 'open' as const, createdAt: LATER },
          { ...complaint, status: 'open' as const, createdAt: OLDEST },
          { ...compensation, ...closed, status: 'dismissed' as const, createdAt: LEFT_OUT },
          {
            kind: 'session_dispute' as const,
            sessionId,
            raisedByUserId: studentId,
            status: 'open' as const,
            createdAt: LEFT_OUT,
          },
        ].map((row) => ({ enrollmentId, reason: 'teacher_dropout', ...row })),
      });
    });
    expect(after).toEqual({ open: before.open + 2, oldestAt: OLDEST });
  });

  it('disputes: the open session disputes, not a closed one, nor a complaint', async () => {
    const admin = await makeAdmin(db);
    const open = await makeSession(db);
    const closed = await makeSession(db);
    const { before, after } = await around('disputes', async (tx) => {
      const of = ({ enrollmentId, sessionId, studentId }: typeof open) => ({
        kind: 'session_dispute' as const,
        enrollmentId,
        sessionId,
        raisedByUserId: studentId,
        reason: 'Probe',
      });
      await tx.dispute.createMany({
        data: [
          { ...of(open), status: 'open', createdAt: OLDEST },
          {
            ...of(closed),
            status: 'dismissed',
            createdAt: LEFT_OUT,
            resolvedAt: DECIDED_AT,
            resolutionNotes: 'Probe',
            resolvedByAdminId: admin,
          },
          {
            ...of(open),
            sessionId: null,
            kind: 'absence_complaint',
            status: 'open',
            createdAt: LEFT_OUT,
          },
        ],
      });
    });
    expect(after).toEqual({ open: before.open + 1, oldestAt: OLDEST });
  });

  it('reviews: the sessions under the threshold or in an outage, not a settled nor a deleted one', async () => {
    const ids = [
      await makeSession(db),
      await makeSession(db),
      await makeSession(db),
      await makeSession(db),
    ];
    const { before, after } = await around('reviews', async (tx) => {
      const rows = [
        { status: 'under_threshold', scheduledEndAt: OLDEST },
        { status: 'provider_outage', scheduledEndAt: LATER },
        { status: 'done', scheduledEndAt: LEFT_OUT },
        { status: 'under_threshold', scheduledEndAt: LEFT_OUT, deletedAt: DECIDED_AT },
      ] as const;
      for (const [index, row] of rows.entries()) {
        await tx.session.update({
          where: { id: ids[index]?.sessionId ?? '' },
          data: { ...row, scheduledStartAt: new Date('1969-12-31T00:00:00Z') },
        });
      }
    });
    expect(after).toEqual({ open: before.open + 2, oldestAt: OLDEST });
  });

  it('reports: the open ones, not a dismissed one', async () => {
    const admin = await makeAdmin(db);
    const [reporterUserId, reportedUserId] = [await makeUser(db), await makeUser(db)];
    const { before, after } = await around('reports', async (tx) => {
      const report = {
        reporterUserId,
        reportedUserId,
        context: 'profile',
        reason: 'Probe',
      } as const;
      await tx.userReport.createMany({
        data: [
          { ...report, status: 'open', createdAt: OLDEST },
          {
            ...report,
            status: 'dismissed',
            createdAt: LEFT_OUT,
            resolvedAt: DECIDED_AT,
            resolvedByAdminId: admin,
            resolutionNotes: 'Probe',
          },
        ],
      });
    });
    expect(after).toEqual({ open: before.open + 1, oldestAt: OLDEST });
  });

  it('genderFlags: the open ones, not a dismissed one', async () => {
    const admin = await makeAdmin(db);
    const flaggedUserId = await makeUser(db);
    const { before, after } = await around('genderFlags', async (tx) => {
      await tx.genderFlag.createMany({
        data: [
          { flaggedUserId, reason: 'Probe', status: 'open', createdAt: OLDEST },
          {
            flaggedUserId,
            reason: 'Probe',
            status: 'dismissed',
            createdAt: LEFT_OUT,
            resolvedAt: DECIDED_AT,
            resolvedByAdminId: admin,
            resolutionNotes: 'Probe',
          },
        ],
      });
    });
    expect(after).toEqual({ open: before.open + 1, oldestAt: OLDEST });
  });

  it('ijazahRequests: those waiting for a decision, not one waiting for its student’s name, nor a rejected one', async () => {
    const admin = await makeAdmin(db);
    const subjectId = await makeSubject(db);
    const enrollments = [
      await makeEnrollment(db),
      await makeEnrollment(db),
      await makeEnrollment(db),
    ];
    const { before, after } = await around('ijazahRequests', async (tx) => {
      const states = [
        { status: 'pending', createdAt: OLDEST },
        { status: 'awaiting_student_name', createdAt: LEFT_OUT },
        {
          status: 'rejected',
          createdAt: LEFT_OUT,
          reason: 'Probe',
          decidedAt: DECIDED_AT,
          decidedByAdminId: admin,
        },
      ] as const;
      await tx.ijazahRequest.createMany({
        data: enrollments.map(({ enrollmentId, teacherId, studentId }, index) => ({
          enrollmentId,
          teacherUserId: teacherId,
          studentUserId: studentId,
          subjectId,
          completionDate: new Date('2026-11-01T00:00:00Z'),
          chainSnapshot: [['Probe'], ['Probe']],
          teacherNamePrinted: 'Probe',
          riwayaPrinted: 'Probe',
          ...(states[index] ?? states[0]),
        })),
      });
    });
    expect(after).toEqual({ open: before.open + 1, oldestAt: OLDEST });
  });

  it('programmes: the open items of the four kinds and the oldest’s, not a decided one, a paused programme, nor a deleted enrollment’s', async () => {
    const admin = await makeAdmin(db);
    const kept = await makeEnrollment(db);
    const deleted = await makeEnrollment(db);
    const { before, after } = await around('programmes', async (tx) => {
      const item = { enrollmentId: kept.enrollmentId, teacherUserId: kept.teacherId } as const;
      await tx.programmeRequest.createMany({
        data: [
          { ...item, kind: 'stop', reason: 'Probe', status: 'open', createdAt: LATER },
          { ...item, kind: 'no_offer', status: 'open', createdAt: LATER },
          { ...item, kind: 'pay_blocked', status: 'open', createdAt: OLDEST },
          { ...item, kind: 'charge_unknown', status: 'open', createdAt: LATER },
          {
            ...item,
            kind: 'stop',
            reason: 'Probe',
            status: 'declined',
            createdAt: LEFT_OUT,
            decidedAt: DECIDED_AT,
            decidedByAdminId: admin,
          },
          {
            enrollmentId: deleted.enrollmentId,
            teacherUserId: deleted.teacherId,
            kind: 'no_offer',
            status: 'open',
            createdAt: LEFT_OUT,
          },
        ],
      });
      await tx.enrollment.update({
        where: { id: kept.enrollmentId },
        data: { snapshotTrack: 'ijazah_track' },
      });
      await tx.programme.create({
        data: {
          enrollmentId: kept.enrollmentId,
          state: 'paused',
          track: 'ijazah_track',
          teacherSharePercent: 70,
          assessmentTeacherPercent: 70,
          halfReleasePercent: 25,
          assessmentNotes: 'Probe',
          offeredAt: LEFT_OUT,
          monthCount: 10,
          pausedAt: LEFT_OUT,
          createdAt: LEFT_OUT,
        },
      });
      await tx.enrollment.update({
        where: { id: deleted.enrollmentId },
        data: { deletedAt: DECIDED_AT },
      });
    });
    expect(after).toEqual({
      open: before.open + 4,
      oldestAt: OLDEST,
      oldestKind: 'pay_blocked',
    });
  });

  it('payouts: the releases written, not a marked one, nor a cancelled one', async () => {
    const admin = await makeAdmin(db);
    const { enrollmentId, teacherId } = await makeEnrollment(db);
    const { before, after } = await around('payouts', async (tx) => {
      const release = { enrollmentId, teacherUserId: teacherId, amountPiasters: 38_500n } as const;
      await tx.teacherShareRelease.createMany({
        data: [
          { ...release, milestone: 'recitation_end', dueAt: OLDEST },
          {
            ...release,
            milestone: 'teacher_dropout',
            dueAt: LEFT_OUT,
            markedAt: DECIDED_AT,
            markedByAdminId: admin,
          },
          {
            ...release,
            milestone: 'dropout_excused',
            dueAt: LEFT_OUT,
            cancelledAt: DECIDED_AT,
            cancelledByAdminId: admin,
            cancelReason: 'Probe',
          },
        ],
      });
    });
    expect(after).toEqual({ open: before.open + 1, oldestAt: OLDEST });
  });

  // L10-7 (the third deep review): one the page refuses to mark is no work here, and an open case has
  // its own count.
  it('payouts: not one withdrawn by the teacher’s dropout, nor one waiting for an open case', async () => {
    const admin = await makeAdmin(db);
    const withdrawn = await makeEnrollment(db);
    const waiting = await makeEnrollment(db);
    const payable = await makeEnrollment(db);
    const { before, after } = await around('payouts', async (tx) => {
      for (const { enrollmentId } of [withdrawn, waiting, payable]) {
        await tx.$executeRaw`
          INSERT INTO payments (enrollment_id, gateway, gateway_order_id, gross_piasters, currency,
                                teacher_share_rate_percent, teacher_share_piasters, status,
                                expires_at, updated_at)
          VALUES (${enrollmentId}::uuid, 'fake', ${`probe-order-${enrollmentId}`}, 100000, 'EGP',
                  70, 70000, 'paid'::payment_status, now(), now())`;
      }
      await tx.enrollment.update({
        where: { id: withdrawn.enrollmentId },
        data: {
          snapshotTrack: 'ijazah_track',
          status: 'cancelled',
          cancellationReason: 'teacher_suspended',
        },
      });
      const compensation = { kind: 'compensation_case', reason: 'teacher_ended' } as const;
      await tx.dispute.createMany({
        data: [
          {
            ...compensation,
            enrollmentId: withdrawn.enrollmentId,
            status: 'dismissed',
            resolvedAt: DECIDED_AT,
            resolutionNotes: 'Probe',
            resolvedByAdminId: admin,
          },
          { ...compensation, enrollmentId: waiting.enrollmentId, status: 'open' },
        ],
      });
      const release = ({ enrollmentId, teacherId }: typeof payable) => ({
        enrollmentId,
        teacherUserId: teacherId,
        amountPiasters: 38_500n,
      });
      await tx.teacherShareRelease.createMany({
        data: [
          { ...release(withdrawn), milestone: 'ijazah_half', dueAt: LEFT_OUT },
          { ...release(waiting), milestone: 'recitation_end', dueAt: LEFT_OUT },
          { ...release(payable), milestone: 'recitation_end', dueAt: OLDEST },
        ],
      });
    });
    expect(after).toEqual({ open: before.open + 1, oldestAt: OLDEST });
  });
});
