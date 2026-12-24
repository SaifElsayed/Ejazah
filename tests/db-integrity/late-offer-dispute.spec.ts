// 006:T079 of specs/006-programme (SRS DEC-183; the second review of PR #187, finding 1 and its first
// follow-up): a paid assessment recorded as missed by the student, who disputes it, while no offer comes;
// the real procedures, the real sweep and the real rulings over `programme-seams-world.ts`.
// - while the dispute is open the request is not closed: `dispute_open`, nothing written, and the page
//   says so before the press; once ruled, the close does what the outcome says;
// - closed first as missed, then disputed and won, by the ruling, its revision or a correction: the case
//   that asks for the fee opens then, once; lost, or the fee already refunded, none does;
// - closed first as missed, then an outage recorded over it (PR #187's third review, finding 1): the
//   review's outcome opens that case, unless it was the student's absence or the case was decided before;
// - the close against the ruling, in either order: whichever comes first, a student who won is never left
//   with neither the request nor the case;
// - 006:T082 (SRS DEC-199; PR #188's first review, finding 1): the teacher does not go on and the case of
//   that end, which showed nothing to give back while the student was recorded absent, is closed before
//   the ruling: in either order, a student who wins has a case with the whole fee, a case an administrator
//   opened by hand for him on another matter or not (PR #188's second review, finding 2);
// - 006:T079 (PR #188's second review, finding 1): the teacher is recorded absent with no free make-up time,
//   and the request is closed while the case the system opened for that decides the fee; a ruling, its
//   revision or a correction that then owes no make-up closes that case and asks for the fee in its own;
// - PR #188's third review: two objections on one assessment, its own and its make-up's, ruled in either
//   order, end with one case for the fee (finding 1); an outage's review of a closed request leaves one, the
//   case opened by hand or the system's among them (findings 2 and 3), and while it waits the administration
//   reads neither held nor not held;
// - PR #188's fourth review: the fee's case says that another ruling waits (Minor 2), and a case opened by
//   hand on another matter does not stand for it after a ruling, nor after a teacher's end (Minor 3).
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createEnrollmentSide } from '../../apps/api/src/modules/booking/index.js';
import {
  assessmentFeeStandsOf,
  createPaymentsMonitorService,
  createShareReleaseSweep,
  feeLeftByDropoutOf,
  releasesAmong,
} from '../../apps/api/src/modules/payments/index.js';
import {
  createCompletion,
  createDisputeResolution,
  createManualCase,
  createOutageServices,
  createRemedyOffer,
  createRevisions,
  createSessionReview,
} from '../../apps/api/src/modules/sessions/index.js';
import { transactionsOver } from '../../apps/api/src/platform/db/transaction.repository.js';
import { bindToTransaction } from '../../apps/api/src/platform/live/live-publisher.js';
import { addDays, addMinutes } from '../../packages/time/src/index.js';
import { acts, EG, key, type One } from './programme-acts.js';
import { seedWorld } from './programme-seams-world.js';

const requested = process.env['IJAZAH_DB_SPECS'] === '1';
const REFUND_CASE = [{ reason: 'assessment_refund_request', status: 'open' }];
const HELD = { resolution: 're_marked', consumed: true };
const TEACHER_ABSENT = { resolution: 'no_show_recorded', against: 'teacher' };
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

/** A paid assessment recorded `status`, the student's absence, 25 hours ago: the offer is late. */
async function missed(
  track: 'ijazah_track' | 'recitation' = 'ijazah_track',
  status: 'student_no_show' | 'teacher_no_show' | 'under_threshold' = 'student_no_show',
): Promise<One> {
  const { on, s } = await act.pair(0, track);
  const id = await world.assessed(s, on, 'EG');
  const endsAt = new Date(addMinutes(new Date(), -25 * 60 - 5));
  await world.database.session.updateMany({
    where: { enrollmentId: id },
    data: {
      scheduledStartAt: new Date(addMinutes(endsAt, -30)),
      scheduledEndAt: endsAt,
      status,
    },
  });
  return { on, s, id };
}
const sessionOf = ({ id }: One) =>
  world.database.session.findFirstOrThrow({
    where: { enrollmentId: id },
    orderBy: { sequenceNumber: 'asc' },
    select: { id: true, status: true },
  });
const report = ({ s, id }: One) =>
  world.as(s, EG).programme.reportLateOffer({ enrollmentId: id, idempotencyKey: key() });
const dispute = async (one: One, by = world.as(one.s, EG), sessionId?: string) =>
  by.sessions.dispute.raise({
    sessionId: sessionId ?? (await sessionOf(one)).id,
    reason: 'كنت حاضرًا في الحلقة',
    idempotencyKey: key(),
  });
/** What the open item says its close does with the fee. */
const feeOnClose = async ({ id }: One) => {
  const { requests } = await world.database.$transaction((tx) => world.adminReads.get(tx, id));
  return requests.find(({ status }) => status === 'open')?.feeOnClose;
};
const casesOf = ({ id }: One) =>
  world.database.dispute.findMany({
    where: { enrollmentId: id, kind: 'compensation_case' },
    select: { reason: true, status: true },
  });
