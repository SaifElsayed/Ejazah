// 006:T079 of specs/006-programme (the owner, 2026-12-23, «موافق على الكل»; SRS DEC-183; FR-706a and
// FR-709 as amended): the offer whose time is open, over the real tables and the real procedures
// (`programme-world.ts`). Each instant is placed by the assessment's end, on the database's clock.
// - the sweep's step: the teacher asked once as the assessment ends, reminded once when the offer is
//   late (a step that owes both sends the reminder alone), and the item opened by itself after the
//   quiet days; the offer taken all along, and its sending withdraws the item;
// - the student's report: one item with its instant and the teacher told at once; again, the same
//   answer and nobody told; refused before it is late, on another student's enrollment, before the
//   assessment is held and once the offer is sent;
// - the administrator's decision: closing the request opens the case that gives the paid fee back,
//   unless the student missed the assessment; waiting longer lets the student report again;
// - three races, in either order: two reports, the report against the offer, the report against the
//   sweep that opens the item: one open item at most, and none beside a sent offer;
// - ERD section 15 rule 129: a report is written on a missing offer's item alone.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { createProgrammeWindows } from '../../apps/api/src/modules/booking/index.js';
import { openCompensationCase } from '../../apps/api/src/modules/moderation/index.js';
import { createNotificationWriter } from '../../apps/api/src/modules/notifications/index.js';
import { checkoutOrdersAmong } from '../../apps/api/src/modules/payments/index.js';
import { transactionsOver } from '../../apps/api/src/platform/db/transaction.repository.js';
import { addHours, addMinutes } from '../../packages/time/src/index.js';
import { acts, key, type One } from './programme-acts.js';
import { programmeWorld } from './programme-world.js';

const requested = process.env['IJAZAH_DB_SPECS'] === '1';
let world: Awaited<ReturnType<typeof programmeWorld>>;
let adminId: string;
/** The notifications whose push the sweep queued. */
const queued: string[] = [];

/** SRS §3.14: late after 24 hours, the item by itself after 7 days. */
const LATE = 24;
const QUIET = 7 * 24;
const REASON = 'لم يرد المعلم على الدعم';

beforeAll(async () => {
  if (!requested) return;
  world = await programmeWorld();
  adminId = await world.administrator();
}, 60_000);
afterAll(async () => {
  if (requested) await world.close();
}, 60_000);

