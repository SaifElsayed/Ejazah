// T048 (FR-445; T016; R-TIME-6): `/outages` through the router, in both languages. The recorded
// windows, newest first as the server answers them, each with its start and end in the panel's
// zone, its reason and who recorded it, in pages; the record form taking a local date and time for
// each end, a zone and a mandatory reason, sending nothing until each is whole; the answer's
// reclassified sessions said in words; a validation refusal said in place, any other failure the
// generic words. 004:T101: the window said with its length, and the second confirmation.
import { addDays } from '@ijazah/time';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { type MessageKey, setLocale, translate } from '../../i18n';
import { cityName, dayMonthYear, timeOfDay } from '../../lib/format';
import { panelTimeZone, todayIn } from '../../lib/zone';
import { inBothLocales, mutation, query, refusal, renderApp } from '../../test/app-harness';

afterEach(() => setLocale('ar'));

const ar = (key: MessageKey, values?: Record<string, string | number>) =>
  translate('ar', key, values);
/** Lets a press's mutation, if one was started, reach the client before a "nothing sent" check. */
const settle = () => new Promise((resolve) => setTimeout(resolve, 20));

const O1 = '0193a6f0-0000-7000-8000-0000000000a1';
const O2 = '0193a6f0-0000-7000-8000-0000000000a2';
const O3 = '0193a6f0-0000-7000-8000-0000000000a3';
const ADMIN = '0193a6f0-0000-7000-8000-0000000000f1';

const newest = {
  outageId: O2,
  startsAt: '2026-11-10T13:30:00.000Z',
  endsAt: '2026-11-10T14:15:00.000Z',
  reason: 'صفحة حالة الخدمة أعلنت انقطاعًا',
  recordedBy: { adminId: ADMIN, displayName: 'سارة عادل' },
} as const;
const older = {
  outageId: O1,
  startsAt: '2026-11-02T08:00:00.000Z',
  endsAt: '2026-11-02T09:00:00.000Z',
  reason: 'Provider status page: degraded rooms',
  recordedBy: { adminId: ADMIN, displayName: 'Omar Hassan' },
} as const;
const oldest = { ...older, outageId: O3, reason: 'انقطاع قديم' } as const;

function fakeApi() {
  const api = {
    sessions: { outages: { list: query(), record: mutation() } },
    home: { summary: query() },
    auth: { me: query() },
  };
  api.sessions.outages.list.query.mockImplementation(async (input) => {
    const { cursor } = (input ?? {}) as { cursor?: string };
    if (cursor === O1) return { items: [oldest] };
    return { items: [newest, older], nextCursor: O1 };
  });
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
  return { ...renderApp({ at: '/outages', session: verified, api }), api };
}

async function rowOf(text: string) {
  const cell = await screen.findByText(text);
  return cell.closest('tr') as HTMLElement;
}

async function dialog(title: string) {
  const heading = await screen.findByRole('heading', { level: 2, name: title });
  return within(heading.closest('section.dialog') as HTMLElement);
}

/** Opens the record form. */
async function form() {
  fireEvent.click(await screen.findByRole('button', { name: ar('admin.outages.record') }));
  return dialog(ar('admin.outages.dialog.title'));
}

type Form = Awaited<ReturnType<typeof form>>;

/** Writes the form's fields; a field left out keeps what it holds. */
function fill(
  box: Form,
  fields: {
    readonly startDate?: string;
    readonly startTime?: string;
    readonly endDate?: string;
    readonly endTime?: string;
    readonly zone?: string;
    readonly reason?: string;
  },
) {
  const labels = {
    startDate: 'admin.outages.dialog.startDate',
    startTime: 'admin.outages.dialog.startTime',
    endDate: 'admin.outages.dialog.endDate',
    endTime: 'admin.outages.dialog.endTime',
    zone: 'admin.outages.dialog.zone',
    reason: 'admin.outages.dialog.reason',
  } as const;
  for (const [field, value] of Object.entries(fields)) {
    fireEvent.change(box.getByLabelText(ar(labels[field as keyof typeof labels])), {
      target: { value },
    });
  }
}

const WHOLE = {
  startDate: '10112026',
  startTime: '15:30',
  endDate: '10/11/2026',
  endTime: '16:15',
  zone: 'Africa/Cairo',
  reason: '  صفحة حالة الخدمة أعلنت انقطاعًا  ',
} as const;

