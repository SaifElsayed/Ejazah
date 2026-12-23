// 006:T049 of specs/006-programme/tasks.md (R4; SRS DEC-140; FR-795, FR-796 as amended, FR-801; the
// owner's «أ» of 2026-12-15 on the hide; kernel.md's offer row and the notes' row) over the real
// tables, as the application role, through the services `main.ts` binds:
//
//   - THE WRITERS. The pair's first offer on a track writes its notes; a later one puts its text in
//     their place and records both, or records nothing when it sends the same; the teacher edits them
//     whatever the programme's state. The other track's are never touched.
//   - THE RACES. Two first offers of one pair on one track (two programmes) write one row and two
//     edits, no unique violation; many edits at once, and an edit against an offer, leave one true
//     chain (each edit's old text the one before it, the last one the text that stands). Serialised by
//     both accounts' `users` rows, then the notes row.
//   - THE HIDE. While it holds, the student reads the text nowhere (the details, the offer sent with
//     it, an ended enrollment); the teacher is told; the undo shows it again everywhere; the same text
//     sent again keeps it; another text clears it, the offer sent with the hidden one still withheld.
//     An edit holding the notes row makes the hide wait, which then refuses `notes_changed`; a hide
//     holding it makes the edit wait, whose text then stands shown.
//
// Committed worlds (each service runs its own keyed transaction), removed by an OWNER connection.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { randomUUID } from 'node:crypto';

import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  createProgrammeAdminReads,
  createProgrammeDecisions,
  createProgrammeServices,
} from '../../apps/api/src/modules/booking/index';
import { programmeOfferAmountsOf } from '../../apps/api/src/modules/payments/index';
import { clockTimestamp } from '../../apps/api/src/platform/db/db-clock';
import {
  closeDatabase,
  type Database,
  openDatabase,
  type Transaction,
} from '../../apps/api/src/platform/db/prisma.repository';
import { specDatabaseUrl } from '../../apps/api/src/platform/db/spec-database.fixtures';
import { transactionsOver } from '../../apps/api/src/platform/db/transaction.repository';
import { IdempotencyRepository } from '../../apps/api/src/platform/idempotency/idempotency.repository';
import { IdempotencyService } from '../../apps/api/src/platform/idempotency/idempotency.service';
import type { SettingsReader } from '../../apps/api/src/platform/settings/settings-reader';
import { piasters } from '../../packages/money/src/index.js';
import { addHours } from '../../packages/time/src/index.js';
import { CAIRO, confirmationWorld, THURSDAY_0900 } from './confirmation-world';
import { bindStandInEgpView } from './pricing.fixtures.js';

// 006:T058 (rule d): the dollar prices and fees below, read in EGP at 50 to the dollar.
bindStandInEgpView();

const SETTINGS: Record<string, number> = {
  programme_offer_hours: 24,
  programme_offer_limit_hours: 0,
  programme_offer_quiet_days: 7,
  programme_pay_rest_hours: 48,
  assessment_not_held_answer_hours: 48,
  idempotency_key_ttl_hours: 24,
  // 006:T048 (rule d): the offer's stretch, seeded on.
  offer_stretch_enabled: 1,
  first_session_lead_hours: 12,
  slot_release_buffer_weeks: 0,
  enrollment_restore_window_days: 14,
  ban_restore_window_days: 14,
  programme_renew_early_days: 3,
  programme_stop_request_days: 7,
  programme_pay_reminder_hours: 12,
  renewal_pay_days: 5,
  renewal_late_open_days: 7,
};
const settings: SettingsReader = { read: async (key, schema) => schema.parse(SETTINGS[key]) };
/** How long a path is left waiting before it is read as waiting. */
const WAIT_MS = 500;
const REASON = 'ألفاظ مسيئة';

type Track = 'recitation' | 'ijazah_track';

let database: Database;
let idempotency: IdempotencyService<Transaction>;
const users: string[] = [];
const subjects: string[] = [];
const admins: string[] = [];
const lines: string[] = [];
const log = {
  info: (fields: Readonly<Record<string, unknown>>) => void lines.push(JSON.stringify(fields)),
};

