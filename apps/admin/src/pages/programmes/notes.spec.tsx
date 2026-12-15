// 006:T049 (R4; SRS DEC-140; FR-795, FR-801; the owner's «أ» of 2026-12-15; admin `programmes.get`'s
// `notes`, `programmes.hideNotes`, `programmes.showNotes`): the pair's assessment notes on the
// programme panel, in both languages. The text as it stands, when it was last edited and whether the
// student sees it; a hidden one since when and why; every edit newest first, with both texts and
// whether the earlier one stood hidden. Exactly one action: the hide while shown, the undo while
// hidden; each says what it does, asks a reason and is sent once with a key and the edit the
// administrator read; each refusal in its own words.
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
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

const FIRST_AT = daysAgo(40);
const SECOND_AT = daysAgo(5);
const HIDDEN_AT = daysAgo(2);
const REASON = 'شكوى من ولي الأمر';

const SHOWN = {
  text: 'أتم جزء تبارك',
  editedAt: SECOND_AT,
  hidden: null,
  edits: [
    { oldText: 'يحفظ جزء عم', oldHidden: true, newText: 'أتم جزء تبارك', editedAt: SECOND_AT },
    { oldText: null, oldHidden: false, newText: 'يحفظ جزء عم', editedAt: FIRST_AT },
  ],
};
const HIDDEN = { ...SHOWN, hidden: { hiddenAt: HIDDEN_AT, reason: REASON } };

/** The instant as the panel writes it, in `locale`. */
function at(t: Translate, locale: 'ar' | 'en', value: string): string {
  const zone = panelTimeZone();
  return t('admin.common.dateTime', {
    date: dayMonthYear(value, locale, zone),
    time: timeOfDay(value, locale, zone),
  });
}

function openWith(notes: unknown) {
  const api = fakeApi();
  api.programmes.get.query.mockResolvedValue(detailOf({ notes }));
  return { ...openPage(api, `/programmes?programme=${E1}`), api };
}

const panel = async (t: Translate = ar) =>
  within(await screen.findByRole('complementary', { name: t('admin.programme.detail.a11y') }));

const section = async (t: Translate = ar) =>
  within(await (await panel(t)).findByRole('region', { name: t('admin.programme.notes.title') }));

const dialogTitled = async (name: string) => within(await screen.findByRole('dialog', { name }));

const MOVES = [
  ['hide', 'hideNotes', SHOWN, 'show', ['student', 'teacher', 'next']],
  ['show', 'showNotes', HIDDEN, 'hide', ['student']],
] as const;

describe('the programme panel’s assessment notes (006:T049, FR-795)', () => {
  it('reads a shown text with its last edit, and every edit with both texts, in both languages', async () => {
    await inBothLocales(
      () => openWith(SHOWN),
      async (t, locale) => {
        const part = await section(t);
        expect(part.getByText(t('admin.programme.notes.explain'))).toBeTruthy();
        expect(part.getByText(t('admin.programme.notes.shown'))).toBeTruthy();
        expect(
          part.getByText(t('admin.programme.notes.editedAt', { date: at(t, locale, SECOND_AT) })),
        ).toBeTruthy();
        expect(part.queryByText(t('admin.programme.notes.hiddenReason'))).toBeNull();
        const edits = part.getAllByRole('listitem').map((item) => within(item));
        expect(edits).toHaveLength(2);
        const [latest, first] = edits;
        expect(latest?.getByText(at(t, locale, SECOND_AT))).toBeTruthy();
        expect(latest?.getByText('يحفظ جزء عم')).toBeTruthy();
        expect(latest?.getByText('أتم جزء تبارك')).toBeTruthy();
        expect(latest?.getByText(t('admin.programme.notes.history.oldHidden'))).toBeTruthy();
        expect(first?.getByText(t('admin.programme.notes.history.first'))).toBeTruthy();
        expect(first?.getByText('يحفظ جزء عم')).toBeTruthy();
        expect(first?.queryByText(t('admin.programme.notes.history.oldHidden'))).toBeNull();
      },
    );
  });

  it('reads a hidden text with since when and why, in both languages', async () => {
    await inBothLocales(
      () => openWith(HIDDEN),
      async (t, locale) => {
        const part = await section(t);
        expect(part.getByText(t('admin.programme.notes.hidden'))).toBeTruthy();
        expect(part.queryByText(t('admin.programme.notes.shown'))).toBeNull();
        expect(
          part.getByText(t('admin.programme.notes.hiddenAt', { date: at(t, locale, HIDDEN_AT) })),
        ).toBeTruthy();
        expect(part.getByText(REASON)).toBeTruthy();
      },
    );
  });

  it.each([
    ['null', null],
    ['absent', undefined],
  ])('draws no section where the notes are %s', async (_name, notes) => {
    openWith(notes);
    const aside = await panel();
    await aside.findByText(ar('admin.programme.detail.ordersTitle'));
    expect(aside.queryByRole('region', { name: ar('admin.programme.notes.title') })).toBeNull();
  });
});

