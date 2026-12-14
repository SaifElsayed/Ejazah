// 006:T020 (FR-704, FR-704a; ADR 0024, R-503; B-P4's conflict check): a programme package in the
// editor. Its track (and, 003:T135, the ijazah it names) is fixed and shown, no subject; its three session prices, for 30, 45 and 60
// minutes, are typed in pounds and sent in piasters (`price.ts` over `packages/money`), as `prices`
// alone: a programme package has no count, length or total until an offer (R-506). Beside each price,
// what today's editor shows beside its own: the teacher's share of it at the rate the platform answers
// (003:T104, Q-A3 (a)), and the other teachers' average price per session on the ijazah track for
// that length (`useAveragePrice`, one call per length, SRS DEC-88, FR-704a); nothing while unread or
// when fewer than three teachers have one. A change reaches later offers only (FR-705).
// B-P4 round 2 (Q-B1 (a)): the three prices' fields and their reading are shared with a new package's
// editor (`ProgrammePriceFields`, `programmePricesOf`); `assessment_fee_unset` is said in its words.
// 006:T030 (B-FA; SRS DEC-116, FR-752): a recitation programme package's averages are the recitation
// track's; a new programme package's, its chosen track's (Q-p6 (a)).
// 003:T143 (the owner's C5 (أ), 2026-12-13): with all three lengths read and none with an average,
// the line that the average needs 3 other teachers on the track and length, once, under the three.
// 003:T143 (SRS DEC-88, DEC-130; the notes item 50ل): the average under each length after «نصيبك»
// reads «متوسط الشيوخ {amount} ج.م», and under the three, once, «المتوسط من أسعار الشيوخ الآخرين…»
// while one length has an average; with fewer than three others on every length, neither.
import type {
  PackageTrack,
  ProgrammePrices,
  SessionLengthMinutes,
  TeacherProgrammePackage,
} from '@ijazah/contracts';
import { SESSION_LENGTHS_MINUTES } from '@ijazah/contracts';
import { piasters, teacherShare } from '@ijazah/money';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import {
  ActionBar,
  Banner,
  Button,
  Field,
  Input,
  NavHeader,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useLocale, useT } from '../../../../i18n';
import { errorCodeOf, errorDetailsOf } from '../../../../lib/client';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { formatPoundAmount } from '../../../../lib/formatters';
import { StackScreen } from '../../../shared/screen';
import { useAveragePrice, usePackageActions, useTeacherShareRate } from '../api';
import { piastersOfPounds, poundsOf } from '../price';
import { TRACK_LABEL } from './PackageCard';
import { usePackageIjazahLine } from './PackageIjazahPicker';

/** The three prices as typed, in pounds, by length. */
export type PricesText = Readonly<Record<SessionLengthMinutes, string>>;

/** A new programme package's prices before anything is typed. */
export const EMPTY_PRICES_TEXT: PricesText = { 30: '', 45: '', 60: '' };

/** The three prices typed, in piasters, or null while one of them is not a price above zero. */
export function programmePricesOf(texts: PricesText): ProgrammePrices | null {
  const m30_piasters = piastersOfPounds(texts[30]);
  const m45_piasters = piastersOfPounds(texts[45]);
  const m60_piasters = piastersOfPounds(texts[60]);
  if (m30_piasters === null || m45_piasters === null || m60_piasters === null) return null;
  return { m30_piasters, m45_piasters, m60_piasters };
}

/**
 * The words for a refused programme package: the assessment's fee unset (`assessment_fee_unset`,
 * FR-704) in its own words, any other refusal the generic error.
 */
export function programmePackageRefusalOf(caught: unknown): ErrorMessage {
  const unset = errorDetailsOf(caught).some(({ code }) => code === 'assessment_fee_unset');
  return errorCodeOf(caught) === 'CONFLICT' && unset
    ? { key: 'programme.teacher.package.feeUnset' }
    : genericErrorKey(caught, 'common.state.actionError');
}