const press = (box: Form) =>
  fireEvent.click(box.getByRole('button', { name: ar('admin.outages.dialog.confirm') }));

describe('/outages, the list (FR-445)', () => {
  it('lists each window with its start, its end, its reason and who recorded it, in both languages', async () => {
    await inBothLocales(
      () => open(),
      async (t, locale) => {
        expect(await screen.findByText(t('admin.outages.lede'))).toBeTruthy();
        await rowOf(newest.reason);
        for (const column of ['start', 'end', 'reason', 'recordedBy'] as const) {
          expect(
            screen.getByRole('columnheader', { name: t(`admin.outages.columns.${column}`) }),
          ).toBeTruthy();
        }
        const zone = panelTimeZone();
        const at = (value: string) =>
          t('admin.common.dateTime', {
            date: dayMonthYear(value, locale, zone),
            time: timeOfDay(value, locale, zone),
          });
        const row = within(await rowOf(newest.reason));
        expect(row.getByText(at(newest.startsAt))).toBeTruthy();
        expect(row.getByText(at(newest.endsAt))).toBeTruthy();
        expect(row.getByText('سارة عادل')).toBeTruthy();
        expect(within(await rowOf(older.reason)).getByText('Omar Hassan')).toBeTruthy();
      },
    );
  });

  it('reads the first page with no cursor, then the next by the cursor the server wrote', async () => {
    const { api } = open();
    await rowOf(newest.reason);
    expect(api.sessions.outages.list.query).toHaveBeenLastCalledWith({});
    const pages = screen.getByRole('navigation', { name: ar('admin.common.a11y.pages') });
    fireEvent.click(within(pages).getByRole('button', { name: '2' }));
    await rowOf(oldest.reason);
    expect(api.sessions.outages.list.query).toHaveBeenLastCalledWith({ cursor: O1 });
  });

  it('says an empty list in words', async () => {
    const api = fakeApi();
    api.sessions.outages.list.query.mockResolvedValue({ items: [] });
    open(api);
    expect(await screen.findByText(ar('admin.outages.empty.title'))).toBeTruthy();
    expect(screen.getByText(ar('admin.outages.empty.text'))).toBeTruthy();
  });

  it('says a failed read with the page’s generic words', async () => {
    const api = fakeApi();
    api.sessions.outages.list.query.mockRejectedValue(new Error('offline'));
    open(api);
    expect(await screen.findByText(ar('admin.common.loadError.text'))).toBeTruthy();
  });
});

