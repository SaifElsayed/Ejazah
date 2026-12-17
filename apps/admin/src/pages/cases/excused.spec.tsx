// 006:T032 (B-FA; SRS DEC-120, FR-762; the owner's «ب» and his (b) of 2026-12-01): «صرف بعذر» on a
// recitation teacher's dropout, from the case's page. A case whose amount answers this package's cap
// (`excusableCap_piasters`, lane x's Q-a3: present only where `payouts.addExcused` would admit an
// add, on a recitation dropout or an end that covered one) offers it; no other case does, nor one
// whose amount answers no cap. Its dialog states this package's cap now and, before anything is
// sent, that the teacher who withdraws is paid nothing, that one excused release per package may be added up to the cap (his
// share of the sessions taken), the worked example (4 × 200, fee 300, 2 taken: 385.00) and that
// nothing is paid until it is executed in Paymob. It asks for the amount in pounds (sent in whole
// piasters) and a reason, both mandatory, and sends `payouts.addExcused` once with a key. Each
// refusal in its own words: `not_recitation`, `not_teacher_dropout`, `above_cap`, `excused_live`,
// `amount_invalid`, and NOT_FOUND.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { piasters } from '@ijazah/money';

import { type MessageKey, setLocale, translate } from '../../i18n';
import { formatPounds } from '../../lib/format';
import {
  currentPath,
  inBothLocales,
  mutation,
  query,
  refusal,
  renderApp,
} from '../../test/app-harness';

afterEach(() => setLocale('ar'));

const ar = (key: MessageKey, values?: Record<string, string | number>) =>
  translate('ar', key, values);

