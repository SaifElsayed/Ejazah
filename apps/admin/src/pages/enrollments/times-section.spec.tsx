// 006:T045 of specs/006-programme (B-MW lane g; SRS DEC-125; FR-785; owner-decisions §C1 14, §C3
// 23, 24): an enrollment's weekly times and every time request in the administrator's panel. It
// explains itself with the numbers in force; lists every time (current, held, replaced) and every
// request with its outcome, each automatic closing in plain words, the request's number shown; and
// offers the cancel of an open request and the return of a closed, counted one, each with its
// mandatory reason, its key minted when the dialog opens, its refusal said in place. Arabic and
// English. Each case run red first against a stub of the section.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { type MessageKey, setLocale, translate } from '../../i18n';
import { panelTimeZone } from '../../lib/zone';
import { inBothLocales, mutation, query, refusal } from '../../test/app-harness';
import { renderPiece } from '../_shared/piece-harness';
import type { AdminTimeRequest, EnrollmentTimes } from './queries';
import { TimesSection } from './TimesSection';
import { instant, weeklyTime } from './words';

afterEach(() => setLocale('ar'));

const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000ea001';
const ADMIN = '0199d0a0-0000-7000-8000-0000000ea021';
const TUE = '0199d0a0-0000-7000-8000-0000000ea012';
const THU = '0199d0a0-0000-7000-8000-0000000ea014';
const SAT = '0199d0a0-0000-7000-8000-0000000ea016';
const MON = '0199d0a0-0000-7000-8000-0000000ea011';
const KEY = /^[A-Za-z0-9_-]{16,128}$/;
const ZONE = 'Africa/Cairo';
const REQ = (n: number) => `0199d0a0-0000-7000-8000-0000000eb0${String(n).padStart(2, '0')}`;
/** Lets a press's mutation, if one was started, reach the client before a "nothing sent" check. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

const time = (slotId: string, dayOfWeek: 1 | 2 | 4 | 6) => ({
  slotId,
  dayOfWeek,
  startTimeLocal: '18:00',
});

function request(n: number, more: Partial<AdminTimeRequest> = {}): AdminTimeRequest {
  return {
    id: REQ(n),
    kind: 'swap',
    sentBy: 'student',
    state: 'refused',
    replaced: time(TUE, 2),
    proposed: time(THU, 4),
    answerDueAt: '2027-02-06T10:00:00.000Z',
    pausedAt: null,
    createdAt: `2027-02-0${n}T10:00:00.000Z`,
    closedAt: '2027-02-05T10:00:00.000Z',
    closeCause: 'refused_by_receiver',
    isCounted: true,
    returnedAt: null,
    returnedByAdminId: null,
    returnReason: null,
    proposedActive: true,
    undoneAt: null,
    undoCause: null,
    // §H 67 (lane h; rule d): a return names the swap it returns from.
    returnsRequestId: null,
    ...more,
  };
}

const OPEN = request(9, {
  state: 'open',
  closedAt: null,
  closeCause: null,
  answerDueAt: '2027-02-11T10:00:00.000Z',
});
const EXPIRED = request(8, {
  state: 'expired',
  closeCause: 'expired',
  closedAt: '2027-02-08T10:00:00.000Z',
});
const REFUSED = request(7, { sentBy: 'teacher', proposedActive: false });
const WITHDRAWN_FREE = request(6, {
  state: 'withdrawn',
  closeCause: 'withdrawn',
  isCounted: false,
});
const RETURNED = request(5, {
  state: 'cancelled',
  closeCause: 'cancelled_by_admin',
  returnedAt: '2027-02-07T10:00:00.000Z',
  returnedByAdminId: ADMIN,
  returnReason: 'خطأ في التطبيق',
});
const NEXT_ADD = request(4, {
  kind: 'next_add',
  replaced: null,
  proposed: time(MON, 1),
  state: 'open',
  closedAt: null,
  closeCause: null,
  answerDueAt: null,
});
const PAUSED = request(3, {
  state: 'open',
  closedAt: null,
  closeCause: null,
  answerDueAt: null,
  pausedAt: '2027-02-03T12:00:00.000Z',
});

const TIMES: EnrollmentTimes = {
  enrollmentId: ENROLLMENT,
  timezone: ZONE,
  times: [
    {
      enrollmentSlotId: '0199d0a0-0000-7000-8000-0000000ea101',
      ...time(THU, 4),
      position: 1,
      status: 'current',
      replacedAt: null,
      heldUntilAt: null,
    },
    {
      enrollmentSlotId: '0199d0a0-0000-7000-8000-0000000ea102',
      ...time(TUE, 2),
      position: 1,
      status: 'held',
      replacedAt: '2027-02-08T10:00:00.000Z',
      heldUntilAt: '2027-02-16T17:00:00.000Z',
    },
    {
      enrollmentSlotId: '0199d0a0-0000-7000-8000-0000000ea103',
      ...time(SAT, 6),
      position: 2,
      status: 'replaced',
      replacedAt: '2027-01-08T10:00:00.000Z',
      heldUntilAt: null,
    },
  ],
  requests: [OPEN, EXPIRED, REFUSED, WITHDRAWN_FREE, RETURNED],
  terms: { answerHours: 48, graceMinutes: 10, count: 2, waitDays: 7 },
};

function fakeApi(times: EnrollmentTimes = TIMES) {
  const api = {
    enrollments: {
      timeRequests: query(),
      cancelTimeRequest: mutation(),
      returnTimeRequest: mutation(),
    },
  };
  api.enrollments.timeRequests.query.mockResolvedValue(times);
  return api;
}

function open(api = fakeApi()) {
  const rendered = renderPiece(() => <TimesSection enrollmentId={ENROLLMENT} />, api);
  return { ...rendered, api };
}

const ar = (key: MessageKey, values?: Record<string, string | number>) =>
  translate('ar', key, values);
const at = (value: string, locale: 'ar' | 'en' = 'ar') =>
  instant(value, (key, values) => translate(locale, key, values), locale, panelTimeZone());

function rowOf(id: string, locale: 'ar' | 'en' = 'ar'): HTMLElement {
  const number = screen.getByText(translate(locale, 'admin.enrollments.times.requestId', { id }));
  return number.closest('li') as HTMLElement;
}

async function dialog(title: string) {
  const heading = await screen.findByRole('heading', { level: 2, name: title });
  return within(heading.closest('section.dialog') as HTMLElement);
}

describe('006:T045 an enrollment’s times and requests (FR-785)', () => {
  it('reads the enrollment’s times and requests, and explains itself with the numbers in force', async () => {
    await inBothLocales(
      () => open(),
      async (t) => {
        expect(await screen.findByText(t('admin.enrollments.times.title'))).toBeTruthy();
        expect(screen.getByText(t('admin.enrollments.times.lede'))).toBeTruthy();
        expect(
          screen.getByText(
            t('admin.enrollments.times.rules', { hours: 48, minutes: 10, count: 2, days: 7 }),
          ),
        ).toBeTruthy();
      },
    );
  });

  it('asks the server for the enrollment named', async () => {
    const { api } = open();
    await screen.findByText(ar('admin.enrollments.times.title'));
    expect(api.enrollments.timeRequests.query).toHaveBeenCalledWith({ enrollmentId: ENROLLMENT });
  });

  it('lists every time with its status, a held one until when and a replaced one since when', async () => {
    await inBothLocales(
      () => open(),
      async (t, locale) => {
        const day = (n: number) => t('admin.enrollments.times.day', { day: String(n) });
        const city = locale === 'ar' ? 'القاهرة' : 'Cairo';
        const thursday = t('admin.enrollments.times.time', { day: day(4), time: '18:00', city });
        const row = (await screen.findAllByText(thursday))[0]?.closest('li') as HTMLElement;
        expect(within(row).getByText(t('admin.enrollments.times.status.current'))).toBeTruthy();
        expect(screen.getByText(t('admin.enrollments.times.status.held'))).toBeTruthy();
        expect(
          screen.getByText(
            t('admin.enrollments.times.heldUntil', {
              replaced: at('2027-02-08T10:00:00.000Z', locale),
              until: at('2027-02-16T17:00:00.000Z', locale),
            }),
          ),
        ).toBeTruthy();
        expect(screen.getByText(t('admin.enrollments.times.status.replaced'))).toBeTruthy();
        expect(
          screen.getByText(
            t('admin.enrollments.times.replacedAt', {
              replaced: at('2027-01-08T10:00:00.000Z', locale),
            }),
          ),
        ).toBeTruthy();
      },
    );
  });

  it('names every outcome in plain words, the automatic closings among them, with the request’s number', async () => {
    await inBothLocales(
      () => open(),
      async (t, locale) => {
        await screen.findByText(t('admin.enrollments.times.title'));
        expect(
          within(rowOf(OPEN.id, locale)).getByText(
            t('admin.enrollments.times.outcome.due', {
              when: at('2027-02-11T10:00:00.000Z', locale),
            }),
          ),
        ).toBeTruthy();
        expect(
          within(rowOf(EXPIRED.id, locale)).getByText(
            t('admin.enrollments.times.outcome.expired', {
              when: at('2027-02-08T10:00:00.000Z', locale),
            }),
          ),
        ).toBeTruthy();
        const refused = within(rowOf(REFUSED.id, locale));
        expect(
          refused.getByText(
            t('admin.enrollments.times.outcome.refusedByReceiver', {
              party: t('admin.enrollments.times.party', { party: 'student' }),
              when: at('2027-02-05T10:00:00.000Z', locale),
            }),
          ),
        ).toBeTruthy();
        expect(refused.getByText(t('admin.enrollments.times.proposedInactive'))).toBeTruthy();
        expect(
          within(rowOf(WITHDRAWN_FREE.id, locale)).getByText(
            t('admin.enrollments.times.outcome.withdrawnFree', {
              when: at('2027-02-05T10:00:00.000Z', locale),
            }),
          ),
        ).toBeTruthy();
        expect(
          within(rowOf(WITHDRAWN_FREE.id, locale)).getByText(
            t('admin.enrollments.times.notCounted'),
          ),
        ).toBeTruthy();
      },
    );
  });

  it.each([
    ['closed_enrollment_ended', 'admin.enrollments.times.outcome.closedEnrollmentEnded'],
    ['closed_time_inactive', 'admin.enrollments.times.outcome.closedTimeInactive'],
    ['closed_renewal_off', 'admin.enrollments.times.outcome.closedRenewalOff'],
    ['closed_at_renewal', 'admin.enrollments.times.outcome.closedAtRenewal'],
    [null, 'admin.enrollments.times.outcome.refusedNoCause'],
  ] as const)(
    'names the automatic closing %s in its own words, with no line about the server’s log',
    async (cause, words) => {
      await inBothLocales(
        () => open(fakeApi({ ...TIMES, requests: [request(7, { closeCause: cause })] })),
        async (t, locale) => {
          await screen.findByText(t('admin.enrollments.times.title'));
          const row = rowOf(REQ(7), locale);
          expect(
            within(row).getByText(t(words, { when: at('2027-02-05T10:00:00.000Z', locale) })),
          ).toBeTruthy();
          expect(row.textContent).not.toContain(locale === 'ar' ? 'سجل الخادم' : 'server log');
        },
      );
    },
  );

  // B-MW lane h (owner-decisions §H 66 (3), (4); the reviewer's edits in runs/b-mw/lane-h/admin-strings.md):
  // an accepted next-month change the student later undid, with both instants, a badge and its cause;
  // an accepted one not undone keeps its plain outcome.
  it('says an accepted next-month change the student undid, with both instants, a badge and the cause', async () => {
    const undone = request(2, {
      kind: 'next_add',
      replaced: null,
      proposed: time(MON, 1),
      state: 'accepted',
      closeCause: 'accepted',
      undoneAt: '2027-02-06T12:00:00.000Z',
      undoCause: 'removed_by_student',
    });
    const kept = request(1, {
      kind: 'next_add',
      replaced: null,
      state: 'accepted',
      closeCause: 'accepted',
    });
    await inBothLocales(
      () => open(fakeApi({ ...TIMES, requests: [undone, kept] })),
      async (t, locale) => {
        await screen.findByText(t('admin.enrollments.times.title'));
        const row = within(rowOf(undone.id, locale));
        expect(
          row.getByText(
            t('admin.enrollments.times.outcome.acceptedThenUndone', {
              accepted: at('2027-02-05T10:00:00.000Z', locale),
              undone: at('2027-02-06T12:00:00.000Z', locale),
            }),
          ),
        ).toBeTruthy();
        expect(row.getByText(t('admin.enrollments.times.undoneBadge'))).toBeTruthy();
        expect(
          row.getByText(t('admin.enrollments.times.undoCause.removed_by_student')),
        ).toBeTruthy();
        const plain = within(rowOf(kept.id, locale));
        expect(
          plain.getByText(
            t('admin.enrollments.times.outcome.accepted', {
              when: at('2027-02-05T10:00:00.000Z', locale),
            }),
          ),
        ).toBeTruthy();
        expect(plain.queryByText(t('admin.enrollments.times.undoneBadge'))).toBeNull();
      },
    );
  });

  // §H 67 (B-MW lane h; owner-decisions §H 69, the three admin strings): a return's title, and the
  // swap it undid with its outcome and cause; the student's-removal badge stays off it.
  it('names a return from a next-month swap, and the swap it undid with both instants and the cause', async () => {
    const swap = request(2, {
      kind: 'next_swap',
      replaced: time(TUE, 2),
      proposed: time(THU, 4),
      state: 'accepted',
      closeCause: 'accepted',
      undoneAt: '2027-02-06T12:00:00.000Z',
      undoCause: 'returned_by_request',
    });
    const back = request(1, {
      kind: 'next_return',
      replaced: null,
      proposed: time(TUE, 2),
      state: 'accepted',
      closeCause: 'accepted',
      closedAt: '2027-02-06T12:00:00.000Z',
      returnsRequestId: swap.id,
    });
    await inBothLocales(
      () => open(fakeApi({ ...TIMES, requests: [swap, back] })),
      async (t, locale) => {
        await screen.findByText(t('admin.enrollments.times.title'));
        const row = within(rowOf(back.id, locale));
        expect(
          row.getByText(
            t('admin.enrollments.times.kind.nextReturn', {
              old: weeklyTime(time(TUE, 2), ZONE, t, locale),
              new: weeklyTime(time(THU, 4), ZONE, t, locale),
            }),
          ),
        ).toBeTruthy();
        const undone = within(rowOf(swap.id, locale));
        expect(
          undone.getByText(
            t('admin.enrollments.times.outcome.acceptedThenReturned', {
              accepted: at('2027-02-05T10:00:00.000Z', locale),
              undone: at('2027-02-06T12:00:00.000Z', locale),
            }),
          ),
        ).toBeTruthy();
        expect(
          undone.getByText(t('admin.enrollments.times.undoCause.returned_by_request')),
        ).toBeTruthy();
        expect(undone.queryByText(t('admin.enrollments.times.undoneBadge'))).toBeNull();
      },
    );
  });

  it('shows an administrator’s return with its reason, and who the request counts against', async () => {
    open();
    await screen.findByText(ar('admin.enrollments.times.title'));
    const party = ar('admin.enrollments.times.party', { party: 'student' });
    expect(
      within(rowOf(RETURNED.id)).getByText(
        ar('admin.enrollments.times.excluded', {
          party,
          when: at('2027-02-07T10:00:00.000Z'),
          reason: 'خطأ في التطبيق',
        }),
      ),
    ).toBeTruthy();
    expect(
      within(rowOf(EXPIRED.id)).getByText(ar('admin.enrollments.times.counted', { party })),
    ).toBeTruthy();
  });

  it('says a next-month request stays open until the renewal, and a paused window since when', async () => {
    open(fakeApi({ ...TIMES, requests: [NEXT_ADD, PAUSED] }));
    await screen.findByText(ar('admin.enrollments.times.title'));
    expect(
      within(rowOf(NEXT_ADD.id)).getByText(ar('admin.enrollments.times.outcome.untilRenewal')),
    ).toBeTruthy();
    expect(
      within(rowOf(PAUSED.id)).getByText(
        ar('admin.enrollments.times.outcome.paused', { when: at('2027-02-03T12:00:00.000Z') }),
      ),
    ).toBeTruthy();
  });

  it('offers the cancel on an open request only, and the return on a closed, counted one not returned', async () => {
    open();
    await screen.findByText(ar('admin.enrollments.times.title'));
    const cancel = ar('admin.enrollments.times.cancel.action');
    const back = ar('admin.enrollments.times.exclude.action');
    expect(within(rowOf(OPEN.id)).queryByRole('button', { name: cancel })).toBeTruthy();
    expect(within(rowOf(OPEN.id)).queryByRole('button', { name: back })).toBeNull();
    expect(within(rowOf(EXPIRED.id)).queryByRole('button', { name: back })).toBeTruthy();
    expect(within(rowOf(EXPIRED.id)).queryByRole('button', { name: cancel })).toBeNull();
    expect(within(rowOf(WITHDRAWN_FREE.id)).queryByRole('button', { name: back })).toBeNull();
    expect(within(rowOf(RETURNED.id)).queryByRole('button', { name: back })).toBeNull();
  });

  it('cancels with a mandatory reason and a key, says what follows, and reads the section again', async () => {
    const { api } = open();
    api.enrollments.cancelTimeRequest.mutate.mockResolvedValue({
      requestId: OPEN.id,
      enrollmentId: ENROLLMENT,
      state: 'cancelled',
      returned: false,
    });
    await screen.findByText(ar('admin.enrollments.times.title'));
    fireEvent.click(
      within(rowOf(OPEN.id)).getByRole('button', {
        name: ar('admin.enrollments.times.cancel.action'),
      }),
    );
    const box = await dialog(ar('admin.enrollments.times.cancel.title'));
    expect(box.getByText(ar('admin.enrollments.times.cancel.effect'))).toBeTruthy();
    const confirm = box.getByRole('button', { name: ar('admin.enrollments.times.cancel.confirm') });
    fireEvent.change(box.getByLabelText(ar('admin.enrollments.times.cancel.reasonLabel')), {
      target: { value: '   ' },
    });
    fireEvent.click(confirm);
    await settle();
    expect(api.enrollments.cancelTimeRequest.mutate).not.toHaveBeenCalled();
    fireEvent.change(box.getByLabelText(ar('admin.enrollments.times.cancel.reasonLabel')), {
      target: { value: '  اتفق الطرفان على إبقاء الموعد  ' },
    });
    fireEvent.click(confirm);
    await waitFor(() => expect(api.enrollments.timeRequests.query).toHaveBeenCalledTimes(2));
    expect(api.enrollments.cancelTimeRequest.mutate).toHaveBeenCalledWith({
      requestId: OPEN.id,
      reason: 'اتفق الطرفان على إبقاء الموعد',
      idempotencyKey: expect.stringMatching(KEY),
    });
    expect(api.enrollments.returnTimeRequest.mutate).not.toHaveBeenCalled();
  });

  it('returns a request to its sender’s count, naming the party in both languages', async () => {
    await inBothLocales(
      () => {
        const opened = open();
        opened.api.enrollments.returnTimeRequest.mutate.mockResolvedValue({
          requestId: EXPIRED.id,
          enrollmentId: ENROLLMENT,
          state: 'expired',
          returned: true,
        });
        return opened;
      },
      async (t, locale) => {
        await screen.findByText(t('admin.enrollments.times.title'));
        fireEvent.click(
          within(rowOf(EXPIRED.id, locale)).getByRole('button', {
            name: t('admin.enrollments.times.exclude.action'),
          }),
        );
        const party = t('admin.enrollments.times.party', { party: 'student' });
        const box = await dialog(t('admin.enrollments.times.exclude.title', { party }));
        expect(box.getByText(t('admin.enrollments.times.exclude.effect', { party }))).toBeTruthy();
        fireEvent.change(box.getByLabelText(t('admin.enrollments.times.exclude.reasonLabel')), {
          target: { value: 'error' },
        });
        fireEvent.click(
          box.getByRole('button', { name: t('admin.enrollments.times.exclude.confirm') }),
        );
        await waitFor(() =>
          expect(
            screen.queryByRole('heading', {
              level: 2,
              name: t('admin.enrollments.times.exclude.title', { party }),
            }),
          ).toBeNull(),
        );
      },
    );
  });

  it.each([
    ['time_request_not_open', 'admin.enrollments.times.refused.notOpen'],
    ['time_request_returned', 'admin.enrollments.times.refused.excluded'],
  ] as const)(
    'says the refusal %s in place and reuses the key on the retry',
    async (cause, words) => {
      const { api } = open();
      api.enrollments.cancelTimeRequest.mutate.mockRejectedValue(
        refusal('CONFLICT', [{ path: 'cause', code: cause }]),
      );
      await screen.findByText(ar('admin.enrollments.times.title'));
      fireEvent.click(
        within(rowOf(OPEN.id)).getByRole('button', {
          name: ar('admin.enrollments.times.cancel.action'),
        }),
      );
      const box = await dialog(ar('admin.enrollments.times.cancel.title'));
      fireEvent.change(box.getByLabelText(ar('admin.enrollments.times.cancel.reasonLabel')), {
        target: { value: 'سبب' },
      });
      const confirm = box.getByRole('button', {
        name: ar('admin.enrollments.times.cancel.confirm'),
      });
      fireEvent.click(confirm);
      expect(await box.findByText(ar(words))).toBeTruthy();
      fireEvent.click(confirm);
      await waitFor(() =>
        expect(api.enrollments.cancelTimeRequest.mutate).toHaveBeenCalledTimes(2),
      );
      const [one, two] = api.enrollments.cancelTimeRequest.mutate.mock.calls.map(
        (call) => (call[0] as { idempotencyKey: string }).idempotencyKey,
      );
      expect(two).toBe(one);
    },
  );

  it('says a failed read plainly', async () => {
    const api = fakeApi();
    api.enrollments.timeRequests.query.mockReset();
    api.enrollments.timeRequests.query.mockRejectedValue(new Error('offline'));
    open(api);
    expect(await screen.findByText(ar('admin.common.loadError.text'))).toBeTruthy();
  });
});