const noPayments = {
  payee: { unverifiedInLiveMode: async () => false },
  monthOrders: async () => Promise.reject(new Error('no month to pay here')),
  cardOf: async () => null,
  assessmentPaidOf: async () => piasters(0),
};

/** Booking's `programme` services, the database's clock unless a race stands at it. */
const services = (clock: (tx: Transaction) => Promise<Date> = clockTimestamp) =>
  createProgrammeServices({
    idempotency,
    settings,
    amounts: programmeOfferAmountsOf,
    log,
    clock,
    reads: { transactions: transactionsOver(database), payments: noPayments },
  });

beforeAll(() => {
  database = openDatabase(specDatabaseUrl('DATABASE_URL'), {
    poolMax: 8,
    statementTimeoutMs: 30_000,
    idleInTransactionTimeoutMs: 60_000,
  });
  idempotency = new IdempotencyService<Transaction>({
    store: new IdempotencyRepository(database),
    settings,
  });
});

afterAll(async () => {
  await closeDatabase(database);
  if (users.length === 0) return;
  const owner = new pg.Client({
    connectionString: specDatabaseUrl('DATABASE_URL_OWNER'),
    connectionTimeoutMillis: 5_000,
  });
  await owner.connect();
  try {
    await owner.query('BEGIN');
    const own = [users];
    const enrollments = 'SELECT id FROM "enrollments" WHERE teacher_user_id = ANY($1)';
    await owner.query(
      'DELETE FROM "assessment_note_edits" WHERE assessment_note_id IN (SELECT id FROM "assessment_notes" WHERE teacher_user_id = ANY($1))',
      own,
    );
    await owner.query('DELETE FROM "assessment_notes" WHERE teacher_user_id = ANY($1)', own);
    for (const table of ['enrollment_events', 'programmes']) {
      await owner.query(`DELETE FROM "${table}" WHERE enrollment_id IN (${enrollments})`, own);
    }
    await owner.query('DELETE FROM "enrollments" WHERE teacher_user_id = ANY($1)', own);
    await owner.query('DELETE FROM "idempotency_keys" WHERE actor_id = ANY($1)', [
      [...users, ...admins],
    ]);
    await owner.query('DELETE FROM "availability_slots" WHERE teacher_user_id = ANY($1)', own);
    await owner.query('DELETE FROM "packages" WHERE teacher_user_id = ANY($1)', own);
    await owner.query('DELETE FROM "teacher_profiles" WHERE user_id = ANY($1)', own);
    await owner.query('DELETE FROM "subjects" WHERE id = ANY($1)', [subjects]);
    await owner.query('DELETE FROM "users" WHERE id = ANY($1)', own);
    await owner.query('DELETE FROM "admin_users" WHERE id = ANY($1)', [admins]);
    await owner.query('COMMIT');
  } finally {
    await owner.end();
  }
});

const noSignal = { afterCommit: () => undefined };
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const key = () => `notes-${randomUUID()}`;

async function person(): Promise<string> {
  const id = await confirmationWorld(() => database).person('male');
  users.push(id);
  return id;
}

async function admin(): Promise<string> {
  const { id } = await database.adminUser.create({
    data: {
      email: `probe-admin-${randomUUID()}@example.invalid`,
      passwordHash: 'probe-hash',
      mfaSecretEncrypted: Buffer.from('probe'),
      displayName: 'Probe administrator',
      isActive: true,
    },
    select: { id: true },
  });
  admins.push(id);
  return id;
}

interface Pair {
  readonly teacherId: string;
  readonly studentId: string;
}

async function pairOf(): Promise<Pair> {
  const teacherId = await person();
  await database.teacherProfile.create({
    data: {
      chosenTracks: ['recitation', 'ijazah_track'],
      userId: teacherId,
      bio: 'Probe',
      qualificationSummary: 'Probe',
      verificationStatus: 'approved',
      applicationStatus: 'approved',
      payoutVerifiedAt: new Date('2026-10-01T00:00:00Z'),
    },
  });
  return { teacherId, studentId: await person() };
}

