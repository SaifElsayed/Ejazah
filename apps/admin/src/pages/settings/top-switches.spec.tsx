// 006:T033 (B-FA; FR-763; SRS DEC-94's, DEC-110's and DEC-116's notes of 2026-12-01; the owner's top
// switches, «الزراير اللي هي محطوطة فوق لوحدها دي يبقى التوضيح بتاعها في نافذة وقفلها وفتحها يبقا على
// ٣ خطوات», 2026-12-01): the settings page's top group, in both languages. The keys
// `settings.list` names in `topSwitches` are drawn first, in the read's order, above a divider, with
// each track's free offer (on or off, and the way to «العروض المجانية» on `/programmes`); every other
// setting follows below as before, never a top key. Each switch's explanation opens in a window; its
// turn-on and turn-off take the free offer's 3 steps (a confirm, the typed word in the panel's
// language, what happens and the reason; 006:T034: the creation switches' meaning), then `settings.update` with
// `confirmation` and a key. The wrong word never sends; `confirmation_word` is said in words; the
// plain change dialog never opens for a top key.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { setLocale, translate } from '../../i18n';
import {
  currentPath,
  inBothLocales,
  mutation,
  query,
  refusal,
  renderApp,
  type Translate,
} from '../../test/app-harness';

afterEach(() => setLocale('ar'));

const ar: Translate = (key, values) => translate('ar', key, values);
const KEY = /^[A-Za-z0-9_-]{16,128}$/;
const ADMIN = '0193a6f0-0000-7000-8000-000000000099';
const OFFER = '0193a6f0-0000-7000-8000-0000000000b1';

const switchOf = (key: string, value: number) => ({
  key,
  value,
  default: 1,
  bounds: { shape: 'number', value: { min: 0, minExclusive: false, max: 1 } },
  unit: 'count',
  group: 'booking',
  srsRow: `${key} row`,
});
const numberOf = (key: string, value: number, unit: string) => ({
  key,
  value,
  default: value,
  bounds: { shape: 'number', value: { min: 0, minExclusive: false, max: 1_000_000 } },
  unit,
  group: 'booking',
  srsRow: `${key} row`,
});

const IJAZAH = 'programme_enabled';
const RECITATION = 'recitation_programme_enabled';
const BOOK_AGAIN = 'book_again_enabled';
// 006:T046 (FR-793; the owner's A3): the ijazah track's own bookAgain switch.
const IJAZAH_BOOK_AGAIN = 'ijazah_book_again_enabled';
/** 002:T250 (SRS DEC-165): every new booking. */
const NEW_BOOKINGS = 'new_bookings_enabled';
/** 002:T284 (SRS DEC-188): one device per account. */
const ONE_DEVICE = 'one_device_enabled';
const TOP = [IJAZAH, RECITATION, BOOK_AGAIN, IJAZAH_BOOK_AGAIN];

/** Ijazah creation on, recitation creation off, both bookAgain switches on, beside four other settings. */
const ITEMS = [
  numberOf('attendance_threshold_pct', 80, 'percent'),
  switchOf(IJAZAH, 1),
  switchOf(RECITATION, 0),
  numberOf('assessment_price_egypt_usd_cents', 300, 'usd_cents'),
  numberOf('assessment_price_usd_cents', 1000, 'usd_cents'),
  numberOf('recitation_assessment_price_usd_cents', 600, 'usd_cents'),
  numberOf('assessment_duration_minutes', 30, 'minutes'),
  numberOf('recitation_assessment_duration_minutes', 45, 'minutes'),
  switchOf(BOOK_AGAIN, 1),
  switchOf(IJAZAH_BOOK_AGAIN, 1),
];

