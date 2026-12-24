// 006:T031 (B-FA; FR-735 to FR-737, FR-759; the conflict check's §2.7 and §2.8; the owner's Q-1 (a),
// Q-2 (c), Q-12 (a), Q-f6 of 2026-12-01): «العروض المجانية» on `/programmes`, in both languages.
// The section explains itself; each track's offer is on (since when, until which end date) or off,
// with the act it takes (turn on while off, turn off while on, never both). The offers newest first:
// each with its track, start, period (the owner's name and N), end date, state (on, turned off by
// hand, ended on its end date) and the numbers it started with (0 as «no limit»); pages by the
// server's cursor. The turn-on's three steps: the period as three named radio buttons, each with its
// dated example line, N (1 to 365) for the two that have it, the optional end date (today or later);
// the typed word in the panel's language; the window with the numbers in force now, the period and
// the end date chosen, and a fee of 0 warned; then `freeOffers.start` once with a key. The turn-off's
// three steps likewise, `freeOffers.end`. Each refusal in its own words. Lane a's Q-a2 (the owner's
// «موافق»): an offer ended on its end date reads «انتهى في تاريخ النهاية الذي حدده <اسم المشرف>», the
// offer's `startedByName`; an older answer with no name keeps the date's words.
import { freeOfferEndWord, freeOfferStartWord } from '@ijazah/contracts/admin';
import { addHours } from '@ijazah/time';
import { usdCents } from '@ijazah/money';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { type MessageKey, setLocale, translate } from '../../i18n';
import { dayMonthYear, formatDollars } from '../../lib/format';
import { panelTimeZone } from '../../lib/zone';
import { inBothLocales, refusal, type Translate } from '../../test/app-harness';
import { ADMIN, daysAgo, fakeApi, openPage } from './programmes-fixtures';

afterEach(() => setLocale('ar'));

const ar: Translate = (key, values) => translate('ar', key, values);

const OFFER_OPEN = '0193a6f0-0000-7000-8000-0000000000b1';
const OFFER_HAND = '0193a6f0-0000-7000-8000-0000000000b2';
const OFFER_DATE = '0193a6f0-0000-7000-8000-0000000000b3';
const OFFER_NEXT = '0193a6f0-0000-7000-8000-0000000000b4';
const ENDS_AT = '2026-12-31T21:59:59.999Z';

/** An offer as the server answers it; `more` may add or override any field (`startedByName` included). */
type OfferFixture = Record<string, unknown> & {
  readonly startedAt: string;
  readonly endedAt: string | null;
};

const offerOf = (more: Record<string, unknown>): OfferFixture => ({
  offerId: OFFER_OPEN,
  track: 'recitation',
  startedAt: daysAgo(2),
  startedBy: ADMIN,
  endsAt: null,
  endedAt: null,
  endedBy: null,
  endReason: null,
  periodMode: 'same_day_for_all',
  periodDays: 30,
  startedWith: { count: 1, everyDays: 0, dailyCap: 20 },
  ...more,
});

const OPEN = offerOf({ endsAt: ENDS_AT });
const HAND = offerOf({
  offerId: OFFER_HAND,
  track: 'ijazah_track',
  startedAt: daysAgo(20),
  endedAt: daysAgo(10),
  endedBy: ADMIN,
  endReason: 'admin',
  periodMode: 'days_from_signup',
  periodDays: 14,
  startedWith: { count: 2, everyDays: 7, dailyCap: 0 },
});
/** The administrator who turned the end-dated offer on (`startedByName`, Q-a2). */
const STARTER = 'منى فؤاد';
const BY_DATE = offerOf({
  offerId: OFFER_DATE,
  startedByName: STARTER,
  startedAt: daysAgo(40),
  endsAt: daysAgo(5),
  endedAt: daysAgo(5),
  endReason: 'end_date',
  periodMode: 'none',
  periodDays: null,
});

const settingOf = (key: string, value: number) => ({
  key,
  value,
  default: value,
  bounds: { shape: 'number', value: { min: 0, minExclusive: false, max: 10_000 } },
  unit: 'count',
  group: 'booking',
  srsRow: '§3.14',
});

