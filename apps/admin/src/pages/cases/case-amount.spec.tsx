// 003:T110 (ADR 0025 D4, SRS DEC-85, DEC-86; the note under T110): a case's page draws the amount
// its cause gives, from payments' `payments.caseAmount`, with each part in its words, in both
// languages: an ijazah dropout's 10,000 EGP as 5,250 held + 3,000 the platform's part + 1,750
// released; a recitation dropout's refund and release; the refunds already recorded beside it
// (Q-C1 (a)). A case the read gives no amount draws nothing, and a complaint is never asked. No
// button moves money (DEC-82).
// 003:T124 (SRS DEC-91, FR-ADMIN-5, FR-AUTH-11; ADR 0018 D5; Q-7, Q-7a (a), Q-7b (a)): a close on the
// student's ban or a confirmed fault (`student_fault_close`) shows no refund: of 8 sessions of 1,000
// EGP, 3 delivered, 1 missed by the student, 1 by the teacher and 3 cancelled by the close, the 125
// owed to the student, the 375 the administration's decision (refunded only if it decides so), and
// the 350 released to the teacher at a 70 % share; never the «refund» label.
import { piasters } from '@ijazah/money';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { setLocale, translate } from '../../i18n';
import { formatPounds } from '../../lib/format';
import { inBothLocales, mutation, query, refusal, renderApp } from '../../test/app-harness';

afterEach(() => setLocale('ar'));