function fakeApi(items: readonly unknown[] = ITEMS, topSwitches: readonly string[] = TOP) {
  const api = {
    settings: { list: query(), update: mutation() },
    freeOffers: { list: query() },
    home: { summary: query() },
    auth: { me: query() },
  };
  api.settings.list.query.mockResolvedValue({ items, topSwitches });
  api.settings.update.mutate.mockImplementation(async (input) => {
    const { key, value } = input as { key: string; value: unknown };
    return { key, value };
  });
  api.freeOffers.list.query.mockResolvedValue({
    items: [
      {
        offerId: OFFER,
        track: 'recitation',
        startedAt: '2026-11-30T08:00:00.000Z',
        startedBy: ADMIN,
        endsAt: null,
        endedAt: null,
        endedBy: null,
        endReason: null,
        periodMode: 'none',
        periodDays: null,
        startedWith: { count: 1, everyDays: 0, dailyCap: 0 },
      },
    ],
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
  return { ...renderApp({ at: '/settings', session: verified, api }), api };
}

const labelOf = (t: Translate, key: string) => t(`admin.settings.keys.${key}` as never);

async function topGroup(t: Translate = ar) {
  return within(await screen.findByRole('region', { name: t('admin.settings.top.title') }));
}

/** Opens the switch's on or off dialog from its row. */
async function pressSwitch(key: string, act: 'on' | 'off', t: Translate = ar) {
  const group = await topGroup(t);
  fireEvent.click(
    await group.findByRole('button', {
      name: t(act === 'on' ? 'admin.settings.top.turnOnA11y' : 'admin.settings.top.turnOffA11y', {
        setting: labelOf(t, key),
      }),
    }),
  );
  return within(await screen.findByRole('dialog'));
}

const button = (dialog: ReturnType<typeof within>, name: string) =>
  dialog.getByRole('button', { name });

/** Through the confirm and the word, to the window that sends. */
async function toLastStep(key: string, act: 'on' | 'off', t: Translate = ar) {
  const dialog = await pressSwitch(key, act, t);
  fireEvent.click(button(dialog, t('admin.freeOffers.dialog.next')));
  const word = t(
    act === 'on' ? 'admin.freeOffers.dialog.word.start' : 'admin.freeOffers.dialog.word.end',
  );
  fireEvent.change(dialog.getByLabelText(t('admin.freeOffers.dialog.wordLabel', { word })), {
    target: { value: word },
  });
  fireEvent.click(button(dialog, t('admin.freeOffers.dialog.next')));
  return dialog;
}

describe('the search above the settings (002:T291)', () => {
  const search = (typed: string, t: Translate = ar) =>
    fireEvent.change(screen.getByRole('searchbox', { name: t('admin.common.action.search') }), {
      target: { value: typed },
    });
  /** The settings drawn in the tables, by name. */
  const inTables = (t: Translate = ar) => {
    const names = ITEMS.map(({ key }) => labelOf(t, key));
    return screen
      .queryAllByRole('row')
      .map((row) => row.querySelector('td')?.textContent ?? '')
      .filter((name) => names.includes(name));
  };
  /** The switches and the free offers drawn above them. */
  const above = async () =>
    (await topGroup())
      .getAllByText((_text, element) => element?.tagName === 'STRONG')
      .map((element) => element.textContent);

  it('leaves the settings whose name holds the words, and nothing else', async () => {
    await inBothLocales(
      () => open(),
      async (t, locale) => {
        await topGroup(t);
        search(locale === 'ar' ? 'مده التقييم' : 'length session', t);
        expect(inTables(t)).toEqual(
          ['assessment_duration_minutes', 'recitation_assessment_duration_minutes'].map((key) =>
            labelOf(t, key),
          ),
        );
        expect(screen.queryByRole('region', { name: t('admin.settings.top.title') })).toBeNull();
        expect(screen.queryByRole('separator')).toBeNull();
      },
    );
  });

  it('finds a switch or a free offer in its own place, and all of it again once cleared', async () => {
    open();
    const everything = await above();
    search('العرض المجاني');
    expect(await above()).toEqual(everything.slice(-2));
    expect(inTables()).toEqual([]);
    search('حجز باقة جديدة');
    expect(await above()).toEqual([BOOK_AGAIN, IJAZAH_BOOK_AGAIN].map((key) => labelOf(ar, key)));
    search('');
    expect(await above()).toEqual(everything);
    expect(screen.getByRole('separator')).toBeTruthy();
  });

  it('says when no name holds the words', async () => {
    open();
    await topGroup();
    search('كلمة لا وجود لها');
    expect(screen.getByText(ar('admin.settings.search.emptyTitle'))).toBeTruthy();
    expect(inTables()).toEqual([]);
  });
});

describe('the top switches above the divider (006:T033, FR-763)', () => {
  it('draws the read’s top keys first, in its order, above the divider, and never in the tables below', async () => {
    await inBothLocales(
      () => open(),
      async (t) => {
        const group = await topGroup(t);
        expect(group.getByText(t('admin.settings.top.lede'))).toBeTruthy();
        const names = TOP.map((key) => labelOf(t, key));
        const shown = group
          .getAllByText(
            (_text, element) =>
              names.includes(element?.textContent ?? '') && element?.tagName === 'STRONG',
          )
          .map((element) => element.textContent);
        expect(shown).toEqual(names);
        const divider = screen.getByRole('separator');
        const top = screen.getByRole('region', { name: t('admin.settings.top.title') });
        const below = screen.getByRole('region', { name: t('admin.settings.groups.booking') });
        expect(
          top.compareDocumentPosition(divider) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
        expect(
          divider.compareDocumentPosition(below) & Node.DOCUMENT_POSITION_FOLLOWING,
        ).toBeTruthy();
        for (const key of TOP) {
          expect(within(below).queryByText(labelOf(t, key))).toBeNull();
        }
        // 006:T085: the two fees, each under its own name.
        expect(
          within(below).getByText(labelOf(t, 'assessment_price_egypt_usd_cents')),
        ).toBeTruthy();
        expect(within(below).getByText(labelOf(t, 'assessment_price_usd_cents'))).toBeTruthy();
      },
    );
  });

  it('follows the read’s order, not a list of its own', async () => {
    open(fakeApi(ITEMS, [BOOK_AGAIN, IJAZAH]));
    const group = await topGroup();
    const names = [BOOK_AGAIN, IJAZAH, RECITATION].map((key) => labelOf(ar, key));
    const shown = group
      .getAllByText(
        (_text, element) =>
          names.includes(element?.textContent ?? '') && element?.tagName === 'STRONG',
      )
      .map((element) => element.textContent);
    expect(shown).toEqual([labelOf(ar, BOOK_AGAIN), labelOf(ar, IJAZAH)]);
    expect(
      within(screen.getByRole('region', { name: ar('admin.settings.groups.booking') })).getByText(
        labelOf(ar, RECITATION),
      ),
    ).toBeTruthy();
  });

  it('says each switch on or off and offers the one act it takes', async () => {
    const group = await (async () => {
      open();
      return topGroup();
    })();
    const offOf = (key: string) =>
      group.queryByRole('button', {
        name: ar('admin.settings.top.turnOffA11y', { setting: labelOf(ar, key) }),
      });
    const onOf = (key: string) =>
      group.queryByRole('button', {
        name: ar('admin.settings.top.turnOnA11y', { setting: labelOf(ar, key) }),
      });
    expect(
      await group.findByRole('button', {
        name: ar('admin.settings.top.turnOffA11y', { setting: labelOf(ar, IJAZAH) }),
      }),
    ).toBeTruthy();
    expect(onOf(IJAZAH)).toBeNull();
    expect(onOf(RECITATION)).toBeTruthy();
    expect(offOf(RECITATION)).toBeNull();
    expect(offOf(BOOK_AGAIN)).toBeTruthy();
  });

  it('opens each switch’s explanation in a window', async () => {
    await inBothLocales(
      () => open(),
      async (t) => {
        const group = await topGroup(t);
        for (const key of TOP) {
          fireEvent.click(
            group.getByRole('button', {
              name: t('admin.settings.explainButton.a11y', { setting: labelOf(t, key) }),
            }),
          );
          const window = within(await screen.findByRole('dialog', { name: labelOf(t, key) }));
          for (const paragraph of t(`admin.settings.explain.${key}` as never).split('\n')) {
            expect(window.getByText(paragraph)).toBeTruthy();
          }
          fireEvent.click(
            window.getByRole('button', { name: t('admin.settings.explainButton.close') }),
          );
          await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
        }
      },
    );
  });

  it('shows each track’s free offer on or off with the way to «العروض المجانية» on /programmes', async () => {
    await inBothLocales(
      () => open(),
      async (t) => {
        const group = await topGroup(t);
        const recitation = t('admin.settings.top.freeOffer', {
          track: t('admin.freeOffers.track.recitation'),
        });
        const ijazah = t('admin.settings.top.freeOffer', {
          track: t('admin.freeOffers.track.ijazah'),
        });
        expect(await group.findByText(recitation)).toBeTruthy();
        expect(group.getByText(ijazah)).toBeTruthy();
        expect(group.getAllByText(t('admin.settings.top.freeOfferHint'))).toHaveLength(2);
        const rowOf = (text: string) =>
          within(group.getByText(text).closest('.list__row') as HTMLElement);
        expect(await rowOf(recitation).findByText(t('admin.freeOffers.state.open'))).toBeTruthy();
        expect(rowOf(ijazah).getByText(t('admin.freeOffers.state.closed'))).toBeTruthy();
        const links = group.getAllByRole('link', { name: t('admin.freeOffers.title') });
        expect(links).toHaveLength(2);
        for (const link of links) expect(link.getAttribute('href')).toBe('/programmes');
        expect(group.queryByRole('button', { name: t('admin.freeOffers.turnOn') })).toBeNull();
      },
    );
    open();
    const [link] = (await topGroup()).getAllByRole('link', { name: ar('admin.freeOffers.title') });
    fireEvent.click(link as HTMLElement);
    await waitFor(() => expect(currentPath()).toBe('/programmes'));
  });
});

describe('turning a top switch on or off in three steps (006:T033, FR-763)', () => {
  it('turns one on: the confirm, the word, then what happens and the reason, and sends the word with a key', async () => {
    await inBothLocales(
      () => open(),
      async (t, locale) => {
        const dialog = await pressSwitch(RECITATION, 'on', t);
        expect(
          screen.getByRole('heading', {
            name: t('admin.settings.top.turnOnA11y', { setting: labelOf(t, RECITATION) }),
          }),
        ).toBeTruthy();
        for (const step of ['confirm', 'word', 'effect'] as const) {
          expect(dialog.getByText(t(`admin.freeOffers.dialog.steps.${step}`))).toBeTruthy();
        }
        expect(
          dialog.getByText(t('admin.settings.switch.onLede', { setting: labelOf(t, RECITATION) })),
        ).toBeTruthy();
        fireEvent.click(button(dialog, t('admin.freeOffers.dialog.next')));
        const word = t('admin.freeOffers.dialog.word.start');
        expect(word).toBe(locale === 'ar' ? 'تشغيل' : 'turn on');
        const field = dialog.getByLabelText(t('admin.freeOffers.dialog.wordLabel', { word }));
        const next = () => button(dialog, t('admin.freeOffers.dialog.next'));
        expect(next().hasAttribute('disabled')).toBe(true);
        fireEvent.change(field, { target: { value: word } });
        fireEvent.click(next());
        expect(dialog.getByText(t('admin.settings.switch.effects.recitationOn'))).toBeTruthy();
        // 006:T034: the turn-on retires nothing and states no number; the off line is not said.
        expect(dialog.queryByText(t('admin.settings.switch.effects.keptActive'))).toBeNull();
        expect(dialog.queryByText(t('admin.freeOffers.dialog.numbersTitle'))).toBeNull();
        expect(dialog.getByLabelText(t('admin.settings.reasonLabel'))).toBeTruthy();
        fireEvent.click(button(dialog, t('admin.freeOffers.dialog.back')));
        fireEvent.click(button(dialog, t('admin.freeOffers.dialog.back')));
        fireEvent.click(button(dialog, t('admin.dialogs.confirm.common.cancel')));
        await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      },
    );
    for (const locale of ['ar', 'en'] as const) {
      setLocale(locale);
      const t: Translate = (key, values) => translate(locale, key, values);
      const { api, view } = open();
      const dialog = await toLastStep(RECITATION, 'on', t);
      const send = button(dialog, t('admin.freeOffers.turnOn'));
      expect(send.hasAttribute('disabled')).toBe(true);
      fireEvent.change(dialog.getByLabelText(t('admin.settings.reasonLabel')), {
        target: { value: '  تجربة البرنامج  ' },
      });
      fireEvent.click(send);
      await waitFor(() => expect(api.settings.update.mutate).toHaveBeenCalledTimes(1));
      expect(api.settings.update.mutate.mock.calls[0]?.[0]).toEqual({
        key: RECITATION,
        value: 1,
        reason: 'تجربة البرنامج',
        confirmation: locale === 'ar' ? 'تشغيل' : 'turn on',
        idempotencyKey: expect.stringMatching(KEY),
      });
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      view.unmount();
    }
    setLocale('ar');
  });

  it('turns one off: the three steps say what stops and what goes on, and send «إيقاف» with 0', async () => {
    await inBothLocales(
      () => open(),
      async (t, locale) => {
        const dialog = await pressSwitch(IJAZAH, 'off', t);
        expect(
          dialog.getByText(t('admin.settings.switch.offLede', { setting: labelOf(t, IJAZAH) })),
        ).toBeTruthy();
        fireEvent.click(button(dialog, t('admin.freeOffers.dialog.next')));
        const word = t('admin.freeOffers.dialog.word.end');
        expect(word).toBe(locale === 'ar' ? 'إيقاف' : 'turn off');
        fireEvent.change(dialog.getByLabelText(t('admin.freeOffers.dialog.wordLabel', { word })), {
          target: { value: word },
        });
        fireEvent.click(button(dialog, t('admin.freeOffers.dialog.next')));
        for (const line of [
          'admin.settings.switch.effects.ijazahOff',
          'admin.settings.switch.effects.keptActive',
        ] as const) {
          expect(dialog.getByText(t(line))).toBeTruthy();
        }
        expect(dialog.queryByText(t('admin.settings.switch.effects.ijazahOn'))).toBeNull();
        fireEvent.click(button(dialog, t('admin.freeOffers.dialog.back')));
        fireEvent.click(button(dialog, t('admin.freeOffers.dialog.back')));
        fireEvent.click(button(dialog, t('admin.dialogs.confirm.common.cancel')));
      },
    );
    const { api } = open();
    const dialog = await toLastStep(IJAZAH, 'off');
    fireEvent.change(dialog.getByLabelText(ar('admin.settings.reasonLabel')), {
      target: { value: 'ثغرة في الحجز' },
    });
    fireEvent.click(button(dialog, ar('admin.freeOffers.turnOff')));
    await waitFor(() => expect(api.settings.update.mutate).toHaveBeenCalledTimes(1));
    expect(api.settings.update.mutate.mock.calls[0]?.[0]).toEqual({
      key: IJAZAH,
      value: 0,
      reason: 'ثغرة في الحجز',
      confirmation: 'إيقاف',
      idempotencyKey: expect.stringMatching(KEY),
    });
  });

  it('new bookings (002:T250): off says the buttons hide and what is booked goes on; on says they show again', async () => {
    const first = open(fakeApi([switchOf(NEW_BOOKINGS, 1), ...ITEMS], [NEW_BOOKINGS, ...TOP]));
    let dialog = await toLastStep(NEW_BOOKINGS, 'off');
    expect(dialog.getByText(ar('admin.settings.switch.effects.newBookingsHide'))).toBeTruthy();
    expect(dialog.getByText(ar('admin.settings.switch.effects.newBookingsKept'))).toBeTruthy();
    first.view.unmount();
    const second = open(fakeApi([switchOf(NEW_BOOKINGS, 0), ...ITEMS], [NEW_BOOKINGS, ...TOP]));
    dialog = await toLastStep(NEW_BOOKINGS, 'on');
    expect(dialog.getByText(ar('admin.settings.switch.effects.newBookingsShow'))).toBeTruthy();
    second.view.unmount();
  });

  it('one device (002:T284): on says who is signed out and that nobody is now; off says several work', async () => {
    const first = open(fakeApi([switchOf(ONE_DEVICE, 0), ...ITEMS], [ONE_DEVICE, ...TOP]));
    let dialog = await toLastStep(ONE_DEVICE, 'on');
    expect(dialog.getByText(ar('admin.settings.switch.effects.oneDeviceStart'))).toBeTruthy();
    expect(dialog.getByText(ar('admin.settings.switch.effects.oneDeviceAsked'))).toBeTruthy();
    expect(dialog.getByText(ar('admin.settings.switch.effects.oneDeviceNobodyNow'))).toBeTruthy();
    first.view.unmount();
    const second = open(fakeApi([switchOf(ONE_DEVICE, 1), ...ITEMS], [ONE_DEVICE, ...TOP]));
    dialog = await toLastStep(ONE_DEVICE, 'off');
    expect(dialog.getByText(ar('admin.settings.switch.effects.oneDeviceStop'))).toBeTruthy();
    second.view.unmount();
  });

  it('book again: off says the button hides and a booking made before stays payable; on says it shows again', async () => {
    const first = open();
    let dialog = await toLastStep(BOOK_AGAIN, 'off');
    expect(dialog.getByText(ar('admin.settings.switch.effects.bookAgainHide'))).toBeTruthy();
    expect(dialog.getByText(ar('admin.settings.switch.effects.bookAgainKept'))).toBeTruthy();
    fireEvent.click(button(dialog, ar('admin.freeOffers.dialog.back')));
    fireEvent.click(button(dialog, ar('admin.freeOffers.dialog.back')));
    fireEvent.click(button(dialog, ar('admin.dialogs.confirm.common.cancel')));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    first.view.unmount();
    const items = ITEMS.map((item) => (item.key === BOOK_AGAIN ? switchOf(BOOK_AGAIN, 0) : item));
    const second = open(fakeApi(items));
    dialog = await toLastStep(BOOK_AGAIN, 'on');
    expect(dialog.getByText(ar('admin.settings.switch.effects.bookAgainShow'))).toBeTruthy();
    second.view.unmount();
  });

  it('ijazah book again (006:T046): off says the ijazah button hides and a booking made before stays payable; on says it shows again', async () => {
    const first = open();
    let dialog = await toLastStep(IJAZAH_BOOK_AGAIN, 'off');
    expect(dialog.getByText(ar('admin.settings.switch.effects.ijazahBookAgainHide'))).toBeTruthy();
    expect(dialog.getByText(ar('admin.settings.switch.effects.bookAgainKept'))).toBeTruthy();
    expect(dialog.queryByText(ar('admin.settings.switch.effects.bookAgainHide'))).toBeNull();
    fireEvent.click(button(dialog, ar('admin.freeOffers.dialog.back')));
    fireEvent.click(button(dialog, ar('admin.freeOffers.dialog.back')));
    fireEvent.click(button(dialog, ar('admin.dialogs.confirm.common.cancel')));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    first.view.unmount();
    const items = ITEMS.map((item) =>
      item.key === IJAZAH_BOOK_AGAIN ? switchOf(IJAZAH_BOOK_AGAIN, 0) : item,
    );
    const second = open(fakeApi(items));
    dialog = await toLastStep(IJAZAH_BOOK_AGAIN, 'on');
    expect(dialog.getByText(ar('admin.settings.switch.effects.ijazahBookAgainShow'))).toBeTruthy();
    second.view.unmount();
  });

  it.each([
    ['the other action’s word', 'إيقاف'],
    ['the other language’s word', 'turn on'],
    ['a word with a letter missing', 'تشغي'],
  ])('never passes the word step with %s', async (_what, typed) => {
    const { api } = open();
    const dialog = await pressSwitch(RECITATION, 'on');
    fireEvent.click(button(dialog, ar('admin.freeOffers.dialog.next')));
    const word = ar('admin.freeOffers.dialog.word.start');
    fireEvent.change(dialog.getByLabelText(ar('admin.freeOffers.dialog.wordLabel', { word })), {
      target: { value: typed },
    });
    const next = button(dialog, ar('admin.freeOffers.dialog.next'));
    expect(next.hasAttribute('disabled')).toBe(true);
    fireEvent.click(next);
    expect(dialog.queryByLabelText(ar('admin.settings.reasonLabel'))).toBeNull();
    expect(api.settings.update.mutate).not.toHaveBeenCalled();
  });

  it('says a refused word in words', async () => {
    const api = fakeApi();
    api.settings.update.mutate.mockRejectedValue(
      refusal('VALIDATION_FAILED', [{ path: 'confirmation', code: 'confirmation_word' }]),
    );
    open(api);
    const dialog = await toLastStep(RECITATION, 'on');
    fireEvent.change(dialog.getByLabelText(ar('admin.settings.reasonLabel')), {
      target: { value: 'سبب' },
    });
    fireEvent.click(button(dialog, ar('admin.freeOffers.turnOn')));
    expect(await dialog.findByText(ar('admin.settings.refused.confirmationWord'))).toBeTruthy();
  });

  it('never opens the plain change dialog for a top key', async () => {
    open();
    const group = await topGroup();
    for (const key of TOP) {
      expect(
        screen.queryByRole('button', {
          name: ar('admin.settings.changeA11y', { setting: labelOf(ar, key) }),
        }),
      ).toBeNull();
    }
    expect(group.queryByRole('button', { name: ar('admin.settings.change') })).toBeNull();
    const dialog = await pressSwitch(IJAZAH, 'off');
    expect(dialog.queryByText(ar('admin.dialogs.confirm.changeSetting.valueLabel'))).toBeNull();
    expect(
      screen.queryByRole('heading', {
        name: ar('admin.dialogs.confirm.changeSetting.title', { setting: labelOf(ar, IJAZAH) }),
      }),
    ).toBeNull();
  });
});

// R3 004:T094 (SRS DEC-137; FR-518; the owner's Q-E5 of 2026-12-14): the chat's block switch says
// what each act does, as the server does it: off hides «حظر» and refuses a new block, a standing one
// kept until lifted; on shows «حظر» again.
describe('the chat block switch’s words (R3 T094, Q-E5)', () => {
  const CHAT_BLOCK = 'chat_block_enabled';

  it('off says «حظر» hides, a new block is refused and a standing one is kept', async () => {
    const { view } = open(fakeApi([...ITEMS, switchOf(CHAT_BLOCK, 1)], [...TOP, CHAT_BLOCK]));
    const dialog = await toLastStep(CHAT_BLOCK, 'off');
    expect(dialog.getByText(ar('admin.settings.switch.effects.chatBlockHide'))).toBeTruthy();
    expect(dialog.getByText(ar('admin.settings.switch.effects.chatBlockKept'))).toBeTruthy();
    view.unmount();
  });

  it('on says «حظر» shows again', async () => {
    const { view } = open(fakeApi([...ITEMS, switchOf(CHAT_BLOCK, 0)], [...TOP, CHAT_BLOCK]));
    const dialog = await toLastStep(CHAT_BLOCK, 'on');
    expect(dialog.getByText(ar('admin.settings.switch.effects.chatBlockShow'))).toBeTruthy();
    expect(dialog.queryByText(ar('admin.settings.switch.effects.chatBlockKept'))).toBeNull();
    view.unmount();
  });
});

// 006:T048 (R4; SRS §3.14, DEC-139; FR-799; the owner's «أ: يقف في الاتنين» of 2026-12-15): the offer's
// stretch says what each act does, as the server does it: off refuses a longer lesson in an offer and
// a time shorter than the sessions in a change of times, what was sent before kept.
describe('the offer stretch switch’s words (006:T048)', () => {
  const STRETCH = 'offer_stretch_enabled';

  it('off says what is refused and that what was sent stays', async () => {
    const { view } = open(fakeApi([...ITEMS, switchOf(STRETCH, 1)], [...TOP, STRETCH]));
    const dialog = await toLastStep(STRETCH, 'off');
    expect(dialog.getByText(ar('admin.settings.switch.effects.offerStretchStop'))).toBeTruthy();
    expect(dialog.getByText(ar('admin.settings.switch.effects.offerStretchKept'))).toBeTruthy();
    view.unmount();
  });

  it('on says a held time may be stretched again', async () => {
    const { view } = open(fakeApi([...ITEMS, switchOf(STRETCH, 0)], [...TOP, STRETCH]));
    const dialog = await toLastStep(STRETCH, 'on');
    expect(dialog.getByText(ar('admin.settings.switch.effects.offerStretchStart'))).toBeTruthy();
    expect(dialog.queryByText(ar('admin.settings.switch.effects.offerStretchKept'))).toBeNull();
    view.unmount();
  });

  it('its «i» says the rule and what the turn-off does', () => {
    const text = ar('admin.settings.explain.offer_stretch_enabled');
    expect(text).toContain('بمدّ موعد الطالب المحجوز إلى مدة أطول');
    expect(text).toContain('ولا يُقبل تبديل موعد أو إضافة موعد أقصر من مدة الحلقة.');
  });
});

// 005:T029 (SRS DEC-142; FR-632): the notification centre's switch says what each act does, as the
// server and the phone do it: off hides the bell and the page while notifications go on.
describe('the notification centre switch’s words (005:T029)', () => {
  const CENTRE = 'notification_centre_enabled';

  it('off says the bell and the page hide, and notifications are still recorded and sent', async () => {
    const { view } = open(fakeApi([...ITEMS, switchOf(CENTRE, 1)], [...TOP, CENTRE]));
    const dialog = await toLastStep(CENTRE, 'off');
    expect(
      dialog.getByText(ar('admin.settings.switch.effects.notificationCentreHide')),
    ).toBeTruthy();
    expect(
      dialog.getByText(ar('admin.settings.switch.effects.notificationCentreKept')),
    ).toBeTruthy();
    view.unmount();
  });

  it('on says they show again', async () => {
    const { view } = open(fakeApi([...ITEMS, switchOf(CENTRE, 0)], [...TOP, CENTRE]));
    const dialog = await toLastStep(CENTRE, 'on');
    expect(
      dialog.getByText(ar('admin.settings.switch.effects.notificationCentreShow')),
    ).toBeTruthy();
    expect(
      dialog.queryByText(ar('admin.settings.switch.effects.notificationCentreKept')),
    ).toBeNull();
    view.unmount();
  });
});