const byReason = (cases: Awaited<ReturnType<typeof casesOf>>) =>
  cases.toSorted((a, b) => b.reason.localeCompare(a.reason));
const inOrder = async (one: One) => byReason(await casesOf(one));
/** What the enrollment's case of that reason shows on its page. */
async function shownOn({ id }: One, reason: string) {
  const found = await world.database.dispute.findFirstOrThrow({
    where: { enrollmentId: id, reason },
    select: { id: true },
  });
  const monitor = createPaymentsMonitorService({ settings: world.settings });
  return world.database.$transaction((tx) => monitor.caseAmount(tx, found.id));
}

/** The administrator closes the request. */
async function close({ id }: One): Promise<string> {
  const { id: requestId } = await world.database.programmeRequest.findFirstOrThrow({
    where: { enrollmentId: id, kind: 'no_offer' },
    orderBy: { createdAt: 'desc' },
    select: { id: true },
  });
  return causeOf(
    world.database.$transaction((tx) =>
      world.decisions.decide(tx, admin, {
        requestId,
        decision: 'approve',
        reason: 'لم يرسل المعلم عرضًا',
        idempotencyKey: key(),
      }),
    ),
  );
}

/** The cause a call was refused by, or `done`. */
async function causeOf(call: Promise<unknown>): Promise<string> {
  try {
    await call;
    return 'done';
  } catch (error: unknown) {
    const { details, message } = error as Error & { details?: { code: string }[] };
    return details?.[0]?.code ?? message;
  }
}

const enrollments = () =>
  createEnrollmentSide({
    settings: world.settings,
    feeStands: assessmentFeeStandsOf,
    feeLeftByDropout: feeLeftByDropoutOf,
  });
const quiet = { info: () => undefined, warn: () => undefined };
const live = { afterCommit: () => undefined, afterCommitDo: () => undefined };
/** An administrator's act on its own transaction, its signals dropped. */
const ruled = <T>(run: (tx: never) => Promise<T>) =>
  world.database.$transaction((tx) => {
    bindToTransaction(tx, live as never);
    return run(tx as never);
  });

const disputeOf = ({ id }: One, sessionId?: string) =>
  world.database.dispute.findFirstOrThrow({
    where: {
      enrollmentId: id,
      kind: 'session_dispute',
      ...(sessionId === undefined ? {} : { sessionId }),
    },
    select: { id: true },
  });
