// 006:T031 (B-FA; FR-759; SRS DEC-115, DEC-118; the owner's Q-10 (a), Q-14 (a) and his «موافق» on lane
// a's Q-a1, 2026-12-01; admin `programmes.get`'s `assessmentKind`, `freeReturn`, `postponements`,
// `notHeld`, and `freeOffers.returnAllowance` / `.countAgain`): the programme panel's assessment, in
// both languages. Its kind (paid, free, none); a free one's allowance, counted or returned (when and
// why); each party's postponement; the «did not happen» request (who, when, the reason) and its
// answer, an agreed one under «لم تتم (باتفاق الطرفين)». A free assessment offers exactly one
// correction: «إعادة الفرصة المجانية» while counted, «احتسابها مجددًا» while returned; a paid or a
// `none` one offers neither. Each correction says what it does, asks a reason and is sent once with a
// key; each refusal in its own words.
import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { type MessageKey, setLocale, translate } from '../../i18n';
import { dayMonthYear, timeOfDay } from '../../lib/format';
import { panelTimeZone } from '../../lib/zone';
import { inBothLocales, refusal, type Translate } from '../../test/app-harness';
import { daysAgo, detailOf, E1, fakeApi, openPage } from './programmes-fixtures';

afterEach(() => setLocale('ar'));

const ar: Translate = (key, values) => translate('ar', key, values);
const KEY = /^[A-Za-z0-9_-]{16,128}$/;
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));
const SESSION = '0193a6f0-0000-7000-8000-0000000000d1';

const RETURNED_AT = daysAgo(2);
const CLAIMED_AT = daysAgo(4);
const ANSWERED_AT = daysAgo(3);
const STUDENT_POSTPONED = daysAgo(8);
const TEACHER_POSTPONED = daysAgo(6);

/** The instant as the panel writes it, in `locale`. */
function at(t: Translate, locale: 'ar' | 'en', value: string): string {
  const zone = panelTimeZone();
  return t('admin.common.dateTime', {
    date: dayMonthYear(value, locale, zone),
    time: timeOfDay(value, locale, zone),
  });
}

const FREE = {
  assessmentKind: 'free',
  freeReturn: null,
  postponements: { studentPostponedAt: null, teacherPostponedAt: null },
  notHeld: null,
};

function openWith(more: Record<string, unknown>) {
  const api = fakeApi();
  api.programmes.get.query.mockResolvedValue(detailOf({ state: 'awaiting_offer', ...more }));
  return { ...openPage(api, `/programmes?programme=${E1}`), api };
}

async function section(t: Translate = ar) {
  const aside = await screen.findByRole('complementary', {
    name: t('admin.programme.detail.a11y'),
  });
  return within(
    await within(aside).findByRole('region', { name: t('admin.programme.assessment.title') }),
  );
}

async function dialogTitled(name: string) {
  return within(await screen.findByRole('dialog', { name }));
}