let nextDay = 0;
/** A programme of the pair on `track` with no assessment, booked an hour ago, its offer awaited. */
async function awaiting({ teacherId, studentId }: Pair, track: Track = 'recitation') {
  const { id: subjectId } = await database.subject.create({
    data: { nameAr: 'مادة', nameEn: 'Subject', isActive: true },
    select: { id: true },
  });
  subjects.push(subjectId);
  const { id: packageId } = await database.package.create({
    data: {
      teacherUserId: teacherId,
      subjectId,
      track,
      isProgramme: true,
      price30UsdCents: 400n,
      price45UsdCents: 500n,
      price60UsdCents: 600n,
      isActive: true,
    },
    select: { id: true },
  });
  nextDay = (nextDay + 1) % 7;
  const { id: slotId } = await database.availabilitySlot.create({
    data: {
      teacherUserId: teacherId,
      dayOfWeek: nextDay,
      startTimeLocal: THURSDAY_0900,
      durationMinutes: 60,
      timezone: CAIRO,
      isActive: true,
    },
    select: { id: true },
  });
  const bookedAt = new Date(addHours(new Date(), -1));
  const { id: enrollmentId } = await database.enrollment.create({
    data: {
      studentUserId: studentId,
      teacherUserId: teacherId,
      packageId,
      slotId,
      snapshotPricePiasters: 100_000n,
      snapshotSessionCount: 4,
      snapshotDurationMinutes: 45,
      snapshotSubjectId: subjectId,
      snapshotSlotTimezone: CAIRO,
      snapshotTrack: track,
      status: 'confirmed',
      confirmedAt: bookedAt,
      purchasedAt: bookedAt,
      quotedFirstSessionLocalDate: new Date('2026-12-20T00:00:00Z'),
    },
    select: { id: true },
  });
  await database.programme.create({
    data: {
      enrollmentId,
      state: 'awaiting_offer',
      assessmentKind: 'none',
      track,
      teacherSharePercent: 70,
      assessmentTeacherPercent: 70,
      halfReleasePercent: track === 'ijazah_track' ? 25 : null,
    },
  });
  return enrollmentId;
}

const offer = ({ teacherId }: Pair, enrollmentId: string, text: string, over = services()) =>
  over.offer(
    teacherId,
    {
      enrollmentId,
      assessmentNotes: text,
      durationMinutes: 45,
      sessionCount: 4,
      idempotencyKey: key(),
    },
    noSignal,
  );

const edit = ({ teacherId }: Pair, enrollmentId: string, text: string, over = services()) =>
  over.updateNotes(teacherId, { enrollmentId, text, idempotencyKey: key() }, noSignal);

const read = (userId: string, enrollmentId: string) => services().get(userId, { enrollmentId });

/** The pair's rows on the track, each with its edits, oldest first. */
const rowsOf = ({ teacherId, studentId }: Pair, track: Track = 'recitation') =>
  database.assessmentNote.findMany({
    where: { teacherUserId: teacherId, studentUserId: studentId, track },
    select: {
      id: true,
      notes: true,
      editedAt: true,
      hiddenAt: true,
      hiddenByAdminId: true,
      hideReason: true,
      edits: {
        orderBy: [{ editedAt: 'asc' }, { id: 'asc' }],
        select: { oldNotes: true, newNotes: true, editedAt: true, oldHiddenAt: true },
      },
    },
  });

/** The one row, its edits read as one chain: each old text the one before it, the last the text. */
async function chainOf(pair: Pair, track: Track = 'recitation') {
  const rows = await rowsOf(pair, track);
  expect(rows).toHaveLength(1);
  const [row] = rows;
  let stands: string | null = null;
  for (const { oldNotes, newNotes } of row!.edits) {
    expect(oldNotes).toBe(stands);
    stands = newNotes;
  }
  expect(row!.notes).toBe(stands);
  return row!;
}

async function causeOf(call: Promise<unknown>): Promise<string> {
  try {
    return `answered ${JSON.stringify(await call)}`;
  } catch (error: unknown) {
    const details = (error as { details?: readonly { code: string }[] }).details;
    return details?.[0]?.code ?? String(error);
  }
}

/** A clock that stands, its path holding every lock it took, until let go. */
function standing() {
  let reached = (): void => undefined;
  let go = (): void => undefined;
  const at = new Promise<void>((resolve) => {
    reached = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    go = resolve;
  });
  const clock = async (tx: Transaction) => {
    reached();
    await gate;
    return clockTimestamp(tx);
  };
  return { at, go: () => go(), clock };
}

