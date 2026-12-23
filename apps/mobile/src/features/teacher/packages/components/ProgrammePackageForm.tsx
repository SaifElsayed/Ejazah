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
// 006:T058 (FR-804; SRS DEC-148): the three are typed in dollars and sent in US cents (`usdPrices`), each
// with its equivalent, the teacher's share and the average in `PriceGuide`. A package of before holds
// none: it opens empty under the owner's line, and saving it makes it active again, unless its track's
// creation is off.
import type {
  PackageTrack,
  ProgrammeUsdPrices,
  SessionLengthMinutes,
  TeacherProgrammePackage,
} from '@ijazah/contracts';
import { MAX_PACKAGE_PRICE_USD_CENTS, SESSION_LENGTHS_MINUTES } from '@ijazah/contracts';
import { usdCents } from '@ijazah/money';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import {
  ActionBar,
  Banner,
  Button,
  Field,
  Input,
  List,
  ListRow,
  NavHeader,
  Note,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { errorCodeOf, errorDetailsOf } from '../../../../lib/client';
import { useFormatters } from '../../../../lib/formatters';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { StackScreen } from '../../../shared/screen';
import {
  CREATION_OFF_LINE,
  creationOffIn,
  isCreationOffRefusal,
  useAveragePrice,
  usePackageActions,
  usePackageCreation,
} from '../api';
import { dollarsOf, isPastMostDollars, usdCentsOfDollars } from '../price';
import { TRACK_LABEL } from './PackageCard';
import { usePackageIjazahLine } from './PackageIjazahPicker';
import { AverageLine, PriceLines } from './PriceGuide';

/** The three prices as typed, in dollars, by length. */
export type PricesText = Readonly<Record<SessionLengthMinutes, string>>;

/** A new programme package's prices before anything is typed. */
export const EMPTY_PRICES_TEXT: PricesText = { 30: '', 45: '', 60: '' };

/** The three prices typed, in US cents, or null while one of them is not a price above zero. */
export function programmePricesOf(texts: PricesText): ProgrammeUsdPrices | null {
  const m30_usd_cents = usdCentsOfDollars(texts[30]);
  const m45_usd_cents = usdCentsOfDollars(texts[45]);
  const m60_usd_cents = usdCentsOfDollars(texts[60]);
  if (m30_usd_cents === null || m45_usd_cents === null || m60_usd_cents === null) return null;
  return { m30_usd_cents, m45_usd_cents, m60_usd_cents };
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

/** One length's price: its field, what it comes to and brings, and the length's average. */
function LengthPrice({
  track,
  minutes,
  text,
  onChange,
}: {
  readonly track: PackageTrack;
  readonly minutes: SessionLengthMinutes;
  readonly text: string;
  readonly onChange: (text: string) => void;
}) {
  const t = useT();
  const average = useAveragePrice(track, minutes);
  const price_usd_cents = usdCentsOfDollars(text);
  const format = useFormatters();
  const error =
    text.trim() === '' || price_usd_cents !== null
      ? undefined
      : isPastMostDollars(text)
        ? t('money.packageEditor.priceTooHigh', {
            amount: format.number(Number(dollarsOf(usdCents(MAX_PACKAGE_PRICE_USD_CENTS)))),
          })
        : t('money.packageEditor.priceWrong');
  return (
    <View testID={`length-price-${minutes}`}>
      <ListRow
        label={
          <View style={{ gap: tokens.space['1'] }}>
            <Text>{t('common.format.duration', { minutes })}</Text>
            {error === undefined ? null : (
              <Text variant="caption" tone="danger">
                {error}
              </Text>
            )}
            {price_usd_cents === null ? null : <PriceLines price_usd_cents={price_usd_cents} />}
            <AverageLine average={average} />
          </View>
        }
        trailing={
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.space['2'] }}>
            <Input
              size="row"
              value={text}
              onChangeText={onChange}
              keyboard="numeric"
              error={error !== undefined}
              accessibilityLabel={t('programme.teacher.package.price', { minutes })}
            />
            <Text tone="muted">{t('money.packageEditor.unit')}</Text>
          </View>
        }
      />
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
  // The same reads each length draws (one query per length, shared): the note under the three shows
  // while any of them has an average; the line for fewer than 3 once all are read with none, its
  // number the server's (006:T074), so no line while an answer carries none.
  const averages = [
    useAveragePrice(track, 30),
    useAveragePrice(track, 45),
    useAveragePrice(track, 60),
  ];
  const none = averages.flatMap((average) =>
    average.state === 'none' ? [average.minTeachers] : [],
  );
  const minTeachers = none.length === averages.length ? none[0] : undefined;
  return (
    <>
      <List header={t('money.packageEditor.heading')}>
        {SESSION_LENGTHS_MINUTES.map((minutes) => (
          <LengthPrice
            key={minutes}
            track={track}
            minutes={minutes}
            text={texts[minutes]}
            onChange={(text) => onChange({ ...texts, [minutes]: text })}
          />
        ))}
      </List>
      {averages.some(({ state }) => state === 'read') ? (
        <Note>{t('money.packageEditor.averageNote')}</Note>
      ) : null}
      {minTeachers !== undefined ? (
        <Note>{t('money.packageEditor.averageNone', { count: minTeachers })}</Note>
      ) : null}
    </>
  );
}

export function ProgrammePackageForm({ item }: { readonly item: TeacherProgrammePackage }) {
  const t = useT();
  const ijazahLine = usePackageIjazahLine(item);
  const actions = usePackageActions();
  const creation = usePackageCreation();
  const { usdPrices } = item;
  const [texts, setTexts] = useState<PricesText>(() =>
    usdPrices === undefined
      ? EMPTY_PRICES_TEXT
      : {
          30: dollarsOf(usdCents(usdPrices.m30_usd_cents)),
          45: dollarsOf(usdCents(usdPrices.m45_usd_cents)),
          60: dollarsOf(usdCents(usdPrices.m60_usd_cents)),
        },
  );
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
        usdPrices: prices,
        ...(usdPrices === undefined && !creationOffIn(creation, item.track)
          ? { isActive: true }
          : {}),
      });
      router.back();
    } catch (caught: unknown) {
      setFailure(
        isCreationOffRefusal(caught)
          ? { key: CREATION_OFF_LINE[item.track] }
          : programmePackageRefusalOf(caught),
      );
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
      {usdPrices === undefined ? (
        <Banner icon={{ name: 'info' }} tone="info">
          {t('money.packageEditor.dollarsRequired')}
        </Banner>
      ) : null}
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
