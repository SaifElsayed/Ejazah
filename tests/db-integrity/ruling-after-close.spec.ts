// 006:T084 (SRS DEC-203; PR #188's first review, follow-up 2), over the real tables and the real reads
// of every module: an enrollment paid whole ends, the case of its end is closed, and only then an
// administrator rules that a lesson recorded as taken was not. What the end owes the student grew by
// that lesson's price, and nobody was asked for it: a case opens for it, showing what is due now beside
// what was refunded. None opens where nothing more is due, where the case of the end is still open
// (it follows the ruling), or on the ijazah track's dropout, whose case showed the whole.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createEnrollmentSide } from '../../apps/api/src/modules/booking/index.js';
import {
  assessmentFeeStandsOf,
  createPaymentsMonitorService,
  feeLeftByDropoutOf,
  refundLeftByEndOf,
} from '../../apps/api/src/modules/payments/index.js';
import {
  createCompletion,
  createDisputeResolution,
  createRevisions,
  createSessionReview,
} from '../../apps/api/src/modules/sessions/index.js';
import { bindToTransaction } from '../../apps/api/src/platform/live/live-publisher.js';
import type { SessionStatus } from '../../packages/contracts/src/index.js';
import { perSession, type Piasters, piasters, sumOf } from '../../packages/money/src/index.js';
import { acts, EG, key, type One } from './programme-acts.js';
import { seedWorld } from './programme-seams-world.js';

const requested = process.env['IJAZAH_DB_SPECS'] === '1';
const DAY_MINUTES = 24 * 60;
const ASKED = { reason: 'ruling_after_close', status: 'open' };
const NOBODY_CAME = { resolution: 're_marked', consumed: false };
const TEACHER_ABSENT = { resolution: 'no_show_recorded', against: 'teacher' };
const HELD = { resolution: 're_marked', consumed: true };
const UPHELD = { resolution: 'upheld' };
let world: Awaited<ReturnType<typeof seedWorld>>;
let admin = '';
let act: ReturnType<typeof acts>;

beforeAll(async () => {
  if (!requested) return;
  world = await seedWorld();
  admin = await world.administrator();
  act = acts(world as never, () => admin);
}, 60_000);
afterAll(async () => {
  if (requested) await world.close();
}, 60_000);

interface Paid extends One {
  /** The first lesson, a day ago, recorded as the student's absence. */
  readonly lessonId: string;
  /** What was paid for one lesson, in piasters. */
  readonly lesson_piasters: Piasters;
}

/** Paid whole, its first lesson a day ago, the student recorded absent from it. */
async function paid(track: 'recitation' | 'ijazah_track' = 'recitation'): Promise<Paid> {
  const one = await act.active(0, track, 'in_full');
  const count = await world.database.session.count({
    where: { enrollmentId: one.id, sequenceNumber: { gt: 1 } },
  });
  await act.shiftLessons(one.id, (count - 1) * 7 * DAY_MINUTES - DAY_MINUTES);
  const { id: lessonId } = await world.database.session.findFirstOrThrow({
    where: { enrollmentId: one.id, sequenceNumber: 2 },
    select: { id: true },
  });
  await world.database.session.update({
    where: { id: lessonId },
    data: { status: 'student_no_show' },
  });
  const rest = await world.database.payment.findFirstOrThrow({
    where: { enrollmentId: one.id, kind: 'rest_in_full' },
    select: { chargedMinor: true },
  });
  return {
    ...one,
    lessonId,
    lesson_piasters: perSession(piasters(Number(rest.chargedMinor)), count),
  };
}

const casesOf = async ({ id }: One) =>
  (
    await world.database.dispute.findMany({
      where: { enrollmentId: id, kind: 'compensation_case' },
      orderBy: { createdAt: 'asc' },
      select: { reason: true, status: true },
    })
  ).toSorted((a, b) => b.status.localeCompare(a.status));