async function rule(
  one: One,
  ruling: Record<string, unknown>,
  sessionId?: string,
): Promise<unknown> {
  const { id: disputeId } = await disputeOf(one, sessionId);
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

/** A case an administrator opens by hand for the student, from the panel's button. */
const openByHand = ({ id }: One, tx: never) =>
  createManualCase({
    enrollments: enrollments(),
    idempotency: {
      runOn: async (on, _key, effect) => ({ outcome: await effect(on), replayed: false }),
    },
    log: quiet,
  }).openManual(tx, admin, {
    enrollmentId: id,
    party: 'student',
    reason: 'راسل الطالب الدعم',
    idempotencyKey: key(),
  });
const BY_HAND = { reason: 'admin_opened_for_student', status: 'open' };

/**
 * The assessment recorded `first` 50 hours ago, and its make-up, booked and recorded `second`, 26 hours
 * ago; the make-up's id.
 */
async function withMakeup(
  one: One,
  first: 'teacher_no_show' | 'both_no_show',
  second: 'teacher_no_show' | 'student_no_show',
): Promise<{ readonly original: string; readonly makeup: string }> {
  const now = new Date();
  const hoursAgo = (hours: number) => new Date(addMinutes(now, -hours * 60 - 5));
  const lesson = (endsAt: Date) => ({
    scheduledStartAt: new Date(addMinutes(endsAt, -30)),
    scheduledEndAt: endsAt,
  });
  const { id: original } = await sessionOf(one);
  const session = await world.database.session.update({
    where: { id: original },
    data: { ...lesson(hoursAgo(50)), status: first },
  });
  await world.database.sessionRemedy.create({
    data: {
      sessionId: original,
      kind: 'makeup',
      status: 'booked',
      placement: 'makeup_times',
      offeredAt: hoursAgo(50),
      decidedAt: hoursAgo(49),
      choiceClosesAt: new Date(addMinutes(now, 5 * 24 * 60)),
      snapshotAnswerWindowHours: 24,
      snapshotFirstSessionLeadHours: 24,
    },
  });
  const { id: makeup } = await world.database.session.create({
    data: {
      enrollmentId: one.id,
      teacherUserId: session.teacherUserId,
      studentUserId: session.studentUserId,
      sequenceNumber: session.sequenceNumber + 1,
      scheduledDateLocal: session.scheduledDateLocal,
      scheduledStartTimeLocal: session.scheduledStartTimeLocal,
      timezone: session.timezone,
      ...lesson(hoursAgo(26)),
      status: second,
      makeupForSessionId: original,
    },
    select: { id: true },
  });
  return { original, makeup };
}
/** The system's own case for a session its teacher was absent from and has no free make-up time for. */
async function offerWithNoTime(one: One, sessionId: string): Promise<void> {
  await world.database.makeupTime.updateMany({
    where: { teacherUserId: one.on.who.userId, deletedAt: null },
    data: { deletedAt: new Date() },
  });
  await ruled((tx) =>
    createRemedyOffer({
      enrollments: enrollments(),
      settings: world.settings,
      log: quiet,
    }).offer(tx, sessionId),
  );
}
const pageFor = ({ id }: One, tx?: never) =>
  tx === undefined
    ? world.database.$transaction((own) => world.adminReads.get(own, id))
    : world.adminReads.get(tx, id);

const UNDONE = new Error('undone');
/**
 * An outage of one minute recorded over the assessment, then `between`, then its review settled
 * `outcome`; the cases it leaves. Undone at the end, as an outage touches every session of its minute.
 */
async function reviewed(
  { id }: One,
  outcome: 'done' | 'student_no_show' | 'teacher_no_show' | 'both_no_show',
  between: (
    tx: Parameters<Parameters<typeof world.database.$transaction>[0]>[0],
  ) => Promise<void> = async () => undefined,
) {
  const session = await world.database.session.findFirstOrThrow({
    where: { enrollmentId: id },
    select: { id: true, scheduledStartAt: true },
  });
  const start = new Date(addMinutes(session.scheduledStartAt, 5));
  const wall = (at: Date) => {
    const text = at.toISOString();
    return { localDate: text.slice(0, 10), localTime: text.slice(11, 16) };
  };
  const bound = {
    enrollments: enrollments(),
    completion: createCompletion({ enrollments: enrollments(), settings: world.settings }),
    settings: world.settings,
    log: quiet,
  };
  let left: Awaited<ReturnType<typeof casesOf>> = [];
  await world.database
    .$transaction(
      async (tx) => {
        bindToTransaction(tx, live as never);
        await createOutageServices({ ...bound, adminNames: async () => new Map() } as never).record(
          tx,
          admin,
          {
            start: wall(start),
            end: wall(new Date(addMinutes(start, 1))),
            timezone: 'Africa/Abidjan',
            reason: 'انقطعت خدمة الفيديو',
          } as never,
        );
        expect(
          await tx.session.findUniqueOrThrow({
            where: { id: session.id },
            select: { status: true },
          }),
        ).toEqual({ status: 'provider_outage' });
        await between(tx);
        await createSessionReview({ ...bound, telemetry: {} } as never).resolve(tx, admin, {
          sessionId: session.id,
          outcome,
          reason: 'راجعنا التسجيل',
        } as never);
        left = await tx.dispute.findMany({
          where: { enrollmentId: id, kind: 'compensation_case' },
          select: { reason: true, status: true },
        });
        throw UNDONE;
        // An outage takes in every session of its minute, those that earlier runs left here too.
      },
      { timeout: 30_000 },
    )
    .catch((error: unknown) => {
      if (error !== UNDONE) throw error;
    });
  return left;
}

describe.skipIf(!requested)(
  'no offer, and the student disputes a missed assessment (006:T079)',
  () => {
    it.each([
      ['held', HELD, 'returns', REFUND_CASE],
      ['missed after all', UPHELD, 'kept', []],
    ] as const)(
      'while the dispute is open the request is not closed; ruled %s, the close follows',
      async (_name, ruling, fee, cases) => {
        const one = await missed();
        await report(one);
        expect(await feeOnClose(one)).toBe('kept');
        await dispute(one);
        expect(await feeOnClose(one)).toBe('awaits_ruling');
        expect(await close(one)).toBe('dispute_open');
        expect(
          await world.database.enrollment.findUniqueOrThrow({
            where: { id: one.id },
            select: { status: true },
          }),
        ).toEqual({ status: 'confirmed' });
        await rule(one, ruling);
        expect(await casesOf(one)).toEqual([]);
        expect(await feeOnClose(one)).toBe(fee);
        expect(await close(one)).toBe('done');
        expect(await casesOf(one)).toEqual(cases);
      },
    );

    it('ruled the teacher’s absence, it waits for the make-up as any does', async () => {
      const one = await missed();
      await report(one);
      await dispute(one);
      await rule(one, TEACHER_ABSENT);
      expect(await close(one)).toBe('makeup_pending');
      expect(await casesOf(one)).toEqual([]);
    });

    it.each([
      ['held', HELD, REFUND_CASE],
      ['the teacher’s absence', TEACHER_ABSENT, REFUND_CASE],
      ['missed after all', UPHELD, []],
    ] as const)(
      'closed first as missed, then disputed and ruled %s',
      async (_name, ruling, cases) => {
        const one = await missed();
        await report(one);
        expect(await close(one)).toBe('done');
        expect(await casesOf(one)).toEqual([]);
        await dispute(one);
        await rule(one, ruling);
        expect(await casesOf(one)).toEqual(cases);
        // The teacher's share follows the same outcome: owed only where the student missed it.
        const [found] = await world.database.$transaction((tx) => releasesAmong(tx, [one.id]));
        await createShareReleaseSweep({
          transactions: transactionsOver(world.database),
          settings: { read: async (_key, schema) => schema.parse(72) },
          log: { info: () => undefined, warn: () => undefined, error: () => undefined },
          pageSize: 10,
          report: (error) => {
            throw error;
          },
          clock: async () => new Date(addDays(new Date(), 10)),
          ordersAfter: async (_tx, after) =>
            after === undefined ? [{ ...found!.facts.order, enrollmentId: one.id }] : [],
        }).run();
        const written = await world.database.teacherShareRelease.findMany({
          where: { enrollmentId: one.id },
          select: { milestone: true },
        });
        expect(written.map(({ milestone }) => milestone)).toEqual(
          cases.length === 0 ? ['assessment'] : [],
        );
      },
    );

    it('a fee already refunded whole is not asked for again', async () => {
      const one = await missed();
      await report(one);
      await close(one);
      const { id: paymentId } = await world.database.payment.findFirstOrThrow({
        where: { enrollmentId: one.id, kind: 'assessment' },
        select: { id: true },
      });
      await world.refunded(paymentId, 7_500);
      await dispute(one);
      await rule(one, HELD);
      expect(await casesOf(one)).toEqual([]);
    });

    it('the ruling revised, or the outcome corrected with no dispute, asks for it too, once', async () => {
      const revised = await missed();
      await report(revised);
      await close(revised);
      await dispute(revised);
      await rule(revised, UPHELD);
      expect(await casesOf(revised)).toEqual([]);
      const { id: disputeId } = await disputeOf(revised);
      const change = { reason: 'ظهر تسجيل آخر', idempotencyKey: key() };
      await ruled((tx) =>
        revisions().reviseRuling(tx, admin, { disputeId, outcome: 'done', ...change }),
      );
      expect(await casesOf(revised)).toEqual(REFUND_CASE);

      const corrected = await missed();
      await report(corrected);
      await close(corrected);
      const { id: sessionId } = await sessionOf(corrected);
      await ruled((tx) =>
        revisions().correctOutcome(tx, admin, { sessionId, outcome: 'done', ...change }),
      );
      expect(await casesOf(corrected)).toEqual(REFUND_CASE);
    });

    it.each([
      ['done', REFUND_CASE],
      ['teacher_no_show', REFUND_CASE],
      ['both_no_show', REFUND_CASE],
      ['student_no_show', []],
    ] as const)(
      'closed first as missed, an outage recorded over it, then reviewed %s',
      async (outcome, cases) => {
        const one = await missed();
        await report(one);
        expect(await close(one)).toBe('done');
        expect(await reviewed(one, outcome)).toEqual(cases);
      },
    );

    it('the outage’s review asks for nothing on a request still open, nor again after a case dismissed', async () => {
      const open = await missed();
      await report(open);
      expect(await reviewed(open, 'done')).toEqual([]);
      const asked = await missed();
      await report(asked);
      expect(await close(asked)).toBe('done');
      const dismissed = [{ reason: 'assessment_refund_request', status: 'dismissed' }];
      expect(
        await reviewed(asked, 'done', async (tx) => {
          await enrollments().openFeeCaseAfterRuling(tx, asked.id);
          await tx.dispute.updateMany({
            where: { enrollmentId: asked.id, kind: 'compensation_case' },
            data: {
              status: 'dismissed',
              resolvedAt: new Date(),
              resolutionNotes: 'لا مستحق',
              resolvedByAdminId: admin,
            },
          });
        }),
      ).toEqual(dismissed);
    });

    // PR #188's third review, finding 1, without the system's case: closed as missed.
    it.each(['its make-up first', 'the assessment first'] as const)(
      'nobody at the assessment, the student recorded absent from its make-up; he disputes both, ruled %s: one case',
      async (order) => {
        const one = await missed('recitation', 'teacher_no_show');
        const { original, makeup } = await withMakeup(one, 'both_no_show', 'student_no_show');
        await report(one);
        expect(await feeOnClose(one)).toBe('kept');
        expect(await close(one)).toBe('done');
        expect(await casesOf(one)).toEqual([]);
        await dispute(one, undefined, makeup);
        await dispute(one, undefined, original);
        const steps = [() => rule(one, HELD, makeup), () => rule(one, UPHELD, original)];
        const [first, last] = order === 'its make-up first' ? steps : steps.toReversed();
        await first!();
        // PR #188's fourth review, Minor 2: the fee's case, opened at the first, says that one waits.
        if (order === 'its make-up first') {
          expect(await shownOn(one, 'assessment_refund_request')).toEqual({ awaitsRuling: true });
        }
        await last!();
        expect(await casesOf(one)).toEqual(REFUND_CASE);
        expect(await shownOn(one, 'assessment_refund_request')).toEqual({});
      },
      60_000,
    );

    // PR #188's fourth review, Minor 3: after a ruling, unlike an outage's review, such a case decides no fee.
    it('closed as missed, a case opened by hand on another matter, then he wins: the fee has its own', async () => {
      const one = await missed();
      await report(one);
      expect(await close(one)).toBe('done');
      await ruled((tx) => openByHand(one, tx));
      await dispute(one);
      await rule(one, HELD);
      expect(await inOrder(one)).toEqual([...REFUND_CASE, BY_HAND]);
    });

    // PR #188's third review, finding 2.
    it.each(['done', 'teacher_no_show'] as const)(
      'closed as missed, an outage, a case opened by hand while its review waits: settled %s, that case alone',
      async (outcome) => {
        const one = await missed();
        await report(one);
        expect(await close(one)).toBe('done');
        expect(
          await reviewed(one, outcome, async (tx) => {
            const page = await pageFor(one, tx as never);
            expect(page).toMatchObject({ state: 'closed' });
            expect(page).not.toHaveProperty('assessmentHeld');
            await openByHand(one, tx as never);
            expect(await pageFor(one, tx as never)).not.toHaveProperty('feeCaseOpen');
          }),
        ).toEqual([BY_HAND]);
      },
    );

    it('below the threshold and not reviewed, the open item says neither held nor not held; settled, the page does', async () => {
      const one = await missed('recitation', 'under_threshold');
      expect(await world.sweep.windows.step(one.id)).toBe('no_offer_raised');
      const [item] = (await pageFor(one)).requests;
      expect(item).toMatchObject({
        kind: 'no_offer',
        feeOnClose: 'returns',
        assessmentUnderReview: true,
      });
      expect(item).not.toHaveProperty('assessmentHeld');
      expect(await close(one)).toBe('done');
      const closed = await pageFor(one);
      expect(closed).not.toHaveProperty('assessmentHeld');
      expect(closed).not.toHaveProperty('assessmentUnderReview');
      await world.database.session.updateMany({
        where: { enrollmentId: one.id },
        data: { status: 'teacher_no_show' },
      });
      expect(await pageFor(one)).toMatchObject({ assessmentHeld: false, feeCaseOpen: true });
    });

    it('while the dispute is open the administration reads neither held nor not held, in the queue and on the page', async () => {
      const one = await missed();
      await report(one);
      await dispute(one);
      const { requests } = await world.database.$transaction((tx) =>
        world.adminReads.get(tx, one.id),
      );
      const item = requests.find(({ status }) => status === 'open');
      expect(item).toMatchObject({ assessmentDisputed: true });
      expect(item).not.toHaveProperty('assessmentHeld');
      // Closed as missed, then disputed: the closed page says so too, and speaks of no fee.
      const closed = await missed();
      await report(closed);
      await close(closed);
      await dispute(closed);
      const page = () => world.database.$transaction((tx) => world.adminReads.get(tx, closed.id));
      expect(await page()).toMatchObject({ state: 'closed', assessmentDisputed: true });
      await rule(closed, TEACHER_ABSENT);
      expect(await page()).toMatchObject({ assessmentHeld: false, feeCaseOpen: true });
      expect(await page()).not.toHaveProperty('assessmentDisputed');
    });

    it('a ruling revised back to the student’s absence says the fee’s case stays open', async () => {
      const one = await missed();
      await report(one);
      await close(one);
      await dispute(one);
      await rule(one, HELD);
      expect(await casesOf(one)).toEqual(REFUND_CASE);
      const { id: disputeId } = await disputeOf(one);
      const { outcome } = await ruled((tx) =>
        revisions().reviseRuling(tx, admin, {
          disputeId,
          outcome: 'student_no_show',
          reason: 'التسجيل يثبت غيابه',
          idempotencyKey: key(),
        }),
      );
      expect(outcome.notUndone).toEqual(['enrollment_ended', 'fee_case_open']);
      expect(await casesOf(one)).toEqual(REFUND_CASE);
    });

    // PR #188's second review, finding 1.
    describe('closed while the system’s case for a make-up decides the fee', () => {
      const NO_TIME = { reason: 'no_free_makeup_time', status: 'open' };
      const DISMISSED = { reason: 'no_free_makeup_time', status: 'dismissed' };
      const cases = async (one: One) =>
        (await casesOf(one)).toSorted((a, b) => b.reason.localeCompare(a.reason));
      const change = { reason: 'ظهر تسجيل آخر' };
      /** The teacher recorded absent and no make-up time of his free: the system's case opens. */
      async function withItsCase(track: 'ijazah_track' | 'recitation'): Promise<One> {
        const one = await missed(track, 'teacher_no_show');
        await offerWithNoTime(one, (await sessionOf(one)).id);
        expect(await casesOf(one)).toEqual([NO_TIME]);
        return one;
      }
      /** The item raised, then the request closed, the fee left to that case. */
      async function closedOn(one: One): Promise<One> {
        // Nothing was held, so the student has no offer to report late: the item opens by itself.
        expect(await world.sweep.windows.step(one.id)).toBe('no_offer_raised');
        expect(await feeOnClose(one)).toBe('asked_back');
        expect(await close(one)).toBe('done');
        expect(await casesOf(one)).toEqual([NO_TIME]);
        return one;
      }
      const closedOnItsCase = async (track: 'ijazah_track' | 'recitation') =>
        closedOn(await withItsCase(track));

      it.each(['ijazah_track', 'recitation'] as const)(
        'on %s, the teacher disputes his absence and wins: the fee is asked for; corrected again, once',
        async (track) => {
          const one = await closedOnItsCase(track);
          await dispute(one, world.as(one.on.who) as never);
          await rule(one, HELD);
          expect(await cases(one)).toEqual([DISMISSED, ...REFUND_CASE]);
          const { id: disputeId } = await disputeOf(one);
          for (const outcome of ['teacher_no_show', 'done'] as const) {
            await ruled((tx) =>
              revisions().reviseRuling(tx, admin, {
                disputeId,
                outcome,
                ...change,
                idempotencyKey: key(),
              }),
            );
          }
          expect(await cases(one)).toEqual([DISMISSED, ...REFUND_CASE]);
        },
        60_000,
      );

      it('his absence upheld, then the ruling revised to held: the fee is asked for', async () => {
        const one = await closedOnItsCase('ijazah_track');
        await dispute(one, world.as(one.on.who) as never);
        await rule(one, UPHELD);
        expect(await casesOf(one)).toEqual([NO_TIME]);
        const { id: disputeId } = await disputeOf(one);
        await ruled((tx) =>
          revisions().reviseRuling(tx, admin, {
            disputeId,
            outcome: 'done',
            ...change,
            idempotencyKey: key(),
          }),
        );
        expect(await cases(one)).toEqual([DISMISSED, ...REFUND_CASE]);
      });

      it.each([
        ['done', [DISMISSED, ...REFUND_CASE]],
        // The student's absence keeps the fee: the case closes and none opens (DEC-183).
        ['student_no_show', [DISMISSED]],
        // Still nobody's lesson: the make-up stays owed, and its case decides the fee as before.
        ['both_no_show', [NO_TIME]],
      ] as const)('the outcome corrected to %s with no dispute', async (outcome, left) => {
        const one = await closedOnItsCase('recitation');
        const { id: sessionId } = await sessionOf(one);
        await ruled((tx) =>
          revisions().correctOutcome(tx, admin, {
            sessionId,
            outcome,
            ...change,
            idempotencyKey: key(),
          }),
        );
        expect(await cases(one)).toEqual(left);
      });

      // PR #188's third review, finding 1.
      it.each([
        ['ijazah_track', 'teacher_no_show', 'its make-up first'],
        ['recitation', 'both_no_show', 'its make-up first'],
        ['recitation', 'teacher_no_show', 'the assessment first'],
      ] as const)(
        'on %s, recorded %s, he disputes the assessment and its make-up; ruled %s, the fee has one case',
        async (track, first, order) => {
          const one = await missed(track, 'teacher_no_show');
          const { original, makeup } = await withMakeup(one, first, 'teacher_no_show');
          await offerWithNoTime(one, makeup);
          await closedOn(one);
          const teacher = world.as(one.on.who) as never;
          await dispute(one, teacher, makeup);
          await dispute(one, teacher, original);
          const makeupFirst = order === 'its make-up first';
          await (makeupFirst ? rule(one, HELD, makeup) : rule(one, UPHELD, original));
          // Nobody asks again at the other ruling, so the case is there from the first that closes his.
          expect(await cases(one)).toEqual(makeupFirst ? [DISMISSED, ...REFUND_CASE] : [NO_TIME]);
          await (makeupFirst ? rule(one, UPHELD, original) : rule(one, HELD, makeup));
          expect(await cases(one)).toEqual([DISMISSED, ...REFUND_CASE]);
        },
        60_000,
      );

      // PR #188's third review, finding 3.
      it.each([
        ['done', [DISMISSED, ...REFUND_CASE]],
        ['student_no_show', [DISMISSED]],
        ['teacher_no_show', [NO_TIME]],
        ['both_no_show', [NO_TIME]],
      ] as const)(
        'an outage recorded over it, its review settled %s: never two cases',
        async (outcome, left) => {
          const one = await closedOnItsCase('recitation');
          expect(byReason(await reviewed(one, outcome))).toEqual(left);
        },
      );

      it('ended by the teacher, an outage’s review leaves his absence: the case that holds the make-up stays alone', async () => {
        const one = await withItsCase('recitation');
        await act.banTeacher(one.on)();
        await world.database.dispute.updateMany({
          where: { enrollmentId: one.id, reason: 'teacher_ended' },
          data: {
            status: 'dismissed',
            resolutionNotes: 'تنازل الطالب عن الرسوم',
            resolvedByAdminId: admin,
            resolvedAt: new Date(),
          },
        });
        expect(await reviewed(one, 'teacher_no_show')).not.toContainEqual(REFUND_CASE[0]);
      });

      it('ended by the teacher instead, the case of that end decided the fee: it is not asked for again', async () => {
        const one = await withItsCase('recitation');
        await act.banTeacher(one.on)();
        const ENDED = { reason: 'teacher_ended', status: 'open' };
        expect(await cases(one)).toEqual([ENDED, NO_TIME]);
        await world.database.dispute.updateMany({
          where: { enrollmentId: one.id, reason: ENDED.reason },
          data: {
            status: 'dismissed',
            resolutionNotes: 'تنازل الطالب عن الرسوم',
            resolvedByAdminId: admin,
            resolvedAt: new Date(),
          },
        });
        const { id: sessionId } = await sessionOf(one);
        await ruled((tx) =>
          revisions().correctOutcome(tx, admin, {
            sessionId,
            outcome: 'done',
            ...change,
            idempotencyKey: key(),
          }),
        );
        expect(await cases(one)).toEqual([{ ...ENDED, status: 'dismissed' }, DISMISSED]);
      });
    });

    it('a request still open gets no case from a ruling: its offer may still come', async () => {
      const one = await missed();
      await dispute(one);
      await rule(one, HELD);
      expect(await casesOf(one)).toEqual([]);
    });

    it('the close against the ruling, in either order: the student who won keeps the request or has the case', async () => {
      for (const round of [0, 1, 2, 3]) {
        const one = await missed();
        await report(one);
        await dispute(one);
        const both = [() => close(one), () => causeOf(rule(one, HELD))];
        const answers = await Promise.all(
          (round % 2 ? both.toReversed() : both).map((run) => run()),
        );
        const [closed, ruling] = round % 2 ? answers.toReversed() : answers;
        expect(ruling).toBe('done');
        expect(['done', 'dispute_open']).toContain(closed);
        expect(await casesOf(one)).toEqual(closed === 'done' ? REFUND_CASE : []);
      }
    }, 60_000);
  },
);

// 006:T082 (SRS DEC-199; PR #188's first review, finding 1).
describe.skipIf(!requested)(
  'the teacher does not go on, and the student disputes a missed assessment (006:T082)',
  () => {
    const FEE = {
      cause: 'recitation_dropout',
      assessmentOnly: true,
      refund_piasters: 7_500,
      release_piasters: 0,
    };
    const DROPOUT = { reason: 'teacher_ended', status: 'resolved' };
    const ASKED = { reason: 'assessment_refund_request', status: 'open' };
    const banned = (one: One) => act.banTeacher(one.on)();
    /** The administration closes the case of the end. */
    const closeCase = ({ id }: One) =>
      world.database.dispute.updateMany({
        where: { enrollmentId: id, kind: 'compensation_case', status: 'open' },
        data: {
          status: 'resolved',
          resolution: 'compensation_ordered',
          resolutionNotes: 'لا مستحق',
          resolvedByAdminId: admin,
          resolvedAt: new Date(),
        },
      });
    const pageOf = ({ s, id }: One) => world.as(s, EG).programme.get({ enrollmentId: id });
    const orders = {
      'disputed, the case closed, then ruled': [dispute, banned, closeCase],
      'the case closed, disputed, then ruled': [banned, closeCase, dispute],
    } as const;
    /** A missed assessment brought to its ruling, the case of the end closed on the way. */
    async function broughtTo(order: keyof typeof orders, ending = banned): Promise<One> {
      const one = await missed('recitation');
      for (const step of orders[order]) await (step === banned ? ending : step)(one);
      return one;
    }

    it.each(
      (Object.keys(orders) as (keyof typeof orders)[]).flatMap((order) => [
        [order, 'held', HELD, [DROPOUT, ASKED]] as const,
        [order, 'the teacher’s absence', TEACHER_ABSENT, [DROPOUT, ASKED]] as const,
        [order, 'missed after all', UPHELD, [DROPOUT]] as const,
      ]),
    )('%s %s: the fee has a case only where he won', async (order, _name, ruling, cases) => {
      const one = await broughtTo(order);
      const waiting = await shownOn(one, 'teacher_ended');
      expect(waiting).toMatchObject({ amount: { refund_piasters: 0 }, awaitsRuling: true });
      await rule(one, ruling);
      expect(await inOrder(one)).toEqual(cases);
      if (cases.length === 1) {
        expect(await pageOf(one)).not.toHaveProperty('feeReview');
        return;
      }
      const asked = await shownOn(one, 'assessment_refund_request');
      expect(asked.amount).toMatchObject(FEE);
      expect(asked).not.toHaveProperty('awaitsRuling');
      expect(await pageOf(one)).toMatchObject({ feeReview: 'open' });
    });

    // PR #188's second review, finding 2.
    it('a case an administrator opened by hand on another matter does not stand for the fee’s', async () => {
      const one = await broughtTo('the case closed, disputed, then ruled');
      await ruled((tx) => openByHand(one, tx));
      await rule(one, HELD);
      expect(await inOrder(one)).toEqual([DROPOUT, ASKED, BY_HAND]);
      expect((await shownOn(one, 'assessment_refund_request')).amount).toMatchObject(FEE);
      expect(await pageOf(one)).toMatchObject({ feeReview: 'open' });
    });

    // PR #188's third review, finding 1.
    it('two disputes, the assessment’s and its make-up’s, ruled the make-up first: the fee has one case', async () => {
      const one = await missed('recitation');
      const { original, makeup } = await withMakeup(one, 'both_no_show', 'student_no_show');
      await dispute(one, undefined, makeup);
      await dispute(one, undefined, original);
      await banned(one);
      await closeCase(one);
      await rule(one, HELD, makeup);
      expect(await inOrder(one)).toEqual([DROPOUT, ASKED]);
      expect((await shownOn(one, 'assessment_refund_request')).amount).toMatchObject(FEE);
      await rule(one, UPHELD, original);
      expect(await inOrder(one)).toEqual([DROPOUT, ASKED]);
    });

    // PR #188's fourth review, Minor 3: after a teacher's end, a case by hand decides no fee, a review or not.
    it('the case closed, one opened by hand on another matter, an outage reviewed as held: the fee has its own', async () => {
      const one = await missed('recitation');
      await banned(one);
      await closeCase(one);
      await ruled((tx) => openByHand(one, tx));
      expect(byReason(await reviewed(one, 'done'))).toEqual([DROPOUT, ASKED, BY_HAND]);
    });

    it('the case left open follows the ruling itself, and no second one opens', async () => {
      const one = await missed('recitation');
      await dispute(one);
      await banned(one);
      expect(await shownOn(one, 'teacher_ended')).toMatchObject({ awaitsRuling: true });
      await rule(one, HELD);
      expect(await casesOf(one)).toEqual([{ ...DROPOUT, status: 'open' }]);
      expect((await shownOn(one, 'teacher_ended')).amount).toMatchObject(FEE);
    });

    it('an end that covered his suspension is the same', async () => {
      const one = await broughtTo('the case closed, disputed, then ruled', async (it) => {
        await act.suspendTeacher(it.on)();
        await act.end(it.id, 'release', 'admin_ended')();
      });
      await rule(one, HELD);
      expect(await casesOf(one)).toContainEqual(ASKED);
      expect((await shownOn(one, 'assessment_refund_request')).amount).toMatchObject(FEE);
    });

    it('a fee already refunded whole is not asked for again', async () => {
      const one = await broughtTo('disputed, the case closed, then ruled');
      const { id: paymentId } = await world.database.payment.findFirstOrThrow({
        where: { enrollmentId: one.id, kind: 'assessment' },
        select: { id: true },
      });
      await world.refunded(paymentId, 7_500);
      await rule(one, HELD);
      expect(await casesOf(one)).toEqual([DROPOUT]);
    });

    it('on the ijazah track the case showed the whole already, and no second one opens (DEC-85)', async () => {
      const one = await missed();
      await dispute(one);
      await banned(one);
      const shown = await shownOn(one, 'teacher_ended');
      expect(shown.amount?.cause).toBe('ijazah_dropout');
      expect(shown).not.toHaveProperty('awaitsRuling');
      await closeCase(one);
      await rule(one, HELD);
      expect(await casesOf(one)).toEqual([DROPOUT]);
    });

    it('the ruling revised, or the outcome corrected with no dispute, asks for it too', async () => {
      const change = { reason: 'ظهر تسجيل آخر', idempotencyKey: key() };
      const corrected = await missed('recitation');
      await banned(corrected);
      await closeCase(corrected);
      const { id: sessionId } = await sessionOf(corrected);
      await ruled((tx) =>
        revisions().correctOutcome(tx, admin, { sessionId, outcome: 'done', ...change }),
      );
      expect(await inOrder(corrected)).toEqual([DROPOUT, ASKED]);

      const revised = await broughtTo('disputed, the case closed, then ruled');
      await rule(revised, UPHELD);
      expect(await casesOf(revised)).toEqual([DROPOUT]);
      const { id: disputeId } = await disputeOf(revised);
      const revise = async (outcome: 'done' | 'student_no_show') =>
        (
          await ruled((tx) =>
            revisions().reviseRuling(tx, admin, {
              disputeId,
              outcome,
              reason: change.reason,
              idempotencyKey: key(),
            }),
          )
        ).outcome.notUndone;
      expect(await revise('done')).toEqual(['enrollment_ended']);
      expect(await inOrder(revised)).toEqual([DROPOUT, ASKED]);
      // Back to his absence: the case stays, and the answer says so.
      expect(await revise('student_no_show')).toEqual(['enrollment_ended', 'fee_case_open']);
    });

    it.each([
      ['done', [ASKED, DROPOUT]],
      ['student_no_show', [DROPOUT]],
    ] as const)('an outage recorded over it, then reviewed %s', async (outcome, cases) => {
      const one = await missed('recitation');
      await banned(one);
      await closeCase(one);
      const left = await reviewed(one, outcome);
      expect(left.toSorted((a, b) => a.reason.localeCompare(b.reason))).toEqual(cases);
    });
  },
);