/** A paid assessment on `track` that ended `hours` ago, with its students and teacher. */
async function assessed(hours: number, status: 'done' | 'student_no_show' = 'done'): Promise<One> {
  const { on, s } = await acts(world, () => adminId).pair(0);
  const id = await world.assessed(s, on, 'EG');
  const endsAt = new Date(addMinutes(new Date(), -hours * 60 - 5));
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

/** The sweep's step `inHours` from now. */
function step(one: One, inHours = 0) {
  const { database, settings } = world;
  return createProgrammeWindows({
    transactions: transactionsOver(database),
    settings,
    payee: { unverifiedInLiveMode: async () => false },
    deleteProgrammeCard: async () => undefined,
    orders: checkoutOrdersAmong,
    log: { info: () => undefined },
    clock: async () => new Date(addHours(new Date(), inHours)),
    offerNotices: createNotificationWriter({
      database,
      queue: {
        enqueue: async (notificationId) => {
          queued.push(notificationId);
        },
      },
      log: { info: () => undefined, warn: () => undefined, error: () => undefined } as never,
    }),
  }).step(one.id);
}

const report = ({ s, id }: One, who = s) =>
  world.as(who).programme.reportLateOffer({ enrollmentId: id, idempotencyKey: key() });

const offer = ({ on, id }: One) => world.offer(on, id);

const itemsOf = ({ id }: One) =>
  world.database.programmeRequest.findMany({
    where: { enrollmentId: id },
    orderBy: { createdAt: 'asc' },
    select: { id: true, kind: true, status: true, reportedAt: true, teacherUserId: true },
  });

/** What the teacher was told of the offer, oldest first. */
const toldOf = async ({ on, id }: One): Promise<string[]> => {
  const rows = await world.database.notification.findMany({
    where: { userId: on.who.userId },
    orderBy: { createdAt: 'asc' },
    select: { type: true, payload: true },
  });
  for (const { payload } of rows) expect(payload).toEqual({ enrollment_id: id });
  return rows.map(({ type }) => type);
};

const decide = (requestId: string, decision: 'approve' | 'extend') =>
  world.database.$transaction((tx) =>
    world.decisions.decide(tx as never, adminId, {
      requestId,
      decision,
      reason: REASON,
      idempotencyKey: key(),
    }),
  );

const casesOf = ({ id }: One) =>
  world.database.dispute.findMany({
    where: { enrollmentId: id, kind: 'compensation_case' },
    select: { reason: true, status: true },
  });

/** The cause a call was refused by, or `sent`. */
async function causeOf(call: Promise<unknown>): Promise<string> {
  try {
    await call;
    return 'sent';
  } catch (error: unknown) {
    const { message, cause } = error as Error & { cause?: { details?: { code: string }[] } };
    return cause?.details?.[0]?.code ?? (cause as { code?: string } | undefined)?.code ?? message;
  }
}

describe.skipIf(!requested)('the offer whose time is open (006:T079, SRS DEC-183)', () => {
  it('asks once as the assessment ends, reminds once when late, opens the item after the quiet days; the offer closes it', async () => {
    const one = await assessed(0);
    expect(await step(one)).toBe('offer_requested');
    expect(await step(one)).toBe('none');
    expect(await step(one, LATE - 1)).toBe('none');
    expect(await toldOf(one)).toEqual(['programme_offer_requested']);
    expect(await step(one, LATE)).toBe('offer_late');
    expect(await step(one, LATE)).toBe('none');
    expect(await step(one, QUIET - 1)).toBe('none');
    expect(await toldOf(one)).toEqual(['programme_offer_requested', 'programme_offer_late']);
    expect(await itemsOf(one)).toEqual([]);

    expect(await step(one, QUIET)).toBe('no_offer_raised');
    expect(await step(one, QUIET + 1)).toBe('none');
    expect(await itemsOf(one)).toMatchObject([
      { kind: 'no_offer', status: 'open', reportedAt: null },
    ]);
    // Each push went to the queue once, after its commit.
    const rows = await world.database.notification.findMany({
      where: { userId: one.on.who.userId },
      select: { id: true },
    });
    expect(queued.filter((sent) => rows.some(({ id }) => id === sent))).toHaveLength(2);

    await offer(one);
    expect(await itemsOf(one)).toMatchObject([{ kind: 'no_offer', status: 'withdrawn' }]);
  });

  it('owing both, sends the reminder alone', async () => {
    const one = await assessed(LATE + 1);
    expect(await step(one)).toBe('offer_late');
    expect(await step(one)).toBe('none');
    expect(await toldOf(one)).toEqual(['programme_offer_late']);
  });

  it('is taken long after it is late, with no item', async () => {
    const one = await assessed(100);
    await offer(one);
    const { state } = await world.database.programme.findUniqueOrThrow({
      where: { enrollmentId: one.id },
      select: { state: true },
    });
    expect(state).toBe('offered');
    expect(await itemsOf(one)).toEqual([]);
  });
});

describe.skipIf(!requested)('the student’s report (006:T079, SRS DEC-183)', () => {
  it('opens the item with its instant and tells the teacher at once; again, the same answer and nobody told', async () => {
    const one = await assessed(LATE + 1);
    const { reportedAt } = await report(one);
    expect(await itemsOf(one)).toEqual([
      {
        id: expect.any(String),
        kind: 'no_offer',
        status: 'open',
        reportedAt: new Date(reportedAt),
        teacherUserId: one.on.who.userId,
      },
    ]);
    expect(await toldOf(one)).toEqual(['programme_offer_late']);
    expect(await report(one)).toEqual({ reportedAt });
    // The sweep owes nothing more: the reminder went with the report.
    expect(await step(one)).toBe('none');
    expect(await step(one, QUIET)).toBe('none');
    expect(await itemsOf(one)).toHaveLength(1);
    expect(await toldOf(one)).toEqual(['programme_offer_late']);
    // What the student and the administrator read of it.
    const read = await world.as(one.s).programme.get({ enrollmentId: one.id });
    expect(read.offerReport?.reportedAt).toBe(reportedAt);
    expect(
      (await world.as(one.on.who).programme.get({ enrollmentId: one.id })).offerReport,
    ).toBeUndefined();
    const page = await world.database.$transaction((tx) =>
      world.adminReads.get(tx as never, one.id),
    );
    expect(page.requests).toEqual([
      expect.objectContaining({
        kind: 'no_offer',
        status: 'open',
        reportedAt,
        assessmentHeld: true,
        offerStillOpen: true,
        feeOnClose: 'returns',
      }),
    ]);
  });

  it('is written on the item the sweep opened, and the teacher is told again', async () => {
    const one = await assessed(QUIET + 1);
    expect(await step(one)).toBe('no_offer_raised');
    const { reportedAt } = await report(one);
    expect(await itemsOf(one)).toMatchObject([
      { kind: 'no_offer', status: 'open', reportedAt: new Date(reportedAt) },
    ]);
    expect(await toldOf(one)).toEqual(['programme_offer_late', 'programme_offer_late']);
  });

  it('is refused with its cause, nothing written and nobody told', async () => {
    const early = await assessed(LATE - 1);
    expect(await causeOf(report(early))).toBe('too_early');
    const late = await assessed(LATE + 1);
    expect(await causeOf(report(late, await world.student()))).toBe('NOT_FOUND');
    const waiting = await assessed(LATE + 1);
    await world.database.session.updateMany({
      where: { enrollmentId: waiting.id },
      data: { status: 'scheduled' },
    });
    expect(await causeOf(report(waiting))).toBe('assessment_not_delivered');
    const sent = await assessed(LATE + 1);
    await offer(sent);
    expect(await causeOf(report(sent))).toBe('not_awaiting_offer');
    for (const one of [early, late, waiting, sent]) {
      expect(await itemsOf(one)).toEqual([]);
      expect(await toldOf(one)).toEqual([]);
    }
  });
});

describe.skipIf(!requested)('the administrator’s decision on it (006:T079, SRS DEC-183)', () => {
  it.each([
    [
      'held: the fee’s return opens',
      'done',
      [{ reason: 'assessment_refund_request', status: 'open' }],
    ],
    ['missed by the student: the fee is kept', 'student_no_show', []],
  ] as const)('closes the request, the assessment %s', async (_name, status, cases) => {
    const one = await assessed(LATE + 1, status);
    await report(one);
    const [item] = await itemsOf(one);
    await decide(item!.id, 'approve');
    expect(await itemsOf(one)).toMatchObject([{ status: 'approved' }]);
    expect(
      await world.database.enrollment.findUniqueOrThrow({
        where: { id: one.id },
        select: { status: true, cancellationReason: true },
      }),
    ).toEqual({ status: 'cancelled', cancellationReason: 'assessment_refused' });
    expect(await casesOf(one)).toEqual(cases);
  });

  // The review of PR #187, 3: the panel says what the close then does.
  const feeOnCloseOf = async (one: One) => {
    const page = await world.database.$transaction((tx) =>
      world.adminReads.get(tx as never, one.id),
    );
    return page.requests[0]?.feeOnClose;
  };
  const sessionOf = ({ id }: One) =>
    world.database.session.findFirstOrThrow({ where: { enrollmentId: id }, select: { id: true } });

  it('opens no case for a fee refunded whole, and one for the rest of a fee refunded in part', async () => {
    for (const [refunded, fee, cases] of [
      [7_500, undefined, []],
      [2_500, 'returns', [{ reason: 'assessment_refund_request', status: 'open' }]],
    ] as const) {
      const one = await assessed(LATE + 1);
      const { id: paymentId } = await world.database.payment.findFirstOrThrow({
        where: { enrollmentId: one.id, kind: 'assessment' },
        select: { id: true },
      });
      await world.refunded(paymentId, refunded);
      await report(one);
      expect(await feeOnCloseOf(one)).toBe(fee);
      const [item] = await itemsOf(one);
      await decide(item!.id, 'approve');
      expect(await casesOf(one)).toEqual(cases);
    }
  });

  it('opens no second case beside the one the assessment not held was handed to', async () => {
    const one = await assessed(QUIET + 1);
    const { id: sessionId } = await sessionOf(one);
    await world.database.session.update({
      where: { id: sessionId },
      data: { status: 'teacher_no_show' },
    });
    const { caseId } = await world.database.$transaction((tx) =>
      openCompensationCase(tx as never, one.id, 'no_free_makeup_time'),
    );
    await world.database.sessionRemedy.create({
      data: {
        sessionId,
        kind: 'makeup',
        status: 'refund_case',
        caseId,
        offeredAt: new Date(addHours(new Date(), -2)),
        choiceClosesAt: new Date(addHours(new Date(), 70)),
        decidedAt: new Date(),
        snapshotAnswerWindowHours: 72,
        snapshotFirstSessionLeadHours: 24,
      },
    });
    expect(await step(one)).toBe('no_offer_raised');
    expect(await feeOnCloseOf(one)).toBe('asked_back');
    const [item] = await itemsOf(one);
    await decide(item!.id, 'approve');
    expect(await casesOf(one)).toEqual([{ reason: 'no_free_makeup_time', status: 'open' }]);
  });

  // The second review of PR #187, 1: the dispute's own ways are `late-offer-dispute.spec.ts`'s.
  it('is not closed while the assessment is under dispute', async () => {
    const one = await assessed(LATE + 1);
    await report(one);
    await world.database.session.update({
      where: { id: (await sessionOf(one)).id },
      data: { status: 'disputed', outcomeUnderDispute: 'student_no_show' },
    });
    expect(await feeOnCloseOf(one)).toBe('awaits_ruling');
    const [item] = await itemsOf(one);
    await expect(decide(item!.id, 'approve')).rejects.toMatchObject({
      details: [{ path: 'cause', code: 'dispute_open' }],
    });
    expect(await itemsOf(one)).toMatchObject([{ status: 'open' }]);
    expect(await casesOf(one)).toEqual([]);
  });

  it('waits longer: the student reports again once it is late again, on a new item', async () => {
    const one = await assessed(LATE + 1);
    await report(one);
    const [item] = await itemsOf(one);
    await decide(item!.id, 'extend');
    expect(await causeOf(report(one))).toBe('too_early');
    // The decision was yesterday's.
    await world.database.programmeRequest.update({
      where: { id: item!.id },
      data: { decidedAt: new Date(addHours(new Date(), -LATE - 1)) },
    });
    await report(one);
    expect(await itemsOf(one)).toMatchObject([
      { status: 'extended' },
      { status: 'open', reportedAt: expect.any(Date) },
    ]);
  });
});

describe.skipIf(!requested)('the report’s races (006:T079)', () => {
  const ROUNDS = [0, 1, 2, 3];

  it('two reports at once: one item, one push, one answer', async () => {
    for (const _round of ROUNDS) {
      const one = await assessed(LATE + 1);
      const [first, second] = await Promise.all([report(one), report(one)]);
      expect(second).toEqual(first);
      expect(await itemsOf(one)).toHaveLength(1);
      expect(await toldOf(one)).toEqual(['programme_offer_late']);
    }
  }, 60_000);

  it('the report against the offer: the offer is sent and no item stays open', async () => {
    for (const round of ROUNDS) {
      const one = await assessed(LATE + 1);
      const both = [() => causeOf(report(one)), () => causeOf(offer(one))];
      const answers = await Promise.all((round % 2 ? both.toReversed() : both).map((act) => act()));
      const [reported, sent] = round % 2 ? answers.toReversed() : answers;
      expect(sent).toBe('sent');
      expect(['sent', 'not_awaiting_offer']).toContain(reported);
      expect(await itemsOf(one)).toEqual(
        reported === 'sent' ? [expect.objectContaining({ status: 'withdrawn' })] : [],
      );
    }
  }, 60_000);

  it('the report against the sweep that opens the item: one open item, and it holds the report', async () => {
    for (const round of ROUNDS) {
      const one = await assessed(QUIET + 1);
      const both = [() => report(one), () => step(one)];
      await Promise.all((round % 2 ? both.toReversed() : both).map((act) => act()));
      expect(await itemsOf(one)).toMatchObject([
        { kind: 'no_offer', status: 'open', reportedAt: expect.any(Date) },
      ]);
    }
  }, 60_000);
});

describe.skipIf(!requested)('ERD section 15 rule 129', () => {
  it('refuses a report on any other kind of item', async () => {
    const one = await assessed(1);
    await expect(
      world.database.programmeRequest.create({
        data: {
          enrollmentId: one.id,
          teacherUserId: one.on.who.userId,
          kind: 'pay_blocked',
          status: 'open',
          reportedAt: new Date(),
        },
      }),
    ).rejects.toThrow(/programme_requests_reported_check/);
  });
});