describe('the programme panel’s assessment (006:T031, FR-759)', () => {
  it('reads a free assessment counted, with no postponement, and offers its return only, in both languages', async () => {
    await inBothLocales(
      () => openWith(FREE),
      async (t) => {
        const part = await section(t);
        expect(part.getByText(t('admin.programme.assessment.kind.free'))).toBeTruthy();
        expect(part.getByText(t('admin.programme.assessment.allowanceCounted'))).toBeTruthy();
        expect(part.getByText(t('admin.programme.assessment.notPostponed'))).toBeTruthy();
        expect(part.getByText(t('admin.programme.assessment.correctExplain'))).toBeTruthy();
        expect(
          part.getByRole('button', { name: t('admin.programme.assessment.return.action') }),
        ).toBeTruthy();
        expect(
          part.queryByRole('button', { name: t('admin.programme.assessment.countAgain.action') }),
        ).toBeNull();
      },
    );
  });

  it.each([
    ['teacher_cancelled', 'admin.programme.assessment.returnReason.teacherCancelled'],
    ['admin_cancelled', 'admin.programme.assessment.returnReason.adminCancelled'],
    ['teacher_absent', 'admin.programme.assessment.returnReason.teacherAbsent'],
    ['teacher_postponed_no_time', 'admin.programme.assessment.returnReason.teacherPostponedNoTime'],
    ['admin_returned', 'admin.programme.assessment.returnReason.adminReturned'],
  ] as const)(
    'reads a free assessment returned %s with when and why, and offers its re-count only',
    async (reason, words) => {
      await inBothLocales(
        () => openWith({ ...FREE, freeReturn: { returnedAt: RETURNED_AT, reason } }),
        async (t, locale) => {
          const part = await section(t);
          expect(
            part.getByText(
              t('admin.programme.assessment.allowanceReturned', {
                date: at(t, locale, RETURNED_AT),
                reason: t(words),
              }),
            ),
          ).toBeTruthy();
          expect(
            part.getByRole('button', { name: t('admin.programme.assessment.countAgain.action') }),
          ).toBeTruthy();
          expect(
            part.queryByRole('button', { name: t('admin.programme.assessment.return.action') }),
          ).toBeNull();
        },
      );
    },
  );

  it.each([
    ['paid', 'admin.programme.assessment.kind.paid'],
    ['none', 'admin.programme.assessment.kind.none'],
  ] as const)('reads a %s assessment by its kind and offers no correction', async (kind, words) => {
    await inBothLocales(
      () => openWith({ ...FREE, assessmentKind: kind }),
      async (t) => {
        const part = await section(t);
        expect(part.getByText(t(words))).toBeTruthy();
        expect(part.queryByText(t('admin.programme.assessment.allowanceLabel'))).toBeNull();
        expect(part.queryByText(t('admin.programme.assessment.correctExplain'))).toBeNull();
        for (const action of [
          'admin.programme.assessment.return.action',
          'admin.programme.assessment.countAgain.action',
        ] as const) {
          expect(part.queryByRole('button', { name: t(action) })).toBeNull();
        }
      },
    );
  });

  // 006:T080 (SRS DEC-186): where an assessment's fee went, on both programmes.
  it('says a package carries an earlier assessment’s fee, and that a later one took this one’s', async () => {
    openWith({ assessmentKind: 'none', feeFromEnrollmentId: E1 });
    const later = await section();
    expect(later.getByText(ar('admin.programme.assessment.carriedLabel'))).toBeTruthy();
    expect(later.getByText(ar('admin.programme.assessment.carried'))).toBeTruthy();
    expect(later.queryByText(ar('admin.programme.assessment.takenLabel'))).toBeNull();
    cleanup();
    // No price yet to take it off.
    openWith({ assessmentKind: 'none', feeFromEnrollmentId: E1, offer: null });
    const waiting = await section();
    expect(waiting.queryByText(ar('admin.programme.assessment.carriedLabel'))).toBeNull();
    cleanup();
    openWith({ assessmentKind: 'paid', feeTakenByEnrollmentId: E1 });
    const earlier = await section();
    expect(earlier.getByText(ar('admin.programme.assessment.taken'))).toBeTruthy();
    expect(earlier.queryByText(ar('admin.programme.assessment.carriedLabel'))).toBeNull();
  });

  it('draws no assessment section where the server answers no kind', async () => {
    openWith({});
    const aside = within(
      await screen.findByRole('complementary', { name: ar('admin.programme.detail.a11y') }),
    );
    await aside.findByText(ar('admin.programme.state.awaitingOffer'));
    expect(
      aside.queryByRole('region', { name: ar('admin.programme.assessment.title') }),
    ).toBeNull();
  });

  it('reads each party’s postponement with its instant', async () => {
    await inBothLocales(
      () =>
        openWith({
          ...FREE,
          postponements: {
            studentPostponedAt: STUDENT_POSTPONED,
            teacherPostponedAt: TEACHER_POSTPONED,
          },
        }),
      async (t, locale) => {
        const part = await section(t);
        expect(
          part.getByText(
            t('admin.programme.assessment.postponedByStudent', {
              date: at(t, locale, STUDENT_POSTPONED),
            }),
          ),
        ).toBeTruthy();
        expect(
          part.getByText(
            t('admin.programme.assessment.postponedByTeacher', {
              date: at(t, locale, TEACHER_POSTPONED),
            }),
          ),
        ).toBeTruthy();
        expect(part.queryByText(t('admin.programme.assessment.notPostponed'))).toBeNull();
      },
    );
  });

  it('reads a waiting «did not happen» request: who, when, the reason, and no answer yet', async () => {
    const notHeld = {
      by: 'student',
      reason: 'انقطع الاتصال طوال الجلسة',
      claimedAt: CLAIMED_AT,
      sessionId: SESSION,
      answer: null,
      answeredAt: null,
    };
    await inBothLocales(
      () => openWith({ ...FREE, notHeld }),
      async (t, locale) => {
        const part = await section(t);
        expect(part.getByText(t('admin.notHeld.byStudent'))).toBeTruthy();
        expect(
          part.getByText(t('admin.notHeld.claimedAt', { date: at(t, locale, CLAIMED_AT) })),
        ).toBeTruthy();
        expect(part.getByText(t('admin.notHeld.reasonLabel'))).toBeTruthy();
        expect(part.getByText(notHeld.reason)).toBeTruthy();
        expect(part.getByText(t('admin.notHeld.noAnswer'))).toBeTruthy();
        expect(part.queryByText(t('admin.notHeld.agreedLabel'))).toBeNull();
      },
    );
  });

  it('reads a refused request with the refusal’s instant, never the agreed label', async () => {
    await inBothLocales(
      () =>
        openWith({
          ...FREE,
          notHeld: {
            by: 'teacher',
            reason: 'لم يحضر الطالب',
            claimedAt: CLAIMED_AT,
            sessionId: SESSION,
            answer: 'refused',
            answeredAt: ANSWERED_AT,
          },
        }),
      async (t, locale) => {
        const part = await section(t);
        expect(part.getByText(t('admin.notHeld.byTeacher'))).toBeTruthy();
        expect(
          part.getByText(t('admin.notHeld.refusedAt', { date: at(t, locale, ANSWERED_AT) })),
        ).toBeTruthy();
        expect(part.queryByText(t('admin.notHeld.agreedLabel'))).toBeNull();
      },
    );
  });

  it('reads an agreed request «لم تتم (باتفاق الطرفين)» with the reason and the answer', async () => {
    await inBothLocales(
      () =>
        openWith({
          ...FREE,
          notHeld: {
            by: 'teacher',
            reason: 'تعطل الجهاز',
            claimedAt: CLAIMED_AT,
            sessionId: SESSION,
            answer: 'agreed',
            answeredAt: ANSWERED_AT,
          },
        }),
      async (t, locale) => {
        const part = await section(t);
        expect(part.getByText(t('admin.notHeld.agreedLabel'))).toBeTruthy();
        expect(part.getByText('تعطل الجهاز')).toBeTruthy();
        expect(
          part.getByText(t('admin.notHeld.agreedAt', { date: at(t, locale, ANSWERED_AT) })),
        ).toBeTruthy();
        expect(t('admin.notHeld.agreedLabel')).toBe(
          locale === 'ar' ? 'لم تتم (باتفاق الطرفين)' : 'Did not happen (both agreed)',
        );
      },
    );
  });
});