/** The recitation track's numbers now: 1 each, every 3 days, no cap, fees $2 in Egypt and $6 elsewhere. */
const NUMBERS = [
  settingOf('free_assessment_count_recitation', 1),
  settingOf('free_assessment_every_days_recitation', 3),
  settingOf('free_assessment_daily_cap_recitation', 0),
  settingOf('recitation_assessment_price_egypt_usd_cents', 200),
  settingOf('recitation_assessment_price_usd_cents', 600),
  settingOf('free_assessment_count_ijazah', 2),
  settingOf('free_assessment_every_days_ijazah', 0),
  settingOf('free_assessment_daily_cap_ijazah', 10),
  settingOf('assessment_price_egypt_usd_cents', 300),
  settingOf('assessment_price_usd_cents', 550),
];

function offersApi(items: readonly unknown[] = [OPEN, HAND, BY_DATE], settings = NUMBERS) {
  const api = fakeApi();
  api.freeOffers.list.query.mockImplementation(async (input) =>
    (input as { cursor?: string } | undefined)?.cursor === OFFER_DATE
      ? { items: [offerOf({ offerId: OFFER_NEXT, endedAt: daysAgo(60), endReason: 'admin' })] }
      : { items, nextCursor: OFFER_DATE },
  );
  api.freeOffers.start.mutate.mockResolvedValue(OPEN);
  api.freeOffers.end.mutate.mockResolvedValue(OPEN);
  api.settings.list.query.mockResolvedValue({ items: settings });
  return api;
}

async function section(t: Translate = ar) {
  return within(await screen.findByRole('region', { name: t('admin.freeOffers.title') }));
}

/** The list's row of the offer started `days` days ago (its start cell). */
async function offerRow(t: Translate, locale: 'ar' | 'en', startedAt: string) {
  const region = await section(t);
  const start = dayMonthYear(startedAt, locale, panelTimeZone());
  // The whole date of the row's start cell, never a part of it: «2 نوفمبر 2026» is inside «22 نوفمبر 2026».
  const cells = await region.findAllByText(start);
  return within(cells.map((cell) => cell.closest('tr')).find(Boolean) as HTMLElement);
}

const turnOnOf = (t: Translate, track: MessageKey) =>
  t('admin.freeOffers.turnOnA11y', { track: t(track) });
const turnOffOf = (t: Translate, track: MessageKey) =>
  t('admin.freeOffers.turnOffA11y', { track: t(track) });