describe('hiding the notes and showing them again (006:T049, the owner’s «أ»)', () => {
  it.each(MOVES)(
    '%s is the one action offered, says what it does, and is sent once with the edit read',
    async (move, procedure, notes, other, effects) => {
      await inBothLocales(
        () => openWith(notes),
        async (t) => {
          const part = await section(t);
          expect(
            part.queryByRole('button', { name: t(`admin.programme.notes.${other}.action`) }),
          ).toBeNull();
          fireEvent.click(
            part.getByRole('button', { name: t(`admin.programme.notes.${move}.action`) }),
          );
          const box = await dialogTitled(
            t(`admin.programme.notes.${move}.title`, { student: 'Huda Samir' }),
          );
          for (const effect of effects) {
            expect(
              box.getByText(t(`admin.programme.notes.${move}.effects.${effect}` as MessageKey)),
            ).toBeTruthy();
          }
          fireEvent.click(
            box.getByRole('button', { name: t('admin.dialogs.confirm.common.cancel') }),
          );
        },
      );
      const { api } = openWith(notes);
      api.programmes[procedure].mutate.mockResolvedValue({ hidden: move === 'hide' });
      fireEvent.click(
        (await section()).getByRole('button', { name: ar(`admin.programme.notes.${move}.action`) }),
      );
      const box = await dialogTitled(
        ar(`admin.programme.notes.${move}.title`, { student: 'Huda Samir' }),
      );
      const confirm = box.getByRole('button', {
        name: ar(`admin.programme.notes.${move}.confirm`),
      });
      expect(confirm.hasAttribute('disabled')).toBe(true);
      fireEvent.click(confirm);
      await settle();
      expect(api.programmes[procedure].mutate).not.toHaveBeenCalled();
      fireEvent.change(box.getByLabelText(ar(`admin.programme.notes.${move}.reasonLabel`)), {
        target: { value: `  ${REASON}  ` },
      });
      fireEvent.click(confirm);
      await waitFor(() => expect(api.programmes[procedure].mutate).toHaveBeenCalledTimes(1));
      expect(api.programmes[procedure].mutate.mock.calls[0]?.[0]).toEqual({
        enrollmentId: E1,
        textRead: 'أتم جزء تبارك',
        reason: REASON,
        idempotencyKey: expect.stringMatching(KEY),
      });
      // Read again after it, so the panel shows the notes as they stand now.
      await waitFor(() => expect(api.programmes.get.query.mock.calls.length).toBeGreaterThan(1));
    },
  );

  it.each([
    ['CONFLICT', 'notes_changed', 'admin.programme.notes.refused.notesChanged'],
    ['CONFLICT', 'already_hidden', 'admin.programme.notes.refused.alreadyHidden'],
    ['CONFLICT', 'not_hidden', 'admin.programme.notes.refused.notHidden'],
    ['NOT_FOUND', undefined, 'admin.programme.notes.refused.notFound'],
  ] as const)('says a refusal %s %s in its own words', async (code, cause, words) => {
    const { api } = openWith(SHOWN);
    api.programmes.hideNotes.mutate.mockRejectedValue(
      refusal(code, cause === undefined ? [] : [{ path: 'cause', code: cause }]),
    );
    fireEvent.click(
      (await section()).getByRole('button', { name: ar('admin.programme.notes.hide.action') }),
    );
    const box = await dialogTitled(
      ar('admin.programme.notes.hide.title', { student: 'Huda Samir' }),
    );
    fireEvent.change(box.getByLabelText(ar('admin.programme.notes.hide.reasonLabel')), {
      target: { value: REASON },
    });
    fireEvent.click(box.getByRole('button', { name: ar('admin.programme.notes.hide.confirm') }));
    expect(await box.findByText(ar(words))).toBeTruthy();
  });
});