/** One length's price: its field, the share of what is typed and the length's average. */
function LengthPrice({
  track,
  minutes,
  text,
  shareRate,
  onChange,
}: {
  readonly track: PackageTrack;
  readonly minutes: SessionLengthMinutes;
  readonly text: string;
  readonly shareRate: number | undefined;
  readonly onChange: (text: string) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const average = useAveragePrice(track, minutes);
  const price_piasters = piastersOfPounds(text);
  const wrong = text.trim() !== '' && price_piasters === null;
  return (
    <View testID={`length-price-${minutes}`} style={{ gap: tokens.space['1'] }}>
      <Field
        label={t('programme.teacher.package.price', { minutes })}
        {...(wrong ? { error: t('teacher.packages.editor.error.price') } : {})}
      >
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.space['3'] }}>
          <View style={{ flex: 1, minWidth: 0 }}>
            <Input value={text} onChangeText={onChange} keyboard="numeric" />
          </View>
          <Text tone="muted">{t('teacher.packages.editor.currency')}</Text>
        </View>
      </Field>
      {price_piasters !== null && shareRate !== undefined ? (
        <Text tone="muted">
          {t('money.packageEditor.teacherShare', {
            amount: formatPoundAmount(teacherShare(price_piasters, shareRate), locale),
            percent: shareRate,
          })}
        </Text>
      ) : null}
      {average.state === 'read' ? (
        <Text tone="muted">
          {t('money.packageEditor.averagePrice', {
            amount: formatPoundAmount(average.average_piasters, locale),
          })}
        </Text>
      ) : null}
    </View>
  );
}

/** The three prices' fields, 30, 45 and 60 minutes, each with its share and its average. */
export function ProgrammePriceFields({
  track = 'ijazah_track',
  texts,
  onChange,
}: {
  /** The track whose averages are drawn. */
  readonly track?: PackageTrack;
  readonly texts: PricesText;
  readonly onChange: (texts: PricesText) => void;
}) {
  const t = useT();
  const shareRate = useTeacherShareRate();
  // The same reads each length draws (one query per length, shared): the note under the three shows
  // while any of them has an average; the line for fewer than 3 once all are read with none.
  const averages = [
    useAveragePrice(track, 30),
    useAveragePrice(track, 45),
    useAveragePrice(track, 60),
  ];
  return (
    <>
      {SESSION_LENGTHS_MINUTES.map((minutes) => (
        <LengthPrice
          key={minutes}
          track={track}
          minutes={minutes}
          text={texts[minutes]}
          shareRate={shareRate}
          onChange={(text) => onChange({ ...texts, [minutes]: text })}
        />
      ))}
      {averages.some(({ state }) => state === 'read') ? (
        <Text variant="caption" tone="muted">
          {t('money.packageEditor.averageNote')}
        </Text>
      ) : null}
      {averages.every(({ state }) => state === 'none') ? (
        <Text variant="caption" tone="muted">
          {t('money.packageEditor.averageNone')}
        </Text>
      ) : null}
    </>
  );
}

export function ProgrammePackageForm({ item }: { readonly item: TeacherProgrammePackage }) {
  const t = useT();
  const ijazahLine = usePackageIjazahLine(item);
  const actions = usePackageActions();
  const [texts, setTexts] = useState<PricesText>(() => ({
    30: poundsOf(piasters(item.prices.m30_piasters)),
    45: poundsOf(piasters(item.prices.m45_piasters)),
    60: poundsOf(piasters(item.prices.m60_piasters)),
  }));
  const [sending, setSending] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const prices = programmePricesOf(texts);
  const ready = prices !== null && !sending;

  async function save(): Promise<void> {
    if (prices === null) return;
    setSending(true);
    setFailure(null);
    try {
      await actions.update({
        packageId: item.id,
        prices,
      });
      router.back();
    } catch (caught: unknown) {
      setFailure(programmePackageRefusalOf(caught));
    } finally {
      setSending(false);
    }
  }

  return (
    <StackScreen
      header={
        <NavHeader
          title={t('teacher.packages.editor.title')}
          back={{ kind: 'back', onPress: () => router.back() }}
        />
      }
      footer={
        <ActionBar>
          <Button
            label={t('teacher.packages.editor.save')}
            layout="block"
            loading={sending}
            disabled={!ready}
            onPress={() => void save()}
          />
        </ActionBar>
      }
    >
      <Field label={t('teacher.packages.editor.track')}>
        <Text variant="body-lg">{t(TRACK_LABEL[item.track])}</Text>
      </Field>
      {ijazahLine === undefined ? null : (
        <Field label={t('teacher.packages.editor.ijazah')}>
          <Text variant="body-lg">{ijazahLine}</Text>
        </Field>
      )}
      <ProgrammePriceFields track={item.track} texts={texts} onChange={setTexts} />
      <Banner icon={{ name: 'info' }} tone="info">
        {t('programme.teacher.package.editNote')}
      </Banner>
      {failure === null ? null : (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      )}
    </StackScreen>
  );
}