describe('«العروض المجانية»: the section (FR-759)', () => {
  it('explains itself, and says each track on or off with its act, in both languages', async () => {
    await inBothLocales(
      () => openPage(offersApi()),
      async (t, locale) => {
        const region = await section(t);
        expect(region.getByText(t('admin.freeOffers.lede'))).toBeTruthy();
        // Recitation is on: since when, until its end date; it offers the turn-off only.
        expect(
          await region.findByRole('button', {
            name: turnOffOf(t, 'admin.freeOffers.track.recitation'),
          }),
        ).toBeTruthy();
        expect(
          region.queryByRole('button', { name: turnOnOf(t, 'admin.freeOffers.track.recitation') }),
        ).toBeNull();
        expect(
          region.getByText(
            t('admin.freeOffers.openSince', {
              date: dayMonthYear(OPEN.startedAt, locale, panelTimeZone()),
            }),
          ),
        ).toBeTruthy();
        expect(
          region.getByText(
            t('admin.freeOffers.endsOn', {
              date: dayMonthYear(ENDS_AT, locale, 'Africa/Cairo'),
            }),
          ),
        ).toBeTruthy();
        // Ijazah is off: it offers the turn-on only.
        expect(
          region.getByRole('button', { name: turnOnOf(t, 'admin.freeOffers.track.ijazah') }),
        ).toBeTruthy();
        expect(
          region.queryByRole('button', { name: turnOffOf(t, 'admin.freeOffers.track.ijazah') }),
        ).toBeNull();
      },
    );
  });

  it('lists each offer with its track, period, end date, state and the numbers it started with, in both languages', async () => {
    await inBothLocales(
      () => openPage(offersApi()),
      async (t, locale) => {
        const zone = panelTimeZone();
        const open = await offerRow(t, locale, OPEN.startedAt);
        expect(open.getByText(t('admin.freeOffers.track.recitation'))).toBeTruthy();
        expect(open.getByText(t('admin.freeOffers.period.sameDayForAll'))).toBeTruthy();
        expect(open.getByText(t('admin.freeOffers.list.periodDays', { days: 30 }))).toBeTruthy();
        expect(open.getByText(t('admin.freeOffers.state.open'))).toBeTruthy();
        expect(
          open.getByText(
            t('admin.freeOffers.list.every', {
              value: t('admin.dialogs.confirm.changeSetting.noLimit'),
            }),
          ),
        ).toBeTruthy();
        expect(open.getByText(t('admin.freeOffers.list.cap', { value: 20 }))).toBeTruthy();

        const hand = await offerRow(t, locale, HAND.startedAt);
        expect(hand.getByText(t('admin.freeOffers.track.ijazah'))).toBeTruthy();
        expect(hand.getByText(t('admin.freeOffers.period.daysFromSignup'))).toBeTruthy();
        expect(hand.getByText(t('admin.freeOffers.list.periodDays', { days: 14 }))).toBeTruthy();
        expect(hand.getByText(t('admin.freeOffers.noEndDate'))).toBeTruthy();
        expect(
          hand.getByText(
            t('admin.freeOffers.list.endedByAdmin', {
              date: dayMonthYear(HAND.endedAt as string, locale, zone),
            }),
          ),
        ).toBeTruthy();
        expect(hand.getByText(t('admin.freeOffers.list.count', { value: 2 }))).toBeTruthy();
        expect(
          hand.getByText(
            t('admin.freeOffers.list.every', {
              value: t('admin.settings.units.days', { value: 7 }),
            }),
          ),
        ).toBeTruthy();
        expect(
          hand.getByText(
            t('admin.freeOffers.list.cap', {
              value: t('admin.dialogs.confirm.changeSetting.noLimit'),
            }),
          ),
        ).toBeTruthy();

        const byDate = await offerRow(t, locale, BY_DATE.startedAt);
        expect(byDate.getByText(t('admin.freeOffers.period.none'))).toBeTruthy();
        expect(
          byDate.getByText(t('admin.freeOffers.list.endedOnDateBy', { name: STARTER })),
        ).toBeTruthy();
        expect(t('admin.freeOffers.list.endedOnDateBy', { name: STARTER })).toContain(
          locale === 'ar' ? 'انتهى في تاريخ النهاية الذي حدده' : 'set by',
        );
      },
    );
  });

  it('keeps the date’s words on an offer ended on its end date when the server answers no name', async () => {
    const { startedByName: _name, ...unnamed } = BY_DATE;
    await inBothLocales(
      () => openPage(offersApi([OPEN, HAND, unnamed])),
      async (t, locale) => {
        const byDate = await offerRow(t, locale, BY_DATE.startedAt);
        expect(
          byDate.getByText(
            t('admin.freeOffers.list.endedOnDate', {
              date: dayMonthYear(BY_DATE.endedAt as string, locale, panelTimeZone()),
            }),
          ),
        ).toBeTruthy();
      },
    );
  });

  it('pages by the cursor the server wrote', async () => {
    const api = offersApi();
    openPage(api);
    const region = await section();
    await region.findByText(ar('admin.freeOffers.period.none'));
    fireEvent.click(region.getByRole('button', { name: '2' }));
    await waitFor(() =>
      expect(api.freeOffers.list.query).toHaveBeenLastCalledWith({ cursor: OFFER_DATE }),
    );
  });

  it('says when no offer was ever turned on, both tracks off', async () => {
    const api = offersApi([]);
    api.freeOffers.list.query.mockResolvedValue({ items: [] });
    openPage(api);
    const region = await section();
    expect(await region.findByText(ar('admin.freeOffers.list.empty'))).toBeTruthy();
    expect(region.getAllByText(ar('admin.freeOffers.state.closed'))).toHaveLength(2);
  });
});