describe('/outages, the record (FR-445)', () => {
  it('asks for each end’s local date and time, the zone (the panel’s, named by its city) and a reason, and says what follows, in both languages', async () => {
    await inBothLocales(
      () => open(),
      async (t, locale) => {
        fireEvent.click(await screen.findByRole('button', { name: t('admin.outages.record') }));
        const box = await dialog(t('admin.outages.dialog.title'));
        expect(box.getByText(t('admin.outages.dialog.effect'))).toBeTruthy();
        for (const label of [
          'admin.outages.dialog.startDate',
          'admin.outages.dialog.startTime',
          'admin.outages.dialog.endDate',
          'admin.outages.dialog.endTime',
          'admin.outages.dialog.reason',
        ] as const) {
          expect(box.getByLabelText(t(label))).toBeTruthy();
        }
        const zone = panelTimeZone();
        expect((box.getByLabelText(t('admin.outages.dialog.zone')) as HTMLInputElement).value).toBe(
          zone,
        );
        expect(
          box.getByText(t('admin.outages.dialog.zoneHint', { city: cityName(zone, locale) })),
        ).toBeTruthy();
      },
    );
  });

  it('sends the window as local dates and times in the zone, the reason trimmed; says the sessions moved; reads the list and the queue again', async () => {
    const { api, queries } = open();
    api.sessions.outages.record.mutate.mockResolvedValue({
      outageId: O2,
      startsAt: '2026-11-10T13:30:00.000Z',
      endsAt: '2026-11-10T14:15:00.000Z',
      reclassified: 3,
    });
    await rowOf(newest.reason);
    queries.setQueryData(['review', 'list', null], { items: [] });
    const box = await form();
    fill(box, { ...WHOLE, startTime: '9:05', endTime: '14:05' });
    press(box);
    await waitFor(() =>
      expect(api.sessions.outages.record.mutate).toHaveBeenCalledWith({
        start: { localDate: '2026-11-10', localTime: '09:05' },
        end: { localDate: '2026-11-10', localTime: '14:05' },
        timezone: 'Africa/Cairo',
        reason: 'صفحة حالة الخدمة أعلنت انقطاعًا',
      }),
    );
    expect(await screen.findByText(ar('admin.outages.recorded', { count: 3 }))).toBeTruthy();
    expect(
      screen.queryByRole('heading', { level: 2, name: ar('admin.outages.dialog.title') }),
    ).toBeNull();
    await waitFor(() => expect(api.sessions.outages.list.query).toHaveBeenCalledTimes(2));
    expect(queries.getQueryState(['review', 'list', null])?.isInvalidated).toBe(true);
  });

  it.each([0, 1, 2])('says %i sessions moved in words, in both languages', async (count) => {
    await inBothLocales(
      () => {
        const opened = open();
        opened.api.sessions.outages.record.mutate.mockResolvedValue({
          outageId: O2,
          startsAt: '2026-11-10T13:30:00.000Z',
          endsAt: '2026-11-10T14:15:00.000Z',
          reclassified: count,
        });
        return opened;
      },
      async (t) => {
        fireEvent.click(await screen.findByRole('button', { name: t('admin.outages.record') }));
        const box = await dialog(t('admin.outages.dialog.title'));
        const label = (key: MessageKey) => box.getByLabelText(t(key));
        const write = (key: MessageKey, value: string) =>
          fireEvent.change(label(key), { target: { value } });
        write('admin.outages.dialog.startDate', WHOLE.startDate);
        write('admin.outages.dialog.startTime', WHOLE.startTime);
        write('admin.outages.dialog.endDate', WHOLE.endDate);
        write('admin.outages.dialog.endTime', WHOLE.endTime);
        write('admin.outages.dialog.reason', WHOLE.reason);
        fireEvent.click(box.getByRole('button', { name: t('admin.outages.dialog.confirm') }));
        expect(await screen.findByText(t('admin.outages.recorded', { count }))).toBeTruthy();
      },
    );
  });

  it.each([
    ['a blank reason', { reason: '   ' }],
    ['a start day not whole', { startDate: '1011202' }],
    ['an end day that does not exist', { endDate: '31/11/2026' }],
    ['a start time that does not exist', { startTime: '24:00' }],
    ['an end time not whole', { endTime: '16:' }],
    ['no zone', { zone: '  ' }],
  ] as const)('sends nothing with %s', async (_case, broken) => {
    const { api } = open();
    const box = await form();
    fill(box, { ...WHOLE, ...broken });
    press(box);
    await settle();
    expect(api.sessions.outages.record.mutate).not.toHaveBeenCalled();
  });

  it('says a day that does not exist and a time that does not exist beside their fields', async () => {
    open();
    const box = await form();
    fill(box, { ...WHOLE, endDate: '31/11/2026', startTime: '25:00' });
    expect(box.getByText(ar('admin.applications.detail.callDateInvalid'))).toBeTruthy();
    expect(box.getByText(ar('admin.outages.dialog.timeInvalid'))).toBeTruthy();
  });

  it.each([
    [
      'an end not after the start',
      refusal('VALIDATION_FAILED', [{ path: 'end', code: 'not_after_start' }]),
      'admin.outages.dialog.refused.endNotAfterStart',
    ],
    [
      'a zone the time package does not know',
      refusal('VALIDATION_FAILED', [{ path: 'timezone', code: 'unknown' }]),
      'admin.outages.dialog.refused.zoneUnknown',
    ],
    ['any other failure', new Error('offline'), 'admin.dialogs.submitError'],
  ] as const)('says %s in place, the form left open', async (_case, error, words) => {
    const { api } = open();
    api.sessions.outages.record.mutate.mockRejectedValue(error);
    const box = await form();
    fill(box, WHOLE);
    press(box);
    expect(await box.findByText(ar(words))).toBeTruthy();
    expect(screen.queryByText(ar('admin.outages.recorded', { count: 0 }))).toBeNull();
  });

  it('says the end refused beside the end field, and clears it once the end changes', async () => {
    const { api } = open();
    api.sessions.outages.record.mutate.mockRejectedValue(
      refusal('VALIDATION_FAILED', [{ path: 'end', code: 'not_after_start' }]),
    );
    const box = await form();
    fill(box, WHOLE);
    press(box);
    const words = await box.findByText(ar('admin.outages.dialog.refused.endNotAfterStart'));
    expect(words.closest('.field')).toBe(
      box.getByLabelText(ar('admin.outages.dialog.endTime')).closest('.field'),
    );
    fill(box, { endTime: '17:00' });
    expect(box.queryByText(ar('admin.outages.dialog.refused.endNotAfterStart'))).toBeNull();
  });
});