const id = (n: number) => `0193a6f0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const ENROLLMENT = id(901);
const CASE = id(11);
const COMPLAINT = id(12);
const ADMIN = id(99);
const EGP = (pounds: number) => pounds * 100;

const enrollment = {
  enrollmentId: ENROLLMENT,
  student: { userId: id(51), displayName: 'عبد الله حسن', deleted: false },
  teacher: { userId: id(52), displayName: 'Sara Adel', deleted: false },
  status: 'cancelled',
  track: 'ijazah_track',
  teacherNoShows: 0,
  repeatedAbsence: false,
};

const caseDetail = (caseId: string, kind: string, reason?: string) => ({
  case: {
    caseId,
    kind,
    enrollmentId: ENROLLMENT,
    ...(reason === undefined ? {} : { reason }),
    status: 'open',
    openedAt: '2026-11-10T09:00:00.000Z',
  },
  ...(kind === 'absence_complaint'
    ? { complaint: { reason: 'غاب المعلم مرارًا', raisedAt: '2026-11-08T09:00:00.000Z' } }
    : {}),
  enrollment,
  covers: [],
  paymentsLink: { enrollmentId: ENROLLMENT },
});

const IJAZAH = {
  cause: 'ijazah_dropout',
  total_piasters: EGP(10_000),
  held_piasters: EGP(5_250),
  platformPart_piasters: EGP(3_000),
  released_piasters: EGP(1_750),
  refunded_piasters: EGP(0),
};

const RECITATION = {
  cause: 'recitation_dropout',
  refund_piasters: EGP(5_000),
  release_piasters: EGP(3_500),
  refunded_piasters: EGP(1_000),
};

/** 003:T124's example: 125 owed, 375 the administration's decision, 350 to the teacher. */
const FAULT = {
  cause: 'student_fault_close',
  owed_piasters: EGP(125),
  decision_piasters: EGP(375),
  release_piasters: EGP(350),
  refunded_piasters: EGP(0),
};

function fakeApi(answer: unknown, reason = 'teacher_ended') {
  const api = {
    cases: {
      list: query(),
      get: query(),
      resolve: mutation(),
      dismiss: mutation(),
      decideComplaint: mutation(),
      openManual: mutation(),
    },
    payments: { caseAmount: query() },
    disputes: { heldFiles: query(), heldFileLink: mutation() },
    home: { summary: query() },
    auth: { me: query() },
  };
  api.cases.list.query.mockResolvedValue({ items: [] });
  api.cases.get.query.mockImplementation(async (input) =>
    (input as { caseId: string }).caseId === COMPLAINT
      ? caseDetail(COMPLAINT, 'absence_complaint')
      : caseDetail(CASE, 'compensation_case', reason),
  );
  api.payments.caseAmount.query.mockResolvedValue(answer);
  api.home.summary.query.mockResolvedValue({
    queues: {
      applications: { open: 0, waitingOnApplicant: 0 },
      credentials: { open: 0, addedSubjects: 0 },
    },
    latestActions: [],
  });
  api.auth.me.query.mockResolvedValue({ adminId: ADMIN, displayName: 'سارة عادل', email: 'a@b.c' });
  return api;
}

const verified = { token: 't', step: 'verified' } as const;

function open(api: ReturnType<typeof fakeApi>, caseId = CASE) {
  return { view: renderApp({ at: `/cases?case=${caseId}`, session: verified, api }).view, api };
}

/** Each part's label beside its amount, in the section's key–value list. */
function expectPart(section: HTMLElement, label: string, amount: string) {
  const row = within(section).getByText(label).closest('div, li, tr, dl') as HTMLElement;
  expect(within(row).getByText(amount)).toBeTruthy();
}

describe('the case’s amount (003:T110)', () => {
  it('draws an ijazah dropout’s 10,000 as 5,250 held + 3,000 the platform’s part + 1,750 released', async () => {
    const api = fakeApi({ amount: IJAZAH });
    await inBothLocales(
      () => open(api),
      async (t, locale) => {
        const section = await screen.findByRole('region', {
          name: t('admin.money.caseAmount.title'),
        });
        const pounds = (value: number) => formatPounds(piasters(value), locale);
        expect(
          within(section).getByText(t('admin.money.caseAmount.cause.ijazahDropout')),
        ).toBeTruthy();
        expectPart(section, t('admin.money.caseAmount.total'), pounds(EGP(10_000)));
        expectPart(section, t('admin.money.caseAmount.held'), pounds(EGP(5_250)));
        expectPart(section, t('admin.money.caseAmount.platformPart'), pounds(EGP(3_000)));
        expectPart(section, t('admin.money.caseAmount.released'), pounds(EGP(1_750)));
        expectPart(section, t('admin.money.caseAmount.refundedSoFar'), pounds(EGP(0)));
        expect(within(section).getByText(t('admin.money.caseAmount.note'))).toBeTruthy();
        expect(within(section).queryAllByRole('button')).toEqual([]);
      },
    );
    expect(api.payments.caseAmount.query).toHaveBeenCalledWith({ caseId: CASE });
  });

  it('draws a recitation dropout’s refund and release, the refunds already recorded beside them', async () => {
    const api = fakeApi({ amount: RECITATION });
    await inBothLocales(
      () => open(api),
      async (t, locale) => {
        const section = await screen.findByRole('region', {
          name: t('admin.money.caseAmount.title'),
        });
        const pounds = (value: number) => formatPounds(piasters(value), locale);
        expect(
          within(section).getByText(t('admin.money.caseAmount.cause.recitationDropout')),
        ).toBeTruthy();
        expectPart(section, t('admin.money.caseAmount.refund'), pounds(EGP(5_000)));
        expectPart(section, t('admin.money.caseAmount.release'), pounds(EGP(3_500)));
        expectPart(section, t('admin.money.caseAmount.refundedSoFar'), pounds(EGP(1_000)));
      },
    );
  });

  it('006:T082: before the rest was paid, says the assessment’s fee goes back whole', async () => {
    const api = fakeApi({
      amount: {
        ...RECITATION,
        assessmentOnly: true,
        refund_piasters: EGP(500),
        release_piasters: 0,
      },
    });
    await inBothLocales(
      () => open(api),
      async (t, locale) => {
        const section = await screen.findByRole('region', {
          name: t('admin.money.caseAmount.title'),
        });
        expect(
          within(section).getByText(t('admin.money.caseAmount.cause.assessmentDropout')),
        ).toBeTruthy();
        expect(
          within(section).queryByText(t('admin.money.caseAmount.cause.recitationDropout')),
        ).toBeNull();
        const back = formatPounds(piasters(EGP(500)), locale);
        expectPart(section, t('admin.money.caseAmount.refund'), back);
      },
    );
  });

  // 006:T082 the objection; PR #189's first review, Minor 2: the review queue.
  const WAITS = [
    ['nothing', {}],
    ['an objection for its ruling', { awaitsRuling: true }],
    ['a session in the review queue', { awaitsReview: true }],
    ['both', { awaitsRuling: true, awaitsReview: true }],
  ] as const;

  it.each(WAITS)('says beside the amount what it waits for: %s', async (_what, waits) => {
    const api = fakeApi({ amount: RECITATION, ...waits });
    await inBothLocales(
      () => open(api),
      async (t) => {
        const section = await screen.findByRole('region', {
          name: t('admin.money.caseAmount.title'),
        });
        for (const line of ['awaitsRuling', 'awaitsReview'] as const) {
          const said = within(section).queryByText(t(`admin.money.caseAmount.${line}`));
          expect(said !== null).toBe(line in waits);
        }
      },
    );
  });

  // PR #188's fourth review, Minor 2: the fee's case shows no amount, and said nothing of the objection.
  it.each(WAITS.slice(1))(
    'says on a case with no amount to settle it before the fee is refunded: %s',
    async (_what, waits) => {
      const api = fakeApi(waits, 'assessment_refund_request');
      await inBothLocales(
        () => open(api),
        async (t) => {
          const first = 'awaitsRuling' in waits ? 'feeAwaitsRuling' : 'feeAwaitsReview';
          expect(await screen.findByText(t(`admin.money.caseAmount.${first}`))).toBeTruthy();
          const review = screen.queryByText(t('admin.money.caseAmount.feeAwaitsReview'));
          expect(review !== null).toBe('awaitsReview' in waits);
          for (const none of ['title', 'awaitsRuling', 'awaitsReview'] as const) {
            expect(screen.queryByText(t(`admin.money.caseAmount.${none}`))).toBeNull();
          }
        },
      );
    },
  );

  // PR #189's first review, Minor 1: refunded before by the administration's own decision, the
  // difference may be nothing or below it (DEC-91). Its second review, Minor 1: nor is one session's
  // price always what is left; it may be refunded already, ruled back, or two sessions' price.
  it('on a close for the student’s fault, asks for what is left of the due and names no difference', async () => {
    const api = fakeApi(
      {
        amount: {
          cause: 'student_fault_close',
          owed_piasters: 10_625,
          decision_piasters: EGP(500),
          release_piasters: 0,
          refunded_piasters: 31_875,
        },
      },
      'ruling_after_close',
    );
    await inBothLocales(
      () => open(api),
      async (t) => {
        const section = await screen.findByRole('region', {
          name: t('admin.money.caseAmount.title'),
        });
        const said = within(section);
        expect(said.getByText(t('admin.money.caseAmount.afterCloseFault'))).toBeTruthy();
        expect(said.queryByText(t('admin.money.caseAmount.afterClose'))).toBeNull();
        expect(t('admin.money.caseAmount.afterCloseFault')).not.toMatch(
          /ثمن|الفرق|price|difference/u,
        );
      },
    );
  });

  it.each([
    ['ruling_after_close', true],
    ['teacher_ended', false],
  ])(
    '006:T084: a %s case says that an outcome was settled after the first one closed: %s',
    async (reason, said) => {
      const api = fakeApi({ amount: RECITATION }, reason);
      await inBothLocales(
        () => open(api),
        async (t) => {
          const section = await screen.findByRole('region', {
            name: t('admin.money.caseAmount.title'),
          });
          const line = within(section).queryByText(t('admin.money.caseAmount.afterClose'));
          expect(line !== null).toBe(said);
          expect(
            within(section).queryByText(t('admin.money.caseAmount.afterCloseFault')),
          ).toBeNull();
          if (said) {
            expect(
              screen.getAllByText(t('admin.cases.reason.rulingAfterClose')).length,
            ).toBeTruthy();
            // The second review, Minor 2: a review can open it where nothing grew.
            expect(line?.textContent).toMatch(/^(?:(?!فزاد|too|grew).)*(?:إن كان|If the student)/u);
          }
        },
      );
    },
  );

  it('draws nothing for a case the read gives no amount', async () => {
    const api = fakeApi({}, 'gender_correction');
    await inBothLocales(
      () => open(api),
      async (t) => {
        await screen.findByText(t('admin.cases.detail.enrollmentTitle'));
        await waitFor(() => expect(api.payments.caseAmount.query).toHaveBeenCalled());
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(screen.queryByText(t('admin.money.caseAmount.title'))).toBeNull();
      },
    );
  });

  it('never asks for a complaint’s amount', async () => {
    const api = fakeApi({ amount: RECITATION });
    await inBothLocales(
      () => open(api, COMPLAINT),
      async (t) => {
        await screen.findByText(t('admin.cases.detail.complaintTitle'));
        await new Promise((resolve) => setTimeout(resolve, 20));
        expect(screen.queryByText(t('admin.money.caseAmount.title'))).toBeNull();
      },
    );
    expect(api.payments.caseAmount.query).not.toHaveBeenCalled();
  });
});

// L7-5 of the third review: an amount still on its way, or a read that failed, looked like a case that
// owes nothing, and the case could be closed. Now the section says which, a failure is tried again
// from it, and the case is neither resolved nor dismissed before its amount is read.
describe('an amount not read yet (L7-5)', () => {
  const closing = (name: 'resolve' | 'dismiss') =>
    screen.getByRole('button', { name: translate('ar', `admin.cases.action.${name}`) });
  const held = () => (['resolve', 'dismiss'] as const).map((name) => closing(name));

  it('says that it is being read, and holds both closings until it is', async () => {
    const api = fakeApi({ amount: RECITATION });
    let answer: (value: unknown) => void = () => undefined;
    api.payments.caseAmount.query.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      }),
    );
    open(api);
    const section = await screen.findByRole('region', {
      name: translate('ar', 'admin.money.caseAmount.title'),
    });
    expect(
      within(section).getByText(translate('ar', 'admin.money.caseAmount.loading')),
    ).toBeTruthy();
    for (const button of held()) expect(button).toHaveProperty('disabled', true);
    answer({ amount: RECITATION });
    await waitFor(() => {
      for (const button of held()) expect(button).toHaveProperty('disabled', false);
    });
    expect(screen.queryByText(translate('ar', 'admin.money.caseAmount.loading'))).toBeNull();
  });

  it('says a failed read, in both languages, holds the closings, and reads again on the press', async () => {
    let api = fakeApi({ amount: RECITATION });
    await inBothLocales(
      () => {
        api = fakeApi({ amount: RECITATION });
        api.payments.caseAmount.query.mockRejectedValueOnce(refusal('INTERNAL_SERVER_ERROR'));
        return open(api);
      },
      async (t) => {
        expect(await screen.findByText(t('admin.money.caseAmount.failed'))).toBeTruthy();
        const dismiss = screen.getByRole('button', { name: t('admin.cases.action.dismiss') });
        expect(dismiss).toHaveProperty('disabled', true);
        fireEvent.click(screen.getByRole('button', { name: t('admin.common.action.retry') }));
        expect(await screen.findByText(t('admin.money.caseAmount.refund'))).toBeTruthy();
        expect(screen.queryByText(t('admin.money.caseAmount.failed'))).toBeNull();
        expect(dismiss).toHaveProperty('disabled', false);
        expect(api.payments.caseAmount.query).toHaveBeenCalledTimes(2);
      },
    );
  });

  it('never holds a complaint’s decision, whose amount is never asked for', async () => {
    const api = fakeApi({}, 'teacher_ended');
    open(api, COMPLAINT);
    expect(
      await screen.findByRole('button', { name: translate('ar', 'admin.cases.action.decide') }),
    ).toHaveProperty('disabled', false);
    expect(api.payments.caseAmount.query).not.toHaveBeenCalled();
  });
});

// L7-4: the side list counted a case that was just closed until the panel was reloaded.
describe('the side list’s count after a closing (L7-4)', () => {
  it('goes with the last open case', async () => {
    const api = fakeApi({ amount: RECITATION });
    let open_ = 1;
    const queue = (count: number) => ({
      open: count,
      oldestAt: count === 0 ? null : '2026-12-20T09:00:00Z',
    });
    api.home.summary.query.mockImplementation(async () => ({
      queues: {
        applications: { open: 0, waitingOnApplicant: 0 },
        credentials: { open: 0, addedSubjects: 0 },
      },
      waiting: {
        cases: queue(open_),
        disputes: queue(0),
        reviews: queue(0),
        reports: queue(0),
        genderFlags: queue(0),
        ijazahRequests: queue(0),
        programmes: queue(0),
        payouts: queue(0),
      },
      latestActions: [],
    }));
    api.cases.dismiss.mutate.mockImplementation(async () => {
      open_ = 0;
      return { caseId: CASE, status: 'dismissed' };
    });
    open(api);
    const cases = () =>
      screen.getByRole('link', { name: new RegExp(translate('ar', 'admin.nav.items.cases')) });
    await waitFor(() => expect(cases().textContent).toContain('1'));
    const name = translate('ar', 'admin.cases.action.dismiss');
    const dismiss = await screen.findByRole('button', { name });
    await waitFor(() => expect(dismiss).toHaveProperty('disabled', false));
    fireEvent.click(dismiss);
    const heading = await screen.findByRole('heading', {
      level: 2,
      name: translate('ar', 'admin.cases.close.dismiss.title'),
    });
    const dialog = within(heading.closest('section.dialog') as HTMLElement);
    fireEvent.change(dialog.getByLabelText(translate('ar', 'admin.cases.close.noteLabel')), {
      target: { value: 'تم' },
    });
    fireEvent.click(dialog.getByRole('button', { name }));
    await waitFor(() => expect(cases().textContent).not.toContain('1'));
  });
});

describe('a close on the student’s ban or confirmed fault (003:T124, DEC-91)', () => {
  it.each(['student_banned', 'student_fault_confirmed'])(
    'draws a %s close as 125 owed + 375 the administration’s decision + 350 to the teacher, with the decision’s note',
    async (reason) => {
      const api = fakeApi({ amount: FAULT }, reason);
      await inBothLocales(
        () => open(api),
        async (t, locale) => {
          const section = await screen.findByRole('region', {
            name: t('admin.money.caseAmount.title'),
          });
          const pounds = (value: number) => formatPounds(piasters(value), locale);
          expect(
            within(section).getByText(t('admin.money.caseAmount.cause.studentFaultClose')),
          ).toBeTruthy();
          expectPart(section, t('admin.money.caseAmount.owed'), pounds(EGP(125)));
          expectPart(section, t('admin.money.caseAmount.decision'), pounds(EGP(375)));
          expectPart(section, t('admin.money.caseAmount.release'), pounds(EGP(350)));
          expectPart(section, t('admin.money.caseAmount.refundedSoFar'), pounds(EGP(0)));
          expect(within(section).getByText(t('admin.money.caseAmount.decisionNote'))).toBeTruthy();
          expect(within(section).queryAllByRole('button')).toEqual([]);
        },
      );
    },
  );

  it('shows no «refund» for this cause: no part is labelled as refunded to the student', async () => {
    const api = fakeApi({ amount: FAULT }, 'student_banned');
    await inBothLocales(
      () => open(api),
      async (t) => {
        const section = await screen.findByRole('region', {
          name: t('admin.money.caseAmount.title'),
        });
        expect(within(section).queryByText(t('admin.money.caseAmount.refund'))).toBeNull();
        expect(within(section).queryByText(t('admin.money.caseAmount.total'))).toBeNull();
      },
    );
  });

  // PR #151's review, round 1, nit 5: the Arabic cause line no longer says «nothing is refunded»
  // and then names a refund; it says only what was owed before the close is refunded automatically.
  it('says in Arabic that only what was owed to the student before the close is refunded automatically', async () => {
    open(fakeApi({ amount: FAULT }, 'student_banned'));
    const section = await screen.findByRole('region', {
      name: translate('ar', 'admin.money.caseAmount.title'),
    });
    expect(
      within(section).getByText(
        /^إغلاق بحظر الطالب أو بثبوت خطئه: لا يُرد تلقائيًا إلا ما استُحق للطالب قبل الإغلاق؛ /u,
      ),
    ).toBeTruthy();
  });
});

// 003:T125 (SRS DEC-104, DEC-96; Q-3 (a)): an end by the administration (the student's stop, a
// student's deletion by an administrator, a gender correction) draws its own cause, «أنهت الإدارة
// الباقة», with the refund of what was not taken and the teacher's release; a student's deletion is
// a case of its own reason, `account_deleted`, in words. Written before the words, run red first.
describe('an end by the administration (003:T125, DEC-104)', () => {
  const DIRECT = {
    cause: 'direct_end',
    refund_piasters: EGP(6_000),
    release_piasters: EGP(2_800),
    refunded_piasters: EGP(0),
  };

  it('draws a student’s deletion’s case: its reason, the cause, 6,000 refunded and 2,800 released', async () => {
    const api = fakeApi({ amount: DIRECT }, 'account_deleted');
    await inBothLocales(
      () => open(api),
      async (t, locale) => {
        const section = await screen.findByRole('region', {
          name: t('admin.money.caseAmount.title'),
        });
        const pounds = (value: number) => formatPounds(piasters(value), locale);
        expect(within(section).getByText(t('admin.money.caseAmount.cause.directEnd'))).toBeTruthy();
        expectPart(section, t('admin.money.caseAmount.refund'), pounds(EGP(6_000)));
        expectPart(section, t('admin.money.caseAmount.release'), pounds(EGP(2_800)));
        expect(screen.getAllByText(t('admin.cases.reason.accountDeleted')).length).toBeGreaterThan(
          0,
        );
      },
    );
  });

  it('names the end in Arabic «أنهت الإدارة الباقة», never a complaint', () => {
    const words = translate('ar', 'admin.money.caseAmount.cause.directEnd');
    expect(words).toContain('أنهت الإدارة الباقة');
    expect(words).not.toContain('شكوى');
  });
});

// 006:T065 (FR-813, FR-814, FR-816, FR-817): an order in another currency: what the student is owed in
// their currency beside its pounds, the instalment fee in it, the administration's addition apart, and
// the pounds not recorded said to be awaited, never 0.
describe('006:T065 a case’s amount in the order’s currency', () => {
  const sar = (halalas: number) => ({ currency: 'SAR', amount_minor: halalas });
  const bare = (text: string | null) => (text ?? '').replace(/[\u2066-\u2069]/g, '');
  const section = (t: (key: 'admin.money.caseAmount.title') => string) =>
    screen.findByRole('region', { name: t('admin.money.caseAmount.title') });
  const valueOf = (within_: HTMLElement, label: string) =>
    bare(
      within(within_).getByText(label).closest('.kv__item')?.querySelector('dd')?.textContent ??
        null,
    );

  // 006:T080 (SRS DEC-186).
  it('an ijazah dropout names the fee of an earlier assessment the package carried, refunded besides', async () => {
    const api = fakeApi({
      amount: { ...IJAZAH, earlierAssessment: sar(3_750), earlierAssessment_piasters: EGP(500) },
    });
    await inBothLocales(
      () => open(api),
      async (t, locale) => {
        const part = await section(t);
        expect(valueOf(part, t('admin.money.caseAmount.earlierAssessment'))).toBe(
          `37.50 ${t('admin.pricing.currencyNames.SAR')} · ${bare(formatPounds(piasters(EGP(500)), locale))}`,
        );
      },
    );
  });

  it('an ijazah dropout: the total and the refund in both currencies, the fee, the addition paid and stopped', async () => {
    const api = fakeApi({
      amount: {
        ...IJAZAH,
        total: sar(75_000),
        instalmentFee: sar(1_800),
        refunded: sar(7_500),
        refunded_piasters: EGP(1_000),
        additionReleased_piasters: EGP(90),
        additionStopped_piasters: EGP(270),
      },
    });
    await inBothLocales(
      () => open(api),
      async (t, locale) => {
        const part = await section(t);
        const egp = (pounds: number) => bare(formatPounds(piasters(EGP(pounds)), locale));
        const own = (amount: string) => `${amount} ${t('admin.pricing.currencyNames.SAR')}`;
        expect(valueOf(part, t('admin.money.caseAmount.total'))).toBe(
          `${own('750.00')} · ${egp(10_000)}`,
        );
        expect(valueOf(part, t('admin.money.caseAmount.instalmentFee'))).toBe(own('18.00'));
        expect(valueOf(part, t('admin.money.caseAmount.refundedSoFar'))).toBe(
          `${own('75.00')} · ${egp(1_000)}`,
        );
        expect(valueOf(part, t('admin.money.caseAmount.additionReleased'))).toBe(egp(90));
        expect(valueOf(part, t('admin.money.caseAmount.additionStopped'))).toBe(egp(270));
      },
    );
  });

  it('a close on the student’s fault: what is owed and the decision in both, the addition in the release', async () => {
    open(
      fakeApi({
        amount: {
          ...FAULT,
          owed: sar(950),
          decision: sar(2_850),
          releaseAddition_piasters: EGP(50),
        },
      }),
    );
    const part = await section((key) => translate('ar', key));
    const value = (key: 'owed' | 'decision' | 'releaseAddition') =>
      valueOf(part, translate('ar', `admin.money.caseAmount.${key}`));
    expect(value('owed')).toContain('9.50');
    expect(value('decision')).toContain('28.50');
    expect(value('releaseAddition')).toBe(bare(formatPounds(piasters(EGP(50)), 'ar')));
  });

  it('pounds not recorded are awaited, never 0; the refund is known in its currency, and a link leads to the record', async () => {
    open(
      fakeApi({
        amount: {
          cause: 'recitation_dropout',
          refund: sar(3_800),
          refund_piasters: 0,
          release_piasters: 0,
          refunded_piasters: 0,
          egpAwaited: true,
        },
      }),
    );
    const part = await section((key) => translate('ar', key));
    const awaited = translate('ar', 'admin.money.caseAmount.awaited');
    expect(valueOf(part, translate('ar', 'admin.money.caseAmount.refund'))).toBe(
      `38.00 ${translate('ar', 'admin.pricing.currencyNames.SAR')} · ${awaited}`,
    );
    expect(valueOf(part, translate('ar', 'admin.money.caseAmount.release'))).toBe(awaited);
    // Nothing was refunded: no order's pounds are missing from a refund there was none of.
    expect(valueOf(part, translate('ar', 'admin.money.caseAmount.refundedSoFar'))).toBe(
      bare(formatPounds(piasters(0), 'ar')),
    );
    expect(
      within(part)
        .getByRole('link', { name: translate('ar', 'admin.money.caseAmount.awaitedLink') })
        .getAttribute('href'),
    ).toBe(`/payments?enrollment=${ENROLLMENT}`);
  });
});