type Within = ReturnType<typeof within>;

async function turnOnDialog(api = offersApi(), t: Translate = ar): Promise<Within> {
  const region = await section(t);
  fireEvent.click(
    await region.findByRole('button', { name: turnOnOf(t, 'admin.freeOffers.track.ijazah') }),
  );
  void api;
  return within(await screen.findByRole('dialog'));
}

const next = (dialog: Within, t: Translate = ar) =>
  dialog.getByRole('button', { name: t('admin.freeOffers.dialog.next') });

/** The example line of `mode`, from now, with N = `days`. */
function exampleOf(t: Translate, locale: 'ar' | 'en', mode: string, days: number): string {
  const now = new Date();
  const day = (instant: string) => dayMonthYear(instant, locale, panelTimeZone());
  const later = addHours(now, 10 * 24);
  const key = {
    same_day_for_all: 'admin.freeOffers.period.example.sameDayForAll',
    days_from_signup: 'admin.freeOffers.period.example.daysFromSignup',
    none: 'admin.freeOffers.period.example.none',
  }[mode] as MessageKey;
  return t(key, {
    today: day(now.toISOString()),
    days,
    end: day(addHours(now, days * 24)),
    later: day(later),
    laterEnd: day(addHours(new Date(later), days * 24)),
  });
}