describe('the writers of the pair’s notes (006:T049, FR-796, FR-801)', () => {
  it('writes the first with the first offer, and replaces a different text, recording both', async () => {
    const pair = await pairOf();
    const first = await awaiting(pair);
    await offer(pair, first, 'يحفظ جزء عم');
    const before = await chainOf(pair);
    expect(before.edits).toHaveLength(1);
    const offered = await database.programme.findUniqueOrThrow({
      where: { enrollmentId: first },
      select: { offeredAt: true, assessmentNotes: true },
    });
    expect(before.editedAt).toEqual(offered.offeredAt);

    const second = await awaiting(pair);
    await offer(pair, second, 'أتم جزء تبارك');
    const after = await chainOf(pair);
    expect(after.id).toBe(before.id);
    expect(after.edits.map(({ oldNotes, newNotes }) => [oldNotes, newNotes])).toEqual([
      [null, 'يحفظ جزء عم'],
      ['يحفظ جزء عم', 'أتم جزء تبارك'],
    ]);
    // Each offer's own copy stays as sent.
    expect((await read(pair.studentId, first)).offer?.assessmentNotes).toBe('يحفظ جزء عم');
    expect((await read(pair.studentId, first)).notes?.text).toBe('أتم جزء تبارك');
  });

  it('records nothing when an offer sends the text as it stands', async () => {
    const pair = await pairOf();
    await offer(pair, await awaiting(pair), 'يحفظ جزء عم');
    const before = await chainOf(pair);
    await offer(pair, await awaiting(pair), 'يحفظ جزء عم');
    expect(await chainOf(pair)).toEqual(before);
  });

  it('keeps each track’s own, and prefills a new offer on its track alone', async () => {
    const pair = await pairOf();
    await offer(pair, await awaiting(pair, 'recitation'), 'ملاحظات الحفظ');
    const ijazah = await awaiting(pair, 'ijazah_track');
    expect((await read(pair.teacherId, ijazah)).offerTerms?.lastNotes).toBeNull();
    expect((await read(pair.teacherId, ijazah)).notes).toBeNull();
    await offer(pair, ijazah, 'ملاحظات الإجازة');
    expect((await chainOf(pair, 'recitation')).notes).toBe('ملاحظات الحفظ');
    expect((await chainOf(pair, 'ijazah_track')).notes).toBe('ملاحظات الإجازة');
    const again = await awaiting(pair, 'recitation');
    expect((await read(pair.teacherId, again)).offerTerms?.lastNotes).toBe('ملاحظات الحفظ');
  });

  it('takes the teacher’s edit on an ended enrollment, read by both; a replay of its key writes nothing more', async () => {
    const pair = await pairOf();
    const enrollmentId = await awaiting(pair);
    await offer(pair, enrollmentId, 'يحفظ جزء عم');
    await database.programme.update({
      where: { enrollmentId },
      data: { state: 'closed', closedAt: new Date() },
    });
    await database.enrollment.update({
      where: { id: enrollmentId },
      data: { status: 'cancelled', cancellationReason: 'programme_stopped' },
    });
    const input = { enrollmentId, text: 'أتم جزء تبارك', idempotencyKey: key() };
    const answer = await services().updateNotes(pair.teacherId, input, noSignal);
    await expect(services().updateNotes(pair.teacherId, input, noSignal)).resolves.toEqual(answer);
    const row = await chainOf(pair);
    expect(row.edits).toHaveLength(2);
    expect((await read(pair.teacherId, enrollmentId)).notes).toEqual(answer);
    expect((await read(pair.studentId, enrollmentId)).notes).toEqual({ ...answer, canEdit: false });
  });
});