describe('correcting a free assessment (006:T031, Q-14 (a))', () => {
  it('the return says what it does, holds until a reason, and is sent once with a key, in both languages', async () => {
    await inBothLocales(
      () => openWith(FREE),
      async (t) => {
        const part = await section(t);
        fireEvent.click(
          part.getByRole('button', { name: t('admin.programme.assessment.return.action') }),
        );
        const box = await dialogTitled(
          t('admin.programme.assessment.return.title', { student: 'Huda Samir' }),
        );
        expect(box.getByText(t('admin.programme.assessment.return.effect'))).toBeTruthy();
        expect(box.getByText(t('admin.programme.assessment.effects.programmeSame'))).toBeTruthy();
        expect(box.getByLabelText(t('admin.programme.assessment.return.reasonLabel'))).toBeTruthy();
        fireEvent.click(
          box.getByRole('button', { name: t('admin.dialogs.confirm.common.cancel') }),
        );
      },
    );
    const { api } = openWith(FREE);
    api.freeOffers.returnAllowance.mutate.mockResolvedValue({ returnedAt: RETURNED_AT });
    fireEvent.click(
      (await section()).getByRole('button', {
        name: ar('admin.programme.assessment.return.action'),
      }),
    );
    const box = await dialogTitled(
      ar('admin.programme.assessment.return.title', { student: 'Huda Samir' }),
    );
    const confirm = box.getByRole('button', {
      name: ar('admin.programme.assessment.return.confirm'),
    });
    expect(confirm.hasAttribute('disabled')).toBe(true);
    fireEvent.click(confirm);
    await settle();
    expect(api.freeOffers.returnAllowance.mutate).not.toHaveBeenCalled();
    fireEvent.change(box.getByLabelText(ar('admin.programme.assessment.return.reasonLabel')), {
      target: { value: '  ألغى المعلم الجلسة بعد موعدها  ' },
    });
    fireEvent.click(confirm);
    await waitFor(() => expect(api.freeOffers.returnAllowance.mutate).toHaveBeenCalledTimes(1));
    expect(api.freeOffers.returnAllowance.mutate.mock.calls[0]?.[0]).toEqual({
      enrollmentId: E1,
      reason: 'ألغى المعلم الجلسة بعد موعدها',
      idempotencyKey: expect.stringMatching(KEY),
    });
    expect(api.freeOffers.countAgain.mutate).not.toHaveBeenCalled();
  });

  it('the re-count says what it does and is sent once with a key', async () => {
    const returned = { ...FREE, freeReturn: { returnedAt: RETURNED_AT, reason: 'admin_returned' } };
    await inBothLocales(
      () => openWith(returned),
      async (t) => {
        const part = await section(t);
        fireEvent.click(
          part.getByRole('button', { name: t('admin.programme.assessment.countAgain.action') }),
        );
        const box = await dialogTitled(
          t('admin.programme.assessment.countAgain.title', { student: 'Huda Samir' }),
        );
        expect(box.getByText(t('admin.programme.assessment.countAgain.effect'))).toBeTruthy();
        expect(box.getByText(t('admin.programme.assessment.effects.programmeSame'))).toBeTruthy();
        fireEvent.click(
          box.getByRole('button', { name: t('admin.dialogs.confirm.common.cancel') }),
        );
      },
    );
    const { api } = openWith(returned);
    api.freeOffers.countAgain.mutate.mockResolvedValue({ returnedAt: null });
    fireEvent.click(
      (await section()).getByRole('button', {
        name: ar('admin.programme.assessment.countAgain.action'),
      }),
    );
    const box = await dialogTitled(
      ar('admin.programme.assessment.countAgain.title', { student: 'Huda Samir' }),
    );
    fireEvent.change(box.getByLabelText(ar('admin.programme.assessment.countAgain.reasonLabel')), {
      target: { value: 'أُعيدت خطأً' },
    });
    fireEvent.click(
      box.getByRole('button', { name: ar('admin.programme.assessment.countAgain.confirm') }),
    );
    await waitFor(() => expect(api.freeOffers.countAgain.mutate).toHaveBeenCalledTimes(1));
    expect(api.freeOffers.countAgain.mutate.mock.calls[0]?.[0]).toEqual({
      enrollmentId: E1,
      reason: 'أُعيدت خطأً',
      idempotencyKey: expect.stringMatching(KEY),
    });
    expect(api.freeOffers.returnAllowance.mutate).not.toHaveBeenCalled();
  });

  it.each([
    [
      'return',
      'CONFLICT',
      'already_returned',
      'admin.programme.assessment.refused.alreadyReturned',
    ],
    ['return', 'NOT_FOUND', null, 'admin.programme.assessment.refused.notFound'],
    ['countAgain', 'CONFLICT', 'not_returned', 'admin.programme.assessment.refused.notReturned'],
    ['countAgain', 'NOT_FOUND', null, 'admin.programme.assessment.refused.notFound'],
  ] as const)('the %s refused %s %s is said in words', async (act, code, cause, words) => {
    const returned = act === 'countAgain';
    const { api } = openWith(
      returned
        ? { ...FREE, freeReturn: { returnedAt: RETURNED_AT, reason: 'teacher_absent' } }
        : FREE,
    );
    const procedure = returned ? api.freeOffers.countAgain : api.freeOffers.returnAllowance;
    procedure.mutate.mockRejectedValue(
      refusal(code, cause === null ? [] : [{ path: 'cause', code: cause }]),
    );
    fireEvent.click(
      (await section()).getByRole('button', {
        name: ar(`admin.programme.assessment.${act}.action` as MessageKey),
      }),
    );
    const box = within(await screen.findByRole('dialog'));
    fireEvent.change(
      box.getByLabelText(ar(`admin.programme.assessment.${act}.reasonLabel` as MessageKey)),
      { target: { value: 'سبب' } },
    );
    fireEvent.click(
      box.getByRole('button', {
        name: ar(`admin.programme.assessment.${act}.confirm` as MessageKey),
      }),
    );
    expect(await box.findByText(ar(words))).toBeTruthy();
  });
});