describe('the turn-on: three steps (FR-736; Q-2 (c), Q-1 (a), Q-f6)', () => {
  it('offers the period as three named radio buttons, each with its dated example line, in both languages', async () => {
    await inBothLocales(
      () => openPage(offersApi()),
      async (t, locale) => {
        const dialog = await turnOnDialog(undefined, t);
        const radios = dialog.getAllByRole('radio');
        expect(radios).toHaveLength(3);
        for (const [mode, label] of [
          ['same_day_for_all', 'admin.freeOffers.period.sameDayForAll'],
          ['days_from_signup', 'admin.freeOffers.period.daysFromSignup'],
          ['none', 'admin.freeOffers.period.none'],
        ] as const) {
          expect(dialog.getByRole('radio', { name: t(label) })).toBeTruthy();
          expect(dialog.getByText(exampleOf(t, locale, mode, 30))).toBeTruthy();
        }
        expect(
          (
            dialog.getByRole('radio', {
              name: t('admin.freeOffers.period.sameDayForAll'),
            }) as HTMLInputElement
          ).checked,
        ).toBe(true);
        fireEvent.click(
          dialog.getByRole('button', { name: t('admin.dialogs.confirm.common.cancel') }),
        );
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      },
    );
  });

  it('asks N, 1 to 365, for the two modes that have it, and none for «بلا مدة»; the example follows N', async () => {
    openPage(offersApi());
    const dialog = await turnOnDialog();
    const days = () => dialog.queryByLabelText(ar('admin.freeOffers.period.daysLabel'));
    for (const typed of ['0', '366', '', '1.5']) {
      fireEvent.change(days() as HTMLElement, { target: { value: typed } });
      expect(next(dialog).hasAttribute('disabled')).toBe(true);
    }
    fireEvent.change(days() as HTMLElement, { target: { value: '45' } });
    expect(next(dialog).hasAttribute('disabled')).toBe(false);
    expect(dialog.getByText(exampleOf(ar, 'ar', 'same_day_for_all', 45))).toBeTruthy();
    fireEvent.click(dialog.getByRole('radio', { name: ar('admin.freeOffers.period.none') }));
    expect(days()).toBeNull();
    fireEvent.click(
      dialog.getByRole('radio', { name: ar('admin.freeOffers.period.daysFromSignup') }),
    );
    expect(days()).toBeTruthy();
  });

  it('refuses an end date before today in place', async () => {
    openPage(offersApi());
    const dialog = await turnOnDialog();
    const endsOn = dialog.getByLabelText(ar('admin.freeOffers.endsOnField.label'));
    fireEvent.change(endsOn, { target: { value: '2020-01-01' } });
    expect(next(dialog).hasAttribute('disabled')).toBe(true);
    fireEvent.change(endsOn, { target: { value: '2099-12-31' } });
    expect(next(dialog).hasAttribute('disabled')).toBe(false);
  });

  it('asks the typed word in the panel’s language: «تشغيل» in Arabic, "turn on" in English', async () => {
    await inBothLocales(
      () => openPage(offersApi()),
      async (t, locale) => {
        const dialog = await turnOnDialog(undefined, t);
        fireEvent.click(next(dialog, t));
        const word = t('admin.freeOffers.dialog.word.start');
        expect(word).toBe(locale === 'ar' ? 'تشغيل' : 'turn on');
        const field = dialog.getByLabelText(t('admin.freeOffers.dialog.wordLabel', { word }));
        const other = locale === 'ar' ? 'turn on' : 'تشغيل';
        fireEvent.change(field, { target: { value: other } });
        expect(next(dialog, t).hasAttribute('disabled')).toBe(true);
        fireEvent.change(field, { target: { value: ` ${word} ` } });
        expect(next(dialog, t).hasAttribute('disabled')).toBe(false);
        fireEvent.click(dialog.getByRole('button', { name: t('admin.freeOffers.dialog.back') }));
        fireEvent.click(
          dialog.getByRole('button', { name: t('admin.dialogs.confirm.common.cancel') }),
        );
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      },
    );
  });

  it('states the numbers in force now, the period and the end date, then sends the turn-on once with a key', async () => {
    const api = offersApi();
    openPage(api);
    const dialog = await turnOnDialog(api);
    fireEvent.click(
      dialog.getByRole('radio', { name: ar('admin.freeOffers.period.daysFromSignup') }),
    );
    fireEvent.change(dialog.getByLabelText(ar('admin.freeOffers.period.daysLabel')), {
      target: { value: '14' },
    });
    fireEvent.change(dialog.getByLabelText(ar('admin.freeOffers.endsOnField.label')), {
      target: { value: '2099-12-31' },
    });
    fireEvent.click(next(dialog));
    fireEvent.change(
      dialog.getByLabelText(ar('admin.freeOffers.dialog.wordLabel', { word: 'تشغيل' })),
      { target: { value: 'تشغيل' } },
    );
    fireEvent.click(next(dialog));
    expect(api.freeOffers.start.mutate).not.toHaveBeenCalled();
    // Ijazah: 2 each, every 0 days (no limit), 10 a day, fees $3 in Egypt and $5.50 elsewhere, in dollars as it is stored (006:T065; DEC-148).
    expect(
      await dialog.findByText(ar('admin.freeOffers.dialog.numbers.count', { value: 2 })),
    ).toBeTruthy();
    expect(
      dialog.getByText(
        ar('admin.freeOffers.dialog.numbers.every', {
          value: ar('admin.dialogs.confirm.changeSetting.noLimit'),
        }),
      ),
    ).toBeTruthy();
    expect(dialog.getByText(ar('admin.freeOffers.dialog.numbers.cap', { value: 10 }))).toBeTruthy();
    expect(
      dialog.getByText(
        ar('admin.freeOffers.dialog.numbers.fee', {
          egypt: formatDollars(usdCents(300), 'ar'),
          abroad: formatDollars(usdCents(550), 'ar'),
        }),
      ),
    ).toBeTruthy();
    expect(
      dialog.getByText(
        ar('admin.freeOffers.dialog.turnOn.period', {
          period: `${ar('admin.freeOffers.period.daysFromSignup')} · ${ar('admin.freeOffers.list.periodDays', { days: 14 })}`,
        }),
      ),
    ).toBeTruthy();
    expect(
      dialog.getByText(
        ar('admin.freeOffers.dialog.turnOn.endsOn', {
          date: dayMonthYear('2099-12-31', 'ar', 'Africa/Cairo'),
        }),
      ),
    ).toBeTruthy();
    expect(dialog.queryByText(ar('admin.freeOffers.dialog.feeUnset'))).toBeNull();
    fireEvent.click(
      dialog.getByRole('button', { name: ar('admin.freeOffers.dialog.turnOn.confirm') }),
    );
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(api.freeOffers.start.mutate).toHaveBeenCalledTimes(1);
    expect(api.freeOffers.start.mutate).toHaveBeenCalledWith({
      track: 'ijazah_track',
      confirmation: 'تشغيل',
      period: { mode: 'days_from_signup', days: 14 },
      endsOn: '2099-12-31',
      idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
    await waitFor(() => expect(api.freeOffers.list.query).toHaveBeenCalledTimes(2));
  });

  it('sends «بلا مدة» with no days and no end date', async () => {
    const api = offersApi();
    openPage(api);
    const dialog = await turnOnDialog(api);
    fireEvent.click(dialog.getByRole('radio', { name: ar('admin.freeOffers.period.none') }));
    fireEvent.click(next(dialog));
    fireEvent.change(
      dialog.getByLabelText(ar('admin.freeOffers.dialog.wordLabel', { word: 'تشغيل' })),
      { target: { value: 'تشغيل' } },
    );
    fireEvent.click(next(dialog));
    expect(await dialog.findByText(ar('admin.freeOffers.noEndDate'))).toBeTruthy();
    // 006:T072 (V11): every student's chances start again, one who used his before included.
    expect(dialog.getByText(ar('admin.freeOffers.dialog.turnOn.effect.fresh'))).toBeTruthy();
    fireEvent.click(
      dialog.getByRole('button', { name: ar('admin.freeOffers.dialog.turnOn.confirm') }),
    );
    await waitFor(() => expect(api.freeOffers.start.mutate).toHaveBeenCalledTimes(1));
    expect(api.freeOffers.start.mutate).toHaveBeenCalledWith({
      track: 'ijazah_track',
      confirmation: 'تشغيل',
      period: { mode: 'none' },
      idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
  });

  it.each(['assessment_price_egypt_usd_cents', 'assessment_price_usd_cents'])(
    'warns that %s at 0 is refused (Q-12 (a), 006:T085)',
    async (key) => {
      const api = offersApi(
        [OPEN],
        NUMBERS.map((one) => (one.key === key ? { ...one, value: 0 } : one)),
      );
      openPage(api);
      const dialog = await turnOnDialog(api);
      fireEvent.click(next(dialog));
      fireEvent.change(
        dialog.getByLabelText(ar('admin.freeOffers.dialog.wordLabel', { word: 'تشغيل' })),
        { target: { value: 'تشغيل' } },
      );
      fireEvent.click(next(dialog));
      expect(await dialog.findByText(ar('admin.freeOffers.dialog.feeUnset'))).toBeTruthy();
    },
  );

  it.each([
    ['CONFLICT', [{ path: 'track', code: 'free_offer_open' }], 'admin.freeOffers.refused.open'],
    [
      'CONFLICT',
      [{ path: 'track', code: 'assessment_fee_unset' }],
      'admin.freeOffers.refused.feeUnset',
    ],
    [
      'VALIDATION_FAILED',
      [{ path: 'endsOn', code: 'not_after_start' }],
      'admin.freeOffers.refused.endsOnPast',
    ],
    ['CONFLICT', [], 'admin.shared.keyReused'],
  ] as const)('a refusal %s %j is said in words', async (code, details, key) => {
    const api = offersApi();
    api.freeOffers.start.mutate.mockRejectedValue(refusal(code, details));
    openPage(api);
    const dialog = await turnOnDialog(api);
    fireEvent.click(next(dialog));
    fireEvent.change(
      dialog.getByLabelText(ar('admin.freeOffers.dialog.wordLabel', { word: 'تشغيل' })),
      { target: { value: 'تشغيل' } },
    );
    fireEvent.click(next(dialog));
    fireEvent.click(
      await dialog.findByRole('button', { name: ar('admin.freeOffers.dialog.turnOn.confirm') }),
    );
    expect(await dialog.findByText(ar(key))).toBeTruthy();
    expect(api.freeOffers.start.mutate).toHaveBeenCalledTimes(1);
  });
});

describe('the turn-off: three steps (FR-736; Q-f6)', () => {
  async function turnOffDialog(t: Translate = ar): Promise<Within> {
    const region = await section(t);
    fireEvent.click(
      await region.findByRole('button', {
        name: turnOffOf(t, 'admin.freeOffers.track.recitation'),
      }),
    );
    return within(await screen.findByRole('dialog'));
  }

  it('says what the turn-off does, asks «إيقاف» or "turn off", states the numbers now, and sends it once with a key, in both languages', async () => {
    await inBothLocales(
      () => openPage(offersApi()),
      async (t, locale) => {
        const dialog = await turnOffDialog(t);
        expect(dialog.getByText(t('admin.freeOffers.dialog.turnOff.lede'))).toBeTruthy();
        fireEvent.click(next(dialog, t));
        const word = t('admin.freeOffers.dialog.word.end');
        expect(word).toBe(locale === 'ar' ? 'إيقاف' : 'turn off');
        const field = dialog.getByLabelText(t('admin.freeOffers.dialog.wordLabel', { word }));
        expect(next(dialog, t).hasAttribute('disabled')).toBe(true);
        fireEvent.change(field, { target: { value: word } });
        fireEvent.click(next(dialog, t));
        // Recitation: 1 each, every 3 days, no cap.
        expect(
          await dialog.findByText(
            t('admin.freeOffers.dialog.numbers.every', {
              value: t('admin.settings.units.days', { value: 3 }),
            }),
          ),
        ).toBeTruthy();
        expect(
          dialog.getByText(
            t('admin.freeOffers.dialog.numbers.cap', {
              value: t('admin.dialogs.confirm.changeSetting.noLimit'),
            }),
          ),
        ).toBeTruthy();
        expect(dialog.getByText(t('admin.freeOffers.dialog.turnOff.effect.kept'))).toBeTruthy();
        // 006:T072 (V11): a new offer starts the count again.
        expect(dialog.getByText(t('admin.freeOffers.dialog.turnOff.effect.fresh'))).toBeTruthy();
        fireEvent.click(
          dialog.getByRole('button', { name: t('admin.freeOffers.dialog.turnOff.confirm') }),
        );
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      },
    );
  });

  it('sends the turn-off with the track, the word and a key', async () => {
    const api = offersApi();
    openPage(api);
    const dialog = await turnOffDialog();
    fireEvent.click(next(dialog));
    fireEvent.change(
      dialog.getByLabelText(ar('admin.freeOffers.dialog.wordLabel', { word: 'إيقاف' })),
      { target: { value: 'إيقاف' } },
    );
    fireEvent.click(next(dialog));
    fireEvent.click(
      await dialog.findByRole('button', { name: ar('admin.freeOffers.dialog.turnOff.confirm') }),
    );
    await waitFor(() => expect(api.freeOffers.end.mutate).toHaveBeenCalledTimes(1));
    expect(api.freeOffers.end.mutate).toHaveBeenCalledWith({
      track: 'recitation',
      confirmation: 'إيقاف',
      idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/),
    });
  });

  it('a refusal free_offer_not_open is said in words', async () => {
    const api = offersApi();
    api.freeOffers.end.mutate.mockRejectedValue(
      refusal('CONFLICT', [{ path: 'track', code: 'free_offer_not_open' }]),
    );
    openPage(api);
    const dialog = await turnOffDialog();
    fireEvent.click(next(dialog));
    fireEvent.change(
      dialog.getByLabelText(ar('admin.freeOffers.dialog.wordLabel', { word: 'إيقاف' })),
      { target: { value: 'إيقاف' } },
    );
    fireEvent.click(next(dialog));
    fireEvent.click(
      await dialog.findByRole('button', { name: ar('admin.freeOffers.dialog.turnOff.confirm') }),
    );
    expect(await dialog.findByText(ar('admin.freeOffers.refused.notOpen'))).toBeTruthy();
  });
});

describe('the typed words are the contract’s (Q-f6)', () => {
  it('each language’s word is one the server takes', () => {
    for (const locale of ['ar', 'en'] as const) {
      expect(
        freeOfferStartWord.safeParse(translate(locale, 'admin.freeOffers.dialog.word.start'))
          .success,
      ).toBe(true);
      expect(
        freeOfferEndWord.safeParse(translate(locale, 'admin.freeOffers.dialog.word.end')).success,
      ).toBe(true);
    }
  });
});