describe('the races of the pair’s notes (006:T049; kernel.md, the notes’ row)', () => {
  it('two first offers of one pair on one track: one row, two edits in one chain', async () => {
    const pair = await pairOf();
    const [one, two] = [await awaiting(pair), await awaiting(pair)];
    // The first stands at its clock, under its locks and before it writes; the second must wait.
    const held = standing();
    const first = offer(pair, one, 'نص الأول', services(held.clock));
    await held.at;
    let settled = false;
    const second = offer(pair, two, 'نص الثاني').finally(() => {
      settled = true;
    });
    await sleep(WAIT_MS);
    expect(settled).toBe(false);
    held.go();
    await Promise.all([first, second]);
    expect((await chainOf(pair)).edits.map(({ newNotes }) => newNotes)).toEqual([
      'نص الأول',
      'نص الثاني',
    ]);
  });

  it('five edits at once: one chain of every one of them', async () => {
    const pair = await pairOf();
    const enrollmentId = await awaiting(pair);
    await offer(pair, enrollmentId, 'النص صفر');
    await Promise.all([1, 2, 3, 4, 5].map((n) => edit(pair, enrollmentId, `النص ${n}`)));
    const row = await chainOf(pair);
    expect(row.edits).toHaveLength(6);
    expect(new Set(row.edits.map(({ newNotes }) => newNotes)).size).toBe(6);
  });

  it('an edit against an offer: one chain, both recorded, the offer’s copy its own', async () => {
    const pair = await pairOf();
    const first = await awaiting(pair);
    await offer(pair, first, 'النص الأول');
    const second = await awaiting(pair);
    await Promise.all([edit(pair, first, 'نص التعديل'), offer(pair, second, 'نص العرض')]);
    const row = await chainOf(pair);
    expect(row.edits.map(({ newNotes }) => newNotes).sort()).toEqual(
      ['النص الأول', 'نص التعديل', 'نص العرض'].sort(),
    );
    expect((await read(pair.teacherId, second)).offer?.assessmentNotes).toBe('نص العرض');
  });
});