async function shownOn({ id }: One, reason: string) {
  const found = await world.database.dispute.findFirstOrThrow({
    where: { enrollmentId: id, reason },
    select: { id: true },
  });
  const monitor = createPaymentsMonitorService({ settings: world.settings });
  return world.database.$transaction((tx) => monitor.caseAmount(tx, found.id));
}
/** What the enrollment's case of that reason says is due back, in piasters. */
async function dueOn(
  one: One,
  reason: string,
  part: 'refund_piasters' | 'owed_piasters' = 'refund_piasters',
): Promise<Piasters> {
  const { amount } = await shownOn(one, reason);
  return piasters((amount as unknown as Record<string, number>)[part] ?? Number.NaN);
}
const closeCase = ({ id }: One) =>
  world.database.dispute.updateMany({
    where: { enrollmentId: id, kind: 'compensation_case', status: 'open' },
    data: {
      status: 'resolved',
      resolution: 'compensation_ordered',
      resolutionNotes: 'رُد المستحق',
      resolvedByAdminId: admin,
      resolvedAt: new Date(),
    },
  });

const enrollments = () =>
  createEnrollmentSide({
    settings: world.settings,
    feeStands: assessmentFeeStandsOf,
    feeLeftByDropout: feeLeftByDropoutOf,
    refundLeftByEnd: refundLeftByEndOf,
  });
const quiet = { info: () => undefined, warn: () => undefined };
const live = { afterCommit: () => undefined, afterCommitDo: () => undefined };
const ruled = <T>(run: (tx: never) => Promise<T>) =>
  world.database.$transaction((tx) => {
    bindToTransaction(tx, live as never);
    return run(tx as never);
  });
const dispute = ({ s, lessonId }: Paid) =>
  world.as(s, EG).sessions.dispute.raise({
    sessionId: lessonId,
    reason: 'كنت حاضرًا ولم يحضر المعلم',
    idempotencyKey: key(),
  });
const disputeOf = ({ id }: One) =>
  world.database.dispute.findFirstOrThrow({
    where: { enrollmentId: id, kind: 'session_dispute' },
    select: { id: true },
  });
async function rule(one: One, ruling: Record<string, unknown>): Promise<unknown> {
  const { id: disputeId } = await disputeOf(one);
  return ruled((tx) =>
    createDisputeResolution({
      enrollments: enrollments(),
      standing: {} as never,
      lockActiveHolds: async () => ({ holdIds: [], enrollmentIds: [] }),
      completion: createCompletion({ enrollments: enrollments(), settings: world.settings }),
      log: quiet,
    }).resolve(
      tx,
      admin,
      { disputeId, reason: 'راجعنا التسجيل', ...ruling } as never,
      live as never,
    ),
  );
}
const revisions = () =>
  createRevisions({
    enrollments: enrollments(),
    idempotency: {
      runOn: async (tx, _key, effect) => ({ outcome: await effect(tx), replayed: false }),
    },
    settings: world.settings,
    log: quiet,
  });
/** The `n`th session, whose outcome is then written as said. */
async function recorded({ id }: One, sequenceNumber: number, status: SessionStatus) {
  const found = await world.database.session.findFirstOrThrow({
    where: { enrollmentId: id, sequenceNumber },
    select: { id: true },
  });
  await world.database.session.update({ where: { id: found.id }, data: { status } });
}
/** The review of the `n`th session, moved to the queue by an outage, settled. */
async function reviewed(
  { id }: One,
  sequenceNumber: number,
  outcome: 'student_no_show' | 'both_no_show',
): Promise<void> {
  const { id: sessionId } = await world.database.session.findFirstOrThrow({
    where: { enrollmentId: id, sequenceNumber },
    select: { id: true },
  });
  await ruled((tx) =>
    createSessionReview({
      enrollments: enrollments(),
      completion: createCompletion({ enrollments: enrollments(), settings: world.settings }),
      settings: world.settings,
      log: quiet,
    } as never).resolve(tx, admin, { sessionId, outcome, reason: 'راجعنا التسجيل' }),
  );
}
/** Refunded by hand on the package's order. */
async function refunded({ id }: One, amount_piasters: Piasters): Promise<void> {
  const { id: paymentId } = await world.database.payment.findFirstOrThrow({
    where: { enrollmentId: id, kind: 'rest_in_full' },
    select: { id: true },
  });
  await world.refunded(paymentId, amount_piasters);
}

