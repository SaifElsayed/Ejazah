// R1 T205 as amended (the owner's Q1 (a) of 2026-12-13; SRS FR-AUTH-11, DEC-143; the reviewer's
// refinements (2) and «the cap's reach», 2026-12-13): the settings page shows, by `terms_version`, the
// accounts mailed, those still to mail and the next run, and warns when those still to mail are above
// the daily cap × the days left. With the mail switched off it says no run is coming; with no notice
// answered, nothing is drawn.
import { screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { dayMonthYear, timeOfDay } from '../../lib/format';
import { panelTimeZone } from '../../lib/zone';
import { inBothLocales, query, renderApp, type Translate } from '../../test/app-harness';

const NOTICE = {
  version: '2026-12',
  effectiveOn: '2026-12-27T09:30:00Z',
  mailed: 120,
  toMail: 300,
  dailyCap: 50,
  daysLeft: 9,
  nextRunAt: '2026-12-13T10:20:00.000Z',
  capWarning: false,
};

function open(termsNotice?: typeof NOTICE | null) {
  const api = {
    settings: { list: query(), update: query() },
    home: { summary: query() },
    auth: { me: query() },
  };
  api.settings.list.query.mockResolvedValue({
    items: [],
    ...(termsNotice === undefined ? {} : { termsNotice }),
  });
  api.auth.me.query.mockResolvedValue({ adminId: 'a', displayName: 'سارة عادل', email: 'a@b.c' });
  return renderApp({ at: '/settings', session: { token: 't', step: 'verified' }, api });
}

async function section(t: Translate) {
  return within(await screen.findByRole('region', { name: t('admin.settings.termsNotice.title') }));
}

describe('the Terms notice on the settings page (R1 T205 as amended)', () => {
  it('shows the version and its day, the accounts mailed, those still to mail and the next run, in both languages', async () => {
    await inBothLocales(
      () => ({ view: open(NOTICE).view }),
      async (t, locale) => {
        const zone = panelTimeZone();
        const notice = await section(t);
        expect(
          notice.getByText(
            t('admin.settings.termsNotice.lede', {
              version: '2026-12',
              day: dayMonthYear(NOTICE.effectiveOn, locale, zone),
            }),
          ),
        ).toBeTruthy();
        expect(
          notice.getByText(t('admin.settings.termsNotice.mailed', { count: 120 })),
        ).toBeTruthy();
        expect(
          notice.getByText(t('admin.settings.termsNotice.toMail', { count: 300 })),
        ).toBeTruthy();
        expect(
          notice.getByText(
            t('admin.settings.termsNotice.nextRun', {
              day: dayMonthYear(NOTICE.nextRunAt, locale, zone),
              time: timeOfDay(NOTICE.nextRunAt, locale, zone),
            }),
          ),
        ).toBeTruthy();
        expect(notice.queryByText(t('admin.settings.termsNotice.mailOff'))).toBeNull();
        expect(notice.queryByRole('alert')).toBeNull();
      },
    );
  });

  it('warns when those still to mail are above the cap × the days left, naming the numbers, in both languages', async () => {
    await inBothLocales(
      () => ({ view: open({ ...NOTICE, toMail: 451, capWarning: true }).view }),
      async (t) => {
        const notice = await section(t);
        expect(
          notice.getByText(
            t('admin.settings.termsNotice.capWarning', {
              toMail: 451,
              cap: 50,
              days: 9,
              reach: 450,
            }),
          ),
        ).toBeTruthy();
      },
    );
  });

  it('says no run is coming while the mail is switched off, in both languages', async () => {
    await inBothLocales(
      () => ({ view: open({ ...NOTICE, nextRunAt: null as never }).view }),
      async (t) => {
        const notice = await section(t);
        expect(notice.getByText(t('admin.settings.termsNotice.mailOff'))).toBeTruthy();
      },
    );
  });

  it('draws nothing when the list answers no notice', async () => {
    open();
    await screen.findByText('سارة عادل').catch(() => undefined);
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(screen.queryByRole('region', { name: /الشروط/u })).toBeNull();
  });
});
