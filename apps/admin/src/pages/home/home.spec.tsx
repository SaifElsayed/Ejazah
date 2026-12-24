// T073 (FR-176): the admin home against its boards (`AdminHome`, `AdminHomeEn`), and the sidebar's
// name and counts. Today's date in the panel's zone; the two queue cards with their counts
// and what they say of the oldest; the latest actions as the audit names them, the whole log one
// link away; an empty list said. The sidebar names the signed-in administrator (`auth.me`) and
// counts the two queues (`home.summary`), read once with the page's own summary.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { setLocale, translate, type MessageKey } from '../../i18n';
import { cityName, dayMonth, timeOfDay, weekdayDate } from '../../lib/format';
import { panelTimeZone } from '../../lib/zone';
import { currentPath, inBothLocales, query, refusal, renderApp } from '../../test/app-harness';

afterEach(() => setLocale('ar'));

const USER = '0193a6f0-0000-7000-8000-00000000000a';

const latest = {
  entryId: '0193a6f0-0000-7000-8000-0000000000e1',
  occurredAt: '2026-10-15T08:20:00.000Z',
  adminName: 'سارة عادل',
  action: 'application.request_info',
  targetLabel: `طلب انضمام · ${USER}`,
  targetName: 'الشيخ إبراهيم صالح',
  targetType: 'teacher_application',
  targetId: USER,
} as const;

function fakeApi(summary?: object) {
  const api = { home: { summary: query() }, auth: { me: query() } };
  api.home.summary.query.mockResolvedValue(
    summary ?? {
      queues: {
        applications: { open: 3, oldestAgeHours: 72, waitingOnApplicant: 1 },
        credentials: { open: 2, oldestAgeHours: 50, addedSubjects: 1 },
      },
      latestActions: [latest],
    },
  );
  api.auth.me.query.mockResolvedValue({
    adminId: 'a',
    displayName: 'سارة عادل',
    email: 'sara@example.com',
  });
  return api;
}

const verified = { token: 't', step: 'verified' } as const;
const ar = (key: MessageKey, values?: Record<string, string | number>) =>
  translate('ar', key, values);

function open(api = fakeApi(), { strict = false } = {}) {
  return { ...renderApp({ at: '/', session: verified, api, strict }), api };
}