describe.skipIf(!requested)('a lesson ruled not taken after the case of the end is closed', () => {
  const banned = (one: One) => act.banTeacher(one.on)();
  const studentStopped = (one: One) => act.end(one.id, 'release', 'admin_ended')();
  const studentBanned = (one: One) => act.banStudent(one.s)();
  const ends = {
    'the teacher banned': { end: banned, reason: 'teacher_ended', due: 'refund_piasters' },
    'the student stopped': { end: studentStopped, reason: 'admin_ended', due: 'refund_piasters' },
    'the student banned': { end: studentBanned, reason: 'student_banned', due: 'owed_piasters' },
  } as const;

  // A banned student signs in no more: the objection comes before.
  it.each([
    ['the teacher banned', 'disputed first', NOBODY_CAME],
    ['the teacher banned', 'disputed after', NOBODY_CAME],
    ['the teacher banned', 'disputed after', TEACHER_ABSENT],
    ['the student stopped', 'disputed first', NOBODY_CAME],
    ['the student stopped', 'disputed after', TEACHER_ABSENT],
    ['the student banned', 'disputed first', NOBODY_CAME],
  ] as const)(
    '%s, %s, its case closed, then ruled %o: a case asks for that lesson’s price',
    async (name, order, ruling) => {
      const { end, reason, due } = ends[name];
      const one = await paid();
      if (order === 'disputed first') await dispute(one);
      await end(one);
      const before_piasters = await dueOn(one, reason, due);
      await closeCase(one);
      if (order === 'disputed after') await dispute(one);
      await rule(one, ruling);
      expect(await casesOf(one)).toEqual([{ reason, status: 'resolved' }, ASKED]);
      expect(await dueOn(one, 'ruling_after_close', due)).toBe(
        sumOf([before_piasters, one.lesson_piasters]),
      );
    },
  );

  it.each([
    ['missed after all', UPHELD],
    ['held: the student took it', HELD],
  ])('ruled %s, nothing more is owed and none opens', async (_name, ruling) => {
    const one = await paid();
    await banned(one);
    await closeCase(one);
    await dispute(one);
    await rule(one, ruling);
    expect(await casesOf(one)).toEqual([{ reason: 'teacher_ended', status: 'resolved' }]);
  });

  it('the case of the end still open follows the ruling, and none opens beside it', async () => {
    const one = await paid();
    await dispute(one);
    await banned(one);
    const before_piasters = await dueOn(one, 'teacher_ended');
    await rule(one, NOBODY_CAME);
    expect(await casesOf(one)).toEqual([{ reason: 'teacher_ended', status: 'open' }]);
    expect(await dueOn(one, 'teacher_ended')).toBe(sumOf([before_piasters, one.lesson_piasters]));
  });

  it('that lesson’s price refunded already with the rest, none opens', async () => {
    const one = await paid();
    await dispute(one);
    await banned(one);
    const due_piasters = await dueOn(one, 'teacher_ended');
    await closeCase(one);
    const { id: paymentId } = await world.database.payment.findFirstOrThrow({
      where: { enrollmentId: one.id, kind: 'rest_in_full' },
      select: { id: true },
    });
    await world.refunded(paymentId, sumOf([due_piasters, one.lesson_piasters]));
    await rule(one, NOBODY_CAME);
    expect(await casesOf(one)).toEqual([{ reason: 'teacher_ended', status: 'resolved' }]);
  });

  // PR #189's first review, Minor 3: after a review such a case opened once ever, and nobody was told.
  it('a second lesson, found not taken by an outage’s review once the first one’s case is decided: its own opens', async () => {
    const one = await paid();
    await recorded(one, 3, 'student_no_show');
    await dispute(one);
    await banned(one);
    const end_piasters = await dueOn(one, 'teacher_ended');
    await refunded(one, end_piasters);
    await closeCase(one);
    await rule(one, NOBODY_CAME);
    await refunded(one, one.lesson_piasters);
    await closeCase(one);
    await recorded(one, 3, 'provider_outage');
    await reviewed(one, 3, 'both_no_show');
    expect(await casesOf(one)).toEqual([
      { reason: 'teacher_ended', status: 'resolved' },
      { ...ASKED, status: 'resolved' },
      ASKED,
    ]);
    expect(await dueOn(one, 'ruling_after_close')).toBe(
      sumOf([end_piasters, one.lesson_piasters, one.lesson_piasters]),
    );
  });

  // Minor 2: what is in the queue counts as not taken, so the amount is not to be refunded yet.
  it('while another lesson waits in the review queue the case says so, and the amount follows its review', async () => {
    const one = await paid();
    await recorded(one, 3, 'student_no_show');
    await dispute(one);
    await banned(one);
    const end_piasters = await dueOn(one, 'teacher_ended');
    await closeCase(one);
    await recorded(one, 3, 'provider_outage');
    await rule(one, NOBODY_CAME);
    expect(await shownOn(one, 'ruling_after_close')).toMatchObject({
      awaitsReview: true,
      amount: {
        refund_piasters: sumOf([end_piasters, one.lesson_piasters, one.lesson_piasters]),
      },
    });
    await reviewed(one, 3, 'student_no_show');
    const settled = await shownOn(one, 'ruling_after_close');
    expect(settled).toMatchObject({
      amount: { refund_piasters: sumOf([end_piasters, one.lesson_piasters]) },
    });
    expect(settled).not.toHaveProperty('awaitsReview');
  });

  // Minor 1: what the administration refunded by its own decision (DEC-91) is not that lesson's price.
  it('the student banned and part of the rest given back by decision: the lesson is still asked for', async () => {
    const one = await paid();
    await dispute(one);
    await studentBanned(one);
    const { lesson_piasters } = one;
    await refunded(one, sumOf([lesson_piasters, lesson_piasters, lesson_piasters]));
    await closeCase(one);
    await rule(one, NOBODY_CAME);
    expect(await casesOf(one)).toEqual([{ reason: 'student_banned', status: 'resolved' }, ASKED]);
    expect(await shownOn(one, 'ruling_after_close')).toMatchObject({
      amount: {
        cause: 'student_fault_close',
        owed_piasters: lesson_piasters,
        refunded_piasters: sumOf([lesson_piasters, lesson_piasters, lesson_piasters]),
      },
    });
  });

  it('on the ijazah track’s dropout the case showed the whole, and none opens (DEC-85)', async () => {
    const one = await paid('ijazah_track');
    await dispute(one);
    await banned(one);
    await closeCase(one);
    await rule(one, NOBODY_CAME);
    expect(await casesOf(one)).toEqual([{ reason: 'teacher_ended', status: 'resolved' }]);
  });

  it('on an enrollment still running nothing is asked: its make-up is owed', async () => {
    const one = await paid();
    await dispute(one);
    await rule(one, NOBODY_CAME);
    expect(await casesOf(one)).toEqual([]);
  });

  it('corrected with no dispute, it opens; revised back, the case stays and the answer says so', async () => {
    const reason = 'ظهر تسجيل آخر';
    const corrected = await paid();
    await banned(corrected);
    await closeCase(corrected);
    await ruled((tx) =>
      revisions().correctOutcome(tx, admin, {
        sessionId: corrected.lessonId,
        outcome: 'both_no_show',
        reason,
        idempotencyKey: key(),
      }),
    );
    expect(await casesOf(corrected)).toContainEqual(ASKED);

    const revised = await paid();
    await dispute(revised);
    await banned(revised);
    await closeCase(revised);
    await rule(revised, NOBODY_CAME);
    const { id: disputeId } = await disputeOf(revised);
    const revise = async (outcome: 'done' | 'both_no_show') =>
      (
        await ruled((tx) =>
          revisions().reviseRuling(tx, admin, {
            disputeId,
            outcome,
            reason,
            idempotencyKey: key(),
          }),
        )
      ).outcome.notUndone;
    expect(await revise('done')).toEqual(['enrollment_ended', 'end_case_open']);
    expect(await revise('both_no_show')).toEqual(['enrollment_ended']);
    expect((await casesOf(revised)).filter(({ reason: one }) => one === ASKED.reason)).toEqual([
      ASKED,
    ]);
  });
});