const id = (n: number) => `0193a6f0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const ENROLLMENT = id(901);
const CASE = id(11);
const ADMIN = id(99);
const TEACHER = 'Sara Adel';

const enrollment = {
  enrollmentId: ENROLLMENT,
  student: { userId: id(51), displayName: 'عبد الله حسن', deleted: false },
  teacher: { userId: id(52), displayName: TEACHER, deleted: false },
  status: 'cancelled',
  track: 'recitation',
  teacherNoShows: 0,
  repeatedAbsence: false,
};

/** This package's cap now: 4 × 200, fee 300 (share 210), 2 taken: 210 + 2 × 87.50 (the batch's example). */
const CAP_PIASTERS = 38_500;

const RECITATION = {
  cause: 'recitation_dropout',
  refund_piasters: 122_500,
  release_piasters: 0,
  refunded_piasters: 0,
  excusableCap_piasters: CAP_PIASTERS,
};

/** A recitation dropout's amount where no add would be admitted (one live, or nothing taken). */
const { excusableCap_piasters: _cap, ...RECITATION_NO_CAP } = RECITATION;

/** An end by the administration that covered a teacher's dropout (a covered suspension). */
const DIRECT_END = {
  cause: 'direct_end',
  refund_piasters: 122_500,
  release_piasters: 0,
  refunded_piasters: 0,
  excusableCap_piasters: CAP_PIASTERS,
};

const IJAZAH = {
  cause: 'ijazah_dropout',
  total_piasters: 1_000_000,
  held_piasters: 525_000,
  platformPart_piasters: 300_000,
  released_piasters: 175_000,
  refunded_piasters: 0,
};

function fakeApi(amount: unknown = RECITATION) {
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
    payouts: { addExcused: mutation() },
    disputes: { heldFiles: query(), heldFileLink: mutation() },
    home: { summary: query() },
    auth: { me: query() },
  };
  api.cases.list.query.mockResolvedValue({ items: [] });
  api.cases.get.query.mockResolvedValue({
    case: {
      caseId: CASE,
      kind: 'compensation_case',
      enrollmentId: ENROLLMENT,
      reason: 'teacher_ended',
      status: 'open',
      openedAt: '2026-11-10T09:00:00.000Z',
    },
    enrollment,
    covers: [],
    paymentsLink: { enrollmentId: ENROLLMENT },
  });
  api.payments.caseAmount.query.mockResolvedValue({ amount });
  api.payouts.addExcused.mutate.mockResolvedValue(undefined);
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

function open(api = fakeApi()) {
  const { view } = renderApp({ at: `/cases?case=${CASE}`, session: verified, api });
  return { view, api };
}

type Within = ReturnType<typeof within>;
type Translate = (key: MessageKey, values?: Record<string, string | number>) => string;

async function openedDialog(t: Translate = ar): Promise<Within> {
  fireEvent.click(
    await screen.findByRole('button', { name: t('admin.money.payouts.excuse.action') }),
  );
  return within(await screen.findByRole('dialog'));
}

const write = (dialog: Within, label: MessageKey, value: string) =>
  fireEvent.change(dialog.getByLabelText(ar(label)), { target: { value } });

const confirmOf = (dialog: Within) =>
  dialog.getByRole('button', { name: ar('admin.money.payouts.excuse.confirm') });

describe('«صرف بعذر» on the case page (006:T032, FR-762)', () => {
  it('is offered on a recitation dropout’s case', async () => {
    open();
    expect(
      await screen.findByRole('button', { name: ar('admin.money.payouts.excuse.action') }),
    ).toBeTruthy();
  });

  it('is offered on an end that covered a teacher’s dropout, where the server answers its cap', async () => {
    open(fakeApi(DIRECT_END));
    expect(
      await screen.findByRole('button', { name: ar('admin.money.payouts.excuse.action') }),
    ).toBeTruthy();
  });

  it('is not offered on a recitation dropout whose amount answers no cap', async () => {
    open(fakeApi(RECITATION_NO_CAP));
    await screen.findByText(ar('admin.money.caseAmount.cause.recitationDropout'));
    expect(
      screen.queryByRole('button', { name: ar('admin.money.payouts.excuse.action') }),
    ).toBeNull();
  });

  it('is offered on no other cause', async () => {
    open(fakeApi(IJAZAH));
    await screen.findByText(ar('admin.money.caseAmount.cause.ijazahDropout'));
    expect(
      screen.queryByRole('button', { name: ar('admin.money.payouts.excuse.action') }),
    ).toBeNull();
  });

  it('states this package’s cap, the rule and that nothing is paid until Paymob, in both languages', async () => {
    await inBothLocales(
      () => open(),
      async (t, locale) => {
        const dialog = await openedDialog(t);
        expect(
          screen.getByRole('heading', {
            name: t('admin.money.payouts.excuse.title', { teacher: TEACHER }),
          }),
        ).toBeTruthy();
        for (const key of [
          'admin.money.payouts.excuse.effect',
          'admin.money.payouts.excuse.paymob',
          'admin.money.payouts.excuse.footer',
        ] as const) {
          expect(dialog.getByText(t(key))).toBeTruthy();
        }
        expect(
          dialog.getByText(
            t('admin.money.payouts.excuse.cap', {
              cap: formatPounds(piasters(CAP_PIASTERS), locale),
            }),
          ),
        ).toBeTruthy();
        fireEvent.click(
          dialog.getByRole('button', { name: t('admin.dialogs.confirm.common.cancel') }),
        );
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      },
    );
  });

  // 003:T147 (SRS DEC-160): this package's own figures, beside the button and in the dialog.
  it('writes the lessons counted, the cap and what of it the platform pays, in both languages', async () => {
    const discounted = {
      ...RECITATION,
      excusableAddition_piasters: 19_250,
      excusableSessions: 3,
    };
    await inBothLocales(
      () => open(fakeApi(discounted)),
      async (t, locale) => {
        const pounds = (amount: number) => formatPounds(piasters(amount), locale);
        const lines = [
          t('admin.money.payouts.excuse.cap', { cap: pounds(CAP_PIASTERS) }),
          t('admin.money.payouts.excuse.basis', { count: 3 }),
          t('admin.money.payouts.excuse.difference', {
            share: pounds(19_250),
            addition: pounds(19_250),
          }),
        ];
        const amount = within(
          await screen.findByRole('region', { name: t('admin.money.caseAmount.title') }),
        );
        for (const line of lines) expect(await amount.findByText(line)).toBeTruthy();
        const dialog = await openedDialog(t);
        for (const line of lines) expect(dialog.getByText(line)).toBeTruthy();
        fireEvent.click(
          dialog.getByRole('button', { name: t('admin.dialogs.confirm.common.cancel') }),
        );
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      },
    );
  });

  it('says nothing of the platform’s part where the package had no discount', async () => {
    open(fakeApi({ ...RECITATION, excusableSessions: 3 }));
    expect(
      await screen.findByText(ar('admin.money.payouts.excuse.basis', { count: 3 })),
    ).toBeTruthy();
    expect(screen.queryByText(/فرق الخصم/)).toBeNull();
  });

  it('holds the add until an amount above zero and a reason are written', async () => {
    const { api } = open();
    const dialog = await openedDialog();
    expect(confirmOf(dialog).hasAttribute('disabled')).toBe(true);
    write(dialog, 'admin.money.payouts.excuse.amountLabel', '0');
    write(dialog, 'admin.money.payouts.excuse.reasonLabel', 'مرض المعلم');
    expect(confirmOf(dialog).hasAttribute('disabled')).toBe(true);
    write(dialog, 'admin.money.payouts.excuse.amountLabel', '12.345');
    expect(confirmOf(dialog).hasAttribute('disabled')).toBe(true);
    write(dialog, 'admin.money.payouts.excuse.amountLabel', '385.00');
    write(dialog, 'admin.money.payouts.excuse.reasonLabel', '   ');
    expect(confirmOf(dialog).hasAttribute('disabled')).toBe(true);
    fireEvent.click(confirmOf(dialog));
    expect(api.payouts.addExcused.mutate).not.toHaveBeenCalled();
  });

  it('sends the enrollment, the amount in whole piasters, the trimmed reason and a key, once', async () => {
    const { api } = open();
    const dialog = await openedDialog();
    write(dialog, 'admin.money.payouts.excuse.amountLabel', '385.00');
    write(dialog, 'admin.money.payouts.excuse.reasonLabel', '  وفاة في أسرة المعلم  ');
    fireEvent.click(confirmOf(dialog));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.payouts.addExcused.mutate).toHaveBeenCalledTimes(1);
    expect(api.payouts.addExcused.mutate).toHaveBeenCalledWith({
      enrollmentId: ENROLLMENT,
      amount_piasters: 38_500,
      reason: 'وفاة في أسرة المعلم',
      idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
  });

  it.each([
    ['NOT_FOUND', [], 'admin.money.payouts.excuse.refused.notFound'],
    [
      'CONFLICT',
      [{ path: 'enrollmentId', code: 'not_recitation' }],
      'admin.money.payouts.excuse.refused.notRecitation',
    ],
    [
      'CONFLICT',
      [{ path: 'enrollmentId', code: 'not_teacher_dropout' }],
      'admin.money.payouts.excuse.refused.notTeacherDropout',
    ],
    [
      'CONFLICT',
      [{ path: 'enrollmentId', code: 'above_cap' }],
      'admin.money.payouts.excuse.refused.aboveCap',
    ],
    [
      'CONFLICT',
      [{ path: 'enrollmentId', code: 'excused_live' }],
      'admin.money.payouts.excuse.refused.excusedLive',
    ],
    [
      'CONFLICT',
      [{ path: 'enrollmentId', code: 'amount_invalid' }],
      'admin.money.payouts.excuse.refused.amountInvalid',
    ],
    ['CONFLICT', [], 'admin.shared.keyReused'],
  ] as const)('a refusal %s %j is said in words', async (code, details, key) => {
    const api = fakeApi();
    api.payouts.addExcused.mutate.mockRejectedValue(refusal(code, details));
    open(api);
    const dialog = await openedDialog();
    write(dialog, 'admin.money.payouts.excuse.amountLabel', '900');
    write(dialog, 'admin.money.payouts.excuse.reasonLabel', 'سبب');
    fireEvent.click(confirmOf(dialog));
    expect(await dialog.findByText(ar(key))).toBeTruthy();
    expect(api.payouts.addExcused.mutate).toHaveBeenCalledTimes(1);
  });
});

// 006:T032 (the review session's Q-a6 (a); lane r2's `excusedLive`; the owner's E6, 2026-12-01): on a
// case whose amount answers an excused release already live, the add is hidden and the section says
// where to cancel it, with the link to the teacher's payouts (`/payouts?teacher=`, the user page's
// pattern); on any other case no such line.
describe('a live excused release on the case page (006:T032, Q-a6)', () => {
  const LIVE = { ...RECITATION_NO_CAP, excusedLive: true };

  it('hides the add and points to the teacher’s payouts, in both languages', async () => {
    await inBothLocales(
      () => open(fakeApi(LIVE)),
      async (t) => {
        const amount = within(
          await screen.findByRole('region', { name: t('admin.money.caseAmount.title') }),
        );
        expect(await amount.findByText(t('admin.money.payouts.excuse.liveHere'))).toBeTruthy();
        const link = amount.getByRole('link', { name: t('admin.money.payouts.userLink') });
        expect(link.getAttribute('href')).toBe(`/payouts?teacher=${enrollment.teacher.userId}`);
        expect(
          amount.queryByRole('button', { name: t('admin.money.payouts.excuse.action') }),
        ).toBeNull();
      },
    );
    open(fakeApi(LIVE));
    fireEvent.click(await screen.findByRole('link', { name: ar('admin.money.payouts.userLink') }));
    await waitFor(() =>
      expect(currentPath()).toBe(`/payouts?teacher=${enrollment.teacher.userId}`),
    );
  });

  it.each([
    ['a cap to add under', RECITATION],
    ['no cap and nothing live', RECITATION_NO_CAP],
  ] as const)('says nothing of a live release on a case with %s', async (_what, amount) => {
    open(fakeApi(amount));
    await screen.findByText(ar('admin.money.caseAmount.cause.recitationDropout'));
    expect(screen.queryByText(ar('admin.money.payouts.excuse.liveHere'))).toBeNull();
    expect(screen.queryByRole('link', { name: ar('admin.money.payouts.userLink') })).toBeNull();
  });
});