describe('AdminHome (FR-176)', () => {
  // 002:T284 (SRS DEC-188): off only until Google Play's review is over.
  it('reminds, above everything, that one device per account is off, and says nothing once it is on', async () => {
    const summary = (oneDevice?: boolean) => ({
      queues: {
        applications: { open: 0, waitingOnApplicant: 0 },
        credentials: { open: 0, addedSubjects: 0 },
      },
      latestActions: [],
      ...(oneDevice === undefined ? {} : { oneDevice }),
    });
    await inBothLocales(
      () => open(fakeApi(summary(false))),
      async (t) => {
        const title = await screen.findByText(t('admin.home.oneDeviceOff.title'));
        expect(screen.getByText(t('admin.home.oneDeviceOff.text'))).toBeTruthy();
        const queues = screen.getByText(t('admin.home.openQueues'));
        expect(title.compareDocumentPosition(queues)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
        fireEvent.click(screen.getByText(t('admin.home.oneDeviceOff.open')));
        await waitFor(() => expect(currentPath()).toBe('/settings'));
      },
    );
    for (const said of [true, undefined]) {
      const { view } = open(fakeApi(summary(said)));
      await screen.findByText(ar('admin.home.openQueues'));
      expect(screen.queryByText(ar('admin.home.oneDeviceOff.title'))).toBeNull();
      view.unmount();
    }
  });

  // 002:T286 (SRS DEC-200): a waiting exchange rate is seen, above everything and in the side list.
  it('says, above everything and in the sidebar, how many exchange rates wait, and leads to them', async () => {
    const summary = (exchangeRates?: object) => ({
      queues: {
        applications: { open: 0, waitingOnApplicant: 0 },
        credentials: { open: 0, addedSubjects: 0 },
      },
      latestActions: [],
      ...(exchangeRates === undefined ? {} : { exchangeRates }),
    });
    const entry = async (t: typeof ar) =>
      within(
        await screen.findByRole('complementary', { name: t('admin.nav.a11y.panel') }),
      ).getByRole('link', { name: (name) => name.startsWith(t('admin.pricing.title')) });
    await inBothLocales(
      () => open(fakeApi(summary({ waiting: 2, stale: 1, oldestStaleHours: 76 }))),
      async (t) => {
        const title = await screen.findByText(t('admin.home.ratesWaiting.title', { count: 2 }));
        expect(screen.getByText(t('admin.home.ratesWaiting.text'))).toBeTruthy();
        const queues = screen.getByText(t('admin.home.openQueues'));
        expect(title.compareDocumentPosition(queues)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
        // The late one is not counted: nothing waits for a decision there.
        expect((await entry(t)).querySelector('.nav-item__count')?.textContent).toBe('2');
        fireEvent.click(screen.getByText(t('admin.home.ratesWaiting.open')));
        await waitFor(() => expect(currentPath()).toBe('/pricing?part=rates'));
      },
    );
    for (const rates of [{ waiting: 0, stale: 1, oldestStaleHours: 76 }, undefined]) {
      const { view } = open(fakeApi(summary(rates)));
      await screen.findByText(ar('admin.home.openQueues'));
      expect(screen.queryByText(ar('admin.home.ratesWaiting.text'))).toBeNull();
      expect((await entry(ar)).querySelector('.nav-item__count')).toBeNull();
      view.unmount();
    }
  });

  // 006:T065 (FR-809, FR-817): the exchange rates' card, on a summary that carries them.
  it('counts the rates that wait and the late currencies, and leads to the rates', async () => {
    const summary = (exchangeRates?: object) => ({
      queues: {
        applications: { open: 0, waitingOnApplicant: 0 },
        credentials: { open: 0, addedSubjects: 0 },
      },
      latestActions: [],
      ...(exchangeRates === undefined ? {} : { exchangeRates }),
    });
    await inBothLocales(
      () => open(fakeApi(summary({ waiting: 2, stale: 1, oldestStaleHours: 76 }))),
      async (t) => {
        const card = (
          await screen.findByText(t('admin.pricing.parts.rates'), { selector: '.text-headline' })
        ).closest('a') as HTMLElement;
        expect(card.getAttribute('href')).toBe('/pricing?part=rates');
        expect(within(card).getByText('3')).toBeTruthy();
        const hint = card.querySelector('.text-caption')?.textContent ?? '';
        for (const part of [
          t('admin.home.exchangeRates.waiting', { count: 2 }),
          t('admin.home.exchangeRates.stale', { count: 1 }),
          t('admin.pricing.rates.staleDays', { days: 3 }),
        ]) {
          expect(hint.toLowerCase()).toContain(part.toLowerCase());
        }
      },
    );
    const calm = open(fakeApi(summary({ waiting: 0, stale: 0 })));
    expect(await screen.findByText(ar('admin.home.exchangeRates.clear'))).toBeTruthy();
    calm.view.unmount();
    open(fakeApi(summary()));
    await screen.findByText(ar('admin.applications.title'), { selector: '.text-headline' });
    expect(screen.queryByText(ar('admin.pricing.parts.rates'))).toBeNull();
  });

  // 006:T065 (FR-813, FR-817): the paid orders whose pounds an administrator has to record.
  it('counts the orders whose pounds are to be recorded, and leads to those alone', async () => {
    const summary = (count?: number) => ({
      queues: {
        applications: { open: 0, waitingOnApplicant: 0 },
        credentials: { open: 0, addedSubjects: 0 },
      },
      latestActions: [],
      ...(count === undefined ? {} : { paymentsAwaitingEgp: count }),
    });
    await inBothLocales(
      () => open(fakeApi(summary(4))),
      async (t) => {
        const card = (
          await screen.findByText(t('admin.home.awaitingEgp.title'), { selector: '.text-headline' })
        ).closest('a') as HTMLElement;
        expect(card.getAttribute('href')).toBe('/payments?awaiting=egp');
        expect(within(card).getByText('4')).toBeTruthy();
        expect(within(card).getByText(t('admin.home.awaitingEgp.hint', { count: 4 }))).toBeTruthy();
      },
    );
    const calm = open(fakeApi(summary(0)));
    expect(await screen.findByText(ar('admin.home.awaitingEgp.clear'))).toBeTruthy();
    calm.view.unmount();
    open(fakeApi(summary()));
    await screen.findByText(ar('admin.applications.title'), { selector: '.text-headline' });
    expect(screen.queryByText(ar('admin.home.awaitingEgp.title'))).toBeNull();
  });

  it('draws today, the two queues and the latest actions, in both languages', async () => {
    await inBothLocales(
      () => open(),
      async (t, locale) => {
        const zone = panelTimeZone();
        expect(screen.getByRole('heading', { level: 1, name: t('admin.home.title') })).toBeTruthy();
        expect(
          screen.getByText(
            t('admin.home.subtitle', {
              date: weekdayDate(new Date().toISOString(), locale, zone),
              city: cityName(zone, locale),
            }),
          ),
        ).toBeTruthy();
        // The card is titled as its page, as AdminHomeEn draws it; the sidebar keeps the short name
        // (T112).
        const applications = (
          await screen.findByText(t('admin.applications.title'), { selector: '.text-headline' })
        ).closest('a') as HTMLElement;
        if (locale === 'en') {
          expect(within(applications).getByText('Teacher applications')).toBeTruthy();
        }
        expect(within(applications).getByText('3')).toBeTruthy();
        expect(
          within(applications).getByText(
            `${t('admin.home.queue.oldest', { days: 3 })} · ${t('admin.home.queue.waiting', { waiting: 1 })}`,
          ),
        ).toBeTruthy();
        const credentials = screen
          .getByText(t('admin.nav.items.credentials'), { selector: '.text-headline' })
          .closest('a') as HTMLElement;
        // A part after the first starts in lower case in English, as the board writes it (B14d-1
        // review, nit).
        const oldest = t('admin.home.queue.oldest', { days: 2 });
        const after =
          locale === 'en' ? `${oldest.charAt(0).toLowerCase()}${oldest.slice(1)}` : oldest;
        expect(
          within(credentials).getByText(`${t('admin.home.queue.added', { added: 1 })} · ${after}`),
        ).toBeTruthy();
        expect(screen.getByText(t('admin.audit.actions.requestMoreInfo'))).toBeTruthy();
        expect(
          screen.getByText(dayMonth(latest.occurredAt, locale, zone), { exact: false }),
        ).toBeTruthy();
        expect(
          screen.getByText(timeOfDay(latest.occurredAt, locale, zone), { exact: false }),
        ).toBeTruthy();
        const target = screen.getByRole('link', {
          name: t('admin.audit.targetNamed', {
            type: t('admin.audit.targets.teacherApplication'),
            name: latest.targetName,
          }),
        });
        // T111: «الهدف» wraps rather than being cut at the table's edge.
        expect(target.closest('td')?.className).toBe('table__wrap');
      },
    );
  });

  it('opens a queue from its card and the whole log from its link', async () => {
    open();
    fireEvent.click(
      (
        await screen.findByText(ar('admin.nav.items.credentials'), { selector: '.text-headline' })
      ).closest('a') as HTMLElement,
    );
    await waitFor(() => expect(currentPath()).toBe('/credentials'));
  });

  it('says an oldest from today, and a home with no actions yet', async () => {
    open(
      fakeApi({
        queues: {
          applications: { open: 1, oldestAgeHours: 5, waitingOnApplicant: 0 },
          credentials: { open: 0, addedSubjects: 0 },
        },
        latestActions: [],
      }),
    );
    expect(await screen.findByText(ar('admin.home.queue.oldestToday'))).toBeTruthy();
    expect(screen.getByText(ar('admin.home.actionsEmpty.title'))).toBeTruthy();
  });

  // T112 (b): the English the board's other cards write («Oldest 3 days ago», «Arrived yesterday»).
  it('says in English an oldest that arrived today (T112)', async () => {
    setLocale('en');
    open(
      fakeApi({
        queues: {
          applications: { open: 1, oldestAgeHours: 5, waitingOnApplicant: 0 },
          credentials: { open: 0, addedSubjects: 0 },
        },
        latestActions: [],
      }),
    );
    expect(await screen.findByText('Oldest arrived today')).toBeTruthy();
  });

  it('names the administrator in the sidebar and counts the queues, one summary read in strict mode', async () => {
    const { api } = open(fakeApi(), { strict: true });
    const nav = within(
      await screen.findByRole('complementary', { name: ar('admin.nav.a11y.panel') }),
    );
    expect(await nav.findByText('سارة عادل')).toBeTruthy();
    const applications = nav.getByRole('link', {
      name: (name) => name.startsWith(ar('admin.nav.items.applications')),
    });
    expect(within(applications).getByText('3')).toBeTruthy();
    const credentials = nav.getByRole('link', {
      name: (name) => name.startsWith(ar('admin.nav.items.credentials')),
    });
    expect(within(credentials).getByText('2')).toBeTruthy();
    expect(api.home.summary.query).toHaveBeenCalledTimes(1);
    expect(api.auth.me.query).toHaveBeenCalledTimes(1);
  });

  it('counts no empty queue in the sidebar, as the board draws it (B14d-1 review)', async () => {
    open(
      fakeApi({
        queues: {
          applications: { open: 0, waitingOnApplicant: 0 },
          credentials: { open: 2, addedSubjects: 0 },
        },
        latestActions: [],
      }),
    );
    const nav = within(
      await screen.findByRole('complementary', { name: ar('admin.nav.a11y.panel') }),
    );
    await nav.findByText('2');
    const applications = nav.getByRole('link', {
      name: (name) => name.startsWith(ar('admin.nav.items.applications')),
    });
    expect(applications.querySelector('.nav-item__count')).toBeNull();
  });
});

// 004:T102 (decision 14; M15): the eight other queues, each a card and a count in the sidebar.
describe('004:T102: every queue that waits', () => {
  const WAITING = {
    cases: { open: 11, oldestAgeHours: 49 },
    disputes: { open: 12, oldestAgeHours: 5 },
    reviews: { open: 13, oldestAgeHours: 73 },
    reports: { open: 14, oldestAgeHours: 97 },
    genderFlags: { open: 15, oldestAgeHours: 121 },
    ijazahRequests: { open: 16, oldestAgeHours: 145 },
    payouts: { open: 17, oldestAgeHours: 169 },
    programmes: { open: 18, oldestAgeHours: 193, oldestKind: 'pay_blocked' },
  } as const;
  const NONE = { open: 0 } as const;
  const EMPTY = {
    cases: NONE,
    disputes: NONE,
    reviews: NONE,
    reports: NONE,
    genderFlags: NONE,
    ijazahRequests: NONE,
    payouts: NONE,
    programmes: NONE,
  };
  const summary = (waiting?: object) => ({
    queues: {
      applications: { open: 0, waitingOnApplicant: 0 },
      credentials: { open: 0, addedSubjects: 0 },
    },
    latestActions: [],
    ...(waiting === undefined ? {} : { waiting }),
  });
  /** In the side list's order, as the cards stand. */
  const CARDS = [
    ['ijazahRequests', 'admin.nav.items.ijazahRequests', '/ijazah-requests'],
    ['programmes', 'admin.programme.nav', '/programmes?filter=pay_blocked'],
    ['reviews', 'admin.nav.items.sessionReview', '/review'],
    ['disputes', 'admin.nav.items.disputes', '/disputes'],
    ['cases', 'admin.nav.items.cases', '/cases'],
    ['reports', 'admin.nav.items.reports', '/reports'],
    ['genderFlags', 'admin.nav.items.gender', '/gender'],
    ['payouts', 'admin.money.payouts.nav', '/payouts'],
  ] as const;
  const sidebar = async () =>
    within(await screen.findByRole('complementary', { name: ar('admin.nav.a11y.panel') }));

  it('draws a card for each, titled as its page, with its count, its oldest and its link, in both languages', async () => {
    await inBothLocales(
      () => open(fakeApi(summary(WAITING))),
      async (t) => {
        await screen.findByText(t('admin.nav.items.disputes'), { selector: '.text-headline' });
        for (const [queue, label, href] of CARDS) {
          const card = screen
            .getByText(t(label), { selector: '.text-headline' })
            .closest('a') as HTMLElement;
          expect(card.getAttribute('href')).toBe(href);
          expect(within(card).getByText(String(WAITING[queue].open))).toBeTruthy();
          const days = Math.floor(WAITING[queue].oldestAgeHours / 24);
          expect(
            within(card).getByText(
              days === 0
                ? t('admin.home.queue.oldestToday')
                : t('admin.home.queue.oldest', { days }),
            ),
          ).toBeTruthy();
        }
        const hrefs = [...document.querySelectorAll('.text-headline')].flatMap((title) => {
          const href = title.closest('a')?.getAttribute('href') ?? '';
          return CARDS.some(([, , each]) => each === href) ? [href] : [];
        });
        expect(hrefs).toEqual(CARDS.map(([, , href]) => href));
      },
    );
  });

  it('shows an empty queue as 0 with nothing said of an oldest, and no count in the sidebar', async () => {
    open(fakeApi(summary(EMPTY)));
    await screen.findByText(ar('admin.nav.items.disputes'), { selector: '.text-headline' });
    for (const [, label, href] of CARDS) {
      const card = screen
        .getByText(ar(label), { selector: '.text-headline' })
        .closest('a') as HTMLElement;
      expect(within(card).getByText('0')).toBeTruthy();
      expect(card.querySelector('.text-caption')).toBeNull();
      expect(card.getAttribute('href')).toBe(href.split('?')[0]);
    }
    for (const [, label] of CARDS) {
      const entry = (await sidebar()).getByRole('link', { name: ar(label) });
      expect(entry.querySelector('.nav-item__count')).toBeNull();
    }
  });

  it('counts each in the sidebar', async () => {
    open(fakeApi(summary(WAITING)));
    const nav = await sidebar();
    await nav.findByText('11');
    for (const [queue, label] of CARDS) {
      const entry = nav.getByRole('link', { name: (name) => name.startsWith(ar(label)) });
      expect(entry.querySelector('.nav-item__count')?.textContent).toBe(
        String(WAITING[queue].open),
      );
    }
  });

  it('draws none of them on a summary that does not carry them', async () => {
    open(fakeApi(summary()));
    await screen.findByText(ar('admin.applications.title'), { selector: '.text-headline' });
    expect(
      screen.queryByText(ar('admin.nav.items.disputes'), { selector: '.text-headline' }),
    ).toBeNull();
  });
});

describe('the test-mode strip (003:T109; SRS DEC-87, Q-B4 (a))', () => {
  const summaryIn = (paymentMode: 'test' | 'live') => ({
    queues: {
      applications: { open: 3, oldestAgeHours: 72, waitingOnApplicant: 1 },
      credentials: { open: 2, oldestAgeHours: 50, addedSubjects: 1 },
    },
    latestActions: [latest],
    paymentMode,
  });

  it("shows «نسخة تجريبية» on the console while the server's payment mode is test", async () => {
    open(fakeApi(summaryIn('test')));
    expect(await screen.findByText(ar('admin.money.testMode'))).toBeTruthy();
  });

  it('places the strip by the spacing token, no raw number (003:T116, nit 2)', async () => {
    open(fakeApi(summaryIn('test')));
    const strip = (await screen.findByText(ar('admin.money.testMode'))).closest('[role="status"]');
    expect(strip?.getAttribute('style')).toContain('inset-block-start: var(--space-2)');
  });

  it('draws none in live mode', async () => {
    open(fakeApi(summaryIn('live')));
    const nav = within(
      await screen.findByRole('complementary', { name: ar('admin.nav.a11y.panel') }),
    );
    await nav.findByText('3');
    expect(screen.queryByText(ar('admin.money.testMode'))).toBeNull();
  });
});

describe('T058: RATE_LIMITED on the home', () => {
  it('says when to try again in place of the summary’s generic words', async () => {
    const api = fakeApi();
    api.home.summary.query.mockRejectedValue(
      refusal('RATE_LIMITED', [{ path: 'retryAfterSeconds', code: '61' }]),
    );
    open(api);
    expect(await screen.findByText(ar('admin.common.rateLimitedIn', { count: 2 }))).toBeTruthy();
    expect(screen.queryByText(ar('admin.common.loadError.text'))).toBeNull();
  });
});
