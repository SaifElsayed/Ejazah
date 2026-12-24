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
//   with neither the request nor the case.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createEnrollmentSide } from '../../apps/api/src/modules/booking/index.js';
import {
  assessmentFeeStandsOf,
  createShareReleaseSweep,
  releasesAmong,
} from '../../apps/api/src/modules/payments/index.js';
import {
  createCompletion,
  createDisputeResolution,
  createOutageServices,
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

/** A paid assessment the student is recorded absent from, 25 hours ago: the offer is late. */
async function missed(): Promise<One> {
  const { on, s } = await act.pair(0);
  const id = await world.assessed(s, on, 'EG');
  const endsAt = new Date(addMinutes(new Date(), -25 * 60 - 5));
  await world.database.session.updateMany({
    where: { enrollmentId: id },
    data: {
      scheduledStartAt: new Date(addMinutes(endsAt, -30)),
      scheduledEndAt: endsAt,
      status: 'student_no_show',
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
const dispute = async (one: One) =>
  world.as(one.s, EG).sessions.dispute.raise({
    sessionId: (await sessionOf(one)).id,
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
  createEnrollmentSide({ settings: world.settings, feeStands: assessmentFeeStandsOf });
const quiet = { info: () => undefined, warn: () => undefined };
const live = { afterCommit: () => undefined, afterCommitDo: () => undefined };
/** An administrator's act on its own transaction, its signals dropped. */
const ruled = <T>(run: (tx: never) => Promise<T>) =>
  world.database.$transaction((tx) => {
    bindToTransaction(tx, live as never);
    return run(tx as never);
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
  let left: unknown;
  await world.database
    .$transaction(async (tx) => {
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
    })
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