describe('004:T101: an outage is confirmed with its length', () => {
  const LONG = { ...WHOLE, startDate: '31/10/2026', endDate: '10/11/2026', endTime: '16:10' };
  const again = (box: Form) =>
    fireEvent.click(box.getByRole('button', { name: ar('admin.outages.dialog.confirmAgain') }));
  /** An instant as the dialog prints it, in the zone typed. */
  const at = (value: string, locale: 'ar' | 'en') =>
    translate(locale, 'admin.common.dateTime', {
      date: dayMonthYear(value, locale, 'Africa/Cairo'),
      time: timeOfDay(value, locale, 'Africa/Cairo'),
    });
  /** A text without the isolates around its values. */
  const bare = (text: string | null | undefined) => (text ?? '').replace(/[\u2066-\u2069]/g, '');
  const textOf = (box: Form) =>
    bare(
      box.getByLabelText(ar('admin.outages.dialog.zone')).closest('section.dialog')?.textContent,
    );

  function recording() {
    const opened = open();
    opened.api.sessions.outages.record.mutate.mockResolvedValue({
      outageId: O2,
      startsAt: '2026-11-10T13:30:00.000Z',
      endsAt: '2026-11-10T14:15:00.000Z',
      reclassified: 0,
    });
    return opened;
  }

  it('says that a record is final, before any field is written', async () => {
    open();
    const box = await form();
    expect(textOf(box)).toContain('لا يمكن التراجع عن تسجيل الانقطاع، ولا تعديل وقته بعد ذلك.');
  });

  it('40 minutes: the two ends and the length in words, sent by one press', async () => {
    const { api } = recording();
    const box = await form();
    fill(box, { ...WHOLE, endTime: '16:10' });
    const [from, to] = [at('2026-11-10T13:30:00Z', 'ar'), at('2026-11-10T14:10:00Z', 'ar')];
    expect(textOf(box)).toContain(bare(`من ${from} إلى ${to} · 40 دقيقة`));
    press(box);
    await waitFor(() => expect(api.sessions.outages.record.mutate).toHaveBeenCalledOnce());
  });

  it('10 days and 40 minutes: the first press warns and sends nothing, the second sends once', async () => {
    const { api } = recording();
    const box = await form();
    fill(box, LONG);
    expect(textOf(box)).toContain('· 10 أيام و40 دقيقة');
    expect(textOf(box)).not.toContain('هذا انقطاع طويل');
    press(box);
    await settle();
    expect(api.sessions.outages.record.mutate).not.toHaveBeenCalled();
    expect(textOf(box)).toContain('هذا انقطاع طويل: 10 أيام و40 دقيقة.');
    expect(textOf(box)).not.toContain('نهاية الانقطاع بعد الوقت الحالي');
    expect(box.queryByRole('button', { name: ar('admin.outages.dialog.confirm') })).toBeNull();
    again(box);
    await waitFor(() => expect(api.sessions.outages.record.mutate).toHaveBeenCalledOnce());
  });

  it('says the window and the long warning in English', async () => {
    setLocale('en');
    open();
    const en = (key: MessageKey) => translate('en', key);
    fireEvent.click(await screen.findByRole('button', { name: en('admin.outages.record') }));
    const box = await dialog(en('admin.outages.dialog.title'));
    for (const field of [
      'startDate',
      'startTime',
      'endDate',
      'endTime',
      'zone',
      'reason',
    ] as const) {
      fireEvent.change(box.getByLabelText(en(`admin.outages.dialog.${field}`)), {
        target: { value: LONG[field] },
      });
    }
    const said = () =>
      bare(
        box.getByLabelText(en('admin.outages.dialog.zone')).closest('section.dialog')?.textContent,
      );
    const [from, to] = [at('2026-10-31T13:30:00Z', 'en'), at('2026-11-10T14:10:00Z', 'en')];
    expect(said()).toContain(bare(`From ${from} to ${to} · 10 days and 40 minutes`));
    fireEvent.click(box.getByRole('button', { name: en('admin.outages.dialog.confirm') }));
    expect(said()).toContain('This is a long outage: 10 days and 40 minutes.');
  });

  it('6 hours exactly are not long: one press', async () => {
    const { api } = recording();
    const box = await form();
    fill(box, { ...WHOLE, endTime: '21:30' });
    expect(textOf(box)).toContain('· 6 ساعات');
    press(box);
    await waitFor(() => expect(api.sessions.outages.record.mutate).toHaveBeenCalledOnce());
  });

  it('an end still to come is asked about again, and a long one says both', async () => {
    const { api } = recording();
    const box = await form();
    const day = (days: number) =>
      todayIn('Africa/Cairo', new Date(addDays(new Date(), days)))
        .split('-')
        .reverse()
        .join('/');
    fill(box, { ...WHOLE, startDate: day(1), endDate: day(1) });
    press(box);
    await settle();
    expect(api.sessions.outages.record.mutate).not.toHaveBeenCalled();
    expect(textOf(box)).toContain('نهاية الانقطاع بعد الوقت الحالي.');
    expect(textOf(box)).not.toContain('هذا انقطاع طويل');
    fill(box, { endDate: day(3) });
    press(box);
    await settle();
    expect(textOf(box)).toContain('نهاية الانقطاع بعد الوقت الحالي.');
    expect(textOf(box)).toContain('هذا انقطاع طويل');
    again(box);
    await waitFor(() => expect(api.sessions.outages.record.mutate).toHaveBeenCalledOnce());
  });

  it.each([
    ['the end’s time', { endTime: '16:20' }],
    ['the zone', { zone: 'Asia/Riyadh' }],
    ['the reason', { reason: 'سبب آخر' }],
  ] as const)(
    'a change to %s after the first press is asked about again',
    async (_case, changed) => {
      const { api } = recording();
      const box = await form();
      fill(box, LONG);
      press(box);
      expect(textOf(box)).toContain('هذا انقطاع طويل');
      fill(box, changed);
      expect(textOf(box)).not.toContain('هذا انقطاع طويل');
      press(box);
      await settle();
      expect(api.sessions.outages.record.mutate).not.toHaveBeenCalled();
      expect(textOf(box)).toContain('هذا انقطاع طويل');
    },
  );

  it.each([
    ['an end not after the start', { endTime: '15:30' }],
    ['a zone nobody knows', { zone: 'Africa/Nowhere' }],
  ] as const)(
    'writes no window for %s, and the server judges it as before',
    async (_case, broken) => {
      const { api } = recording();
      const box = await form();
      fill(box, { ...WHOLE, ...broken });
      expect(textOf(box)).not.toContain(' · ');
      press(box);
      await waitFor(() => expect(api.sessions.outages.record.mutate).toHaveBeenCalledOnce());
    },
  );
});

describe('T058: RATE_LIMITED on /outages', () => {
  it('the list says when to try again', async () => {
    const api = fakeApi();
    api.sessions.outages.list.query.mockRejectedValue(
      refusal('RATE_LIMITED', [{ path: 'retryAfterSeconds', code: '61' }]),
    );
    open(api);
    expect(await screen.findByText(ar('admin.common.rateLimitedIn', { count: 2 }))).toBeTruthy();
    expect(screen.queryByText(ar('admin.common.loadError.text'))).toBeNull();
  });

  it('the record says to wait a little when no time is given, the form left open', async () => {
    const { api } = open();
    api.sessions.outages.record.mutate.mockRejectedValue(refusal('RATE_LIMITED'));
    const box = await form();
    fill(box, WHOLE);
    press(box);
    expect(await box.findByText(ar('admin.common.rateLimited'))).toBeTruthy();
    expect(box.queryByText(ar('admin.dialogs.submitError'))).toBeNull();
  });
});
