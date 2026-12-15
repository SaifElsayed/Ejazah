// 006:T049 (R4; SRS DEC-140; FR-795, FR-796 as amended, FR-801; the owner's «أ» of 2026-12-15): the
// notes field of `OfferForm` rendered by itself, in Arabic and English. Each track's example ends
// with the amount recited in one session; opened on the pair's earlier notes, a line says where they
// come from, and none when there are none; notes the administration hid are not there, and a line
// says why the field is empty and that others may be written.
import type { ProgrammeOfferTerms } from '@ijazah/contracts';
import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, screen } from '@testing-library/react-native';

import { inBothDirections, renderIn, unmarked } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, translate } from '../../../i18n';
import type { Direction } from '../../../lib/direction';
import { OfferForm } from './components/OfferForm';

afterEach(cleanup);

const said = (direction: Direction, key: MessageKey) =>
  translate(direction === 'rtl' ? 'ar' : 'en', key);

const TERMS: ProgrammeOfferTerms = {
  slotMinutes: 60,
  prices: { m30_piasters: 16_000, m45_piasters: 21_000, m60_piasters: 26_000 },
};
const LAST = 'يحفظ نصف القرآن، ويحتاج إلى ضبط المدود';

const form = (
  over: {
    readonly terms?: Partial<ProgrammeOfferTerms>;
    readonly track?: 'recitation' | 'ijazah_track';
    readonly notesHidden?: boolean;
  } = {},
) => (
  <OfferForm
    terms={{ ...TERMS, ...over.terms }}
    track={over.track ?? 'ijazah_track'}
    assessmentPaid={null}
    offerDueAt={null}
    when={(instant) => instant}
    onSend={jest.fn(async () => undefined)}
    {...(over.notesHidden === undefined ? {} : { notesHidden: over.notesHidden })}
  />
);

describe('the offer’s notes field (006:T049)', () => {
  it.each([
    [
      'ijazah_track',
      'مثال: مستوى الإتقان، وسلامة المخارج والصفات، وضبط أحكام التجويد، وطلاقة التسميع، ومقدار التسميع في الحلقة الواحدة.',
    ],
    [
      'recitation',
      'مثال: قوة الحفظ وثباته، ونوع الأخطاء الغالبة (نسيان أو تشابه أو تجويد)، وسرعة الاستيعاب، ومقدار التسميع في الحلقة الواحدة.',
    ],
  ] as const)('ends the %s example with the amount recited in one session', async (track, hint) => {
    const key =
      `programme.teacher.offer.notesHint${track === 'recitation' ? 'Recitation' : 'Ijazah'}` as const;
    expect(unmarked(translate('ar', key))).toBe(hint);
    expect(translate('en', key)).toMatch(/how much is recited in one session\.$/);
    await inBothDirections(
      () => form({ track }),
      async (_rendered, direction) => {
        expect(screen.getByText(said(direction, key))).toBeTruthy();
      },
    );
  });

  it('opened on the pair’s earlier notes, says where they come from', async () => {
    await inBothDirections(
      () => form({ terms: { lastNotes: LAST } }),
      async (_rendered, direction) => {
        expect(screen.getByDisplayValue(LAST)).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'programme.teacher.offer.notesFromBefore')),
        ).toBeTruthy();
        expect(
          screen.queryByText(said(direction, 'programme.teacher.offer.notesHidden')),
        ).toBeNull();
      },
    );
    expect(unmarked(translate('ar', 'programme.teacher.offer.notesFromBefore'))).toBe(
      'من اشتراككما السابق. عدّلها إن تغيّر شيء.',
    );
  });

  it.each([
    ['null', { lastNotes: null }],
    ['absent', {}],
  ])('says nothing of an earlier subscription when the last notes are %s', async (_name, terms) => {
    await renderIn('rtl', form({ terms }));
    expect(screen.queryByText(said('rtl', 'programme.teacher.offer.notesFromBefore'))).toBeNull();
    expect(screen.queryByText(said('rtl', 'programme.teacher.offer.notesHidden'))).toBeNull();
  });

  it('with the earlier notes hidden, opens empty and says the administration hid them', async () => {
    await inBothDirections(
      () => form({ terms: { lastNotes: null }, notesHidden: true }),
      async (_rendered, direction) => {
        expect(
          screen.getByLabelText(said(direction, 'programme.teacher.offer.notes')).props.value,
        ).toBe('');
        expect(
          screen.getByText(said(direction, 'programme.teacher.offer.notesHidden')),
        ).toBeTruthy();
      },
    );
    expect(unmarked(translate('ar', 'programme.teacher.offer.notesHidden'))).toBe(
      'أخفت الإدارة هذه الملاحظات عن الطالب. يمكنك كتابة ملاحظات أخرى.',
    );
  });
});