describe('the administration’s hide of the pair’s notes (the owner’s «أ» of 2026-12-15)', () => {
  const decisions = (clock: (tx: Transaction) => Promise<Date> = clockTimestamp) =>
    createProgrammeDecisions({
      idempotency,
      settings,
      deleteProgrammeCard: async () => undefined,
      log,
      clock,
    });
  const move = async (
    which: 'hideNotes' | 'showNotes',
    adminId: string,
    enrollmentId: string,
    textRead: string,
    over = decisions(),
  ) =>
    (
      await database.$transaction((tx) =>
        over[which](tx as Transaction, adminId, {
          enrollmentId,
          textRead,
          reason: REASON,
          idempotencyKey: key(),
        }),
      )
    ).answer;

  /** A pair whose offer was sent with the text that stands, and an administrator. */
  async function offered(text = 'نص مخالف') {
    const pair = await pairOf();
    const enrollmentId = await awaiting(pair);
    await offer(pair, enrollmentId, text);
    return { pair, enrollmentId, text, adminId: await admin() };
  }

  it('withholds the text from the student everywhere, tells the teacher, and the undo shows it everywhere', async () => {
    const { pair, enrollmentId, text, adminId } = await offered();
    await expect(move('hideNotes', adminId, enrollmentId, text)).resolves.toEqual({
      hidden: true,
    });
    const [row] = await rowsOf(pair);
    expect(row).toMatchObject({ hiddenByAdminId: adminId, hideReason: REASON, notes: text });
    expect(row?.hiddenAt).not.toBeNull();

    const studentRead = await read(pair.studentId, enrollmentId);
    expect(studentRead.notes).toBeNull();
    expect(studentRead.offer).toMatchObject({ assessmentNotes: '—', notesWithheld: true });
    expect(JSON.stringify(studentRead)).not.toContain('نص مخالف');
    const teacherRead = await read(pair.teacherId, enrollmentId);
    expect(teacherRead.notes).toMatchObject({ text: 'نص مخالف', hidden: true });
    for (const answer of [studentRead, teacherRead]) {
      expect(JSON.stringify(answer)).not.toContain(REASON);
    }
    // A new offer's form on the track is not prefilled with it.
    const again = await awaiting(pair);
    expect((await read(pair.teacherId, again)).offerTerms?.lastNotes).toBeNull();

    await expect(move('showNotes', adminId, enrollmentId, text)).resolves.toEqual({
      hidden: false,
    });
    const shown = await read(pair.studentId, enrollmentId);
    expect(shown.notes).toMatchObject({ text: 'نص مخالف', hidden: false });
    expect(shown.offer?.assessmentNotes).toBe('نص مخالف');
    expect(shown.offer).not.toHaveProperty('notesWithheld');
    expect((await rowsOf(pair))[0]).toMatchObject({
      hiddenAt: null,
      hiddenByAdminId: null,
      hideReason: null,
    });
  });

  it('keeps the hide for the same text sent again, and clears it for another, the old offer still withheld', async () => {
    const { pair, enrollmentId, text, adminId } = await offered();
    await move('hideNotes', adminId, enrollmentId, text);
    const second = await awaiting(pair);
    await offer(pair, second, 'نص مخالف');
    await expect(edit(pair, enrollmentId, 'نص مخالف')).resolves.toMatchObject({ hidden: true });
    expect((await chainOf(pair)).hiddenAt).not.toBeNull();
    expect((await read(pair.studentId, second)).offer?.notesWithheld).toBe(true);

    await expect(edit(pair, enrollmentId, 'نص مهذب')).resolves.toMatchObject({ hidden: false });
    const row = await chainOf(pair);
    expect(row).toMatchObject({ hiddenAt: null, hiddenByAdminId: null, hideReason: null });
    expect(row.edits.at(-1)?.oldHiddenAt).not.toBeNull();
    for (const each of [enrollmentId, second]) {
      const answer = await read(pair.studentId, each);
      expect(answer.notes?.text).toBe('نص مهذب');
      expect(answer.offer?.notesWithheld).toBe(true);
      expect(JSON.stringify(answer)).not.toContain('نص مخالف');
    }
  });

  it('answers the administrator the hide and which text was hidden', async () => {
    const { pair, enrollmentId, text, adminId } = await offered();
    await move('hideNotes', adminId, enrollmentId, text);
    await edit(pair, enrollmentId, 'نص مهذب');
    await move('hideNotes', adminId, enrollmentId, 'نص مهذب');
    const reads = createProgrammeAdminReads({
      settings,
      payments: {
        payee: noPayments.payee,
        monthOrders: async () => ({}) as never,
        ordersOf: async () => [],
        assessmentReleased: async () => false,
      },
    });
    const { notes } = await database.$transaction((tx) =>
      reads.get(tx as Transaction, enrollmentId),
    );
    expect(notes).toMatchObject({
      text: 'نص مهذب',
      hidden: { reason: REASON },
      edits: [
        { oldText: 'نص مخالف', oldHidden: true, newText: 'نص مهذب' },
        { oldText: null, oldHidden: false, newText: 'نص مخالف' },
      ],
    });
  });

  it('an edit holding the notes row makes the hide wait, which then refuses notes_changed', async () => {
    const { pair, enrollmentId, text, adminId } = await offered();
    const held = standing();
    const editing = edit(pair, enrollmentId, 'نص مهذب', services(held.clock));
    await held.at;
    let settled = false;
    const hiding = causeOf(move('hideNotes', adminId, enrollmentId, text)).finally(() => {
      settled = true;
    });
    await sleep(WAIT_MS);
    expect(settled).toBe(false);
    held.go();
    await editing;
    expect(await hiding).toBe('notes_changed');
    expect(await chainOf(pair)).toMatchObject({ notes: 'نص مهذب', hiddenAt: null });
  });

  it('a hide holding the notes row makes the edit wait, whose text then stands shown', async () => {
    const { pair, enrollmentId, text, adminId } = await offered();
    const held = standing();
    const hiding = move('hideNotes', adminId, enrollmentId, text, decisions(held.clock));
    await held.at;
    let settled = false;
    const editing = edit(pair, enrollmentId, 'نص مهذب').finally(() => {
      settled = true;
    });
    await sleep(WAIT_MS);
    expect(settled).toBe(false);
    held.go();
    await hiding;
    await editing;
    const row = await chainOf(pair);
    expect(row).toMatchObject({ notes: 'نص مهذب', hiddenAt: null });
    expect(row.edits.at(-1)?.oldHiddenAt).not.toBeNull();
  });
});

describe('the lines of the notes (006:T049)', () => {
  it('carry ids and a reason, never a text or the administrator’s words', () => {
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.join('\n')).not.toMatch(/نص|النص|يحفظ|ملاحظات|ألفاظ/);
  });
});
