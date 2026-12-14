// T021 (FR-311, FR-312): a new package or one of the list, at `(teacher)/packages/[id]` (`new` for a
// new one; screens.md §13, PackageEditor). The track; the count,
// one to 52; the length, 30, 45 or 60 minutes; the total price typed in pounds and sent in piasters,
// with the price per session under it (R-212). Once the package has an enrollment (`frozen`) its
// track and length are shown as fixed and never sent. A new package is sent under one key for the
// whole draft, so a retry is the same request; `PACKAGE_FROZEN` is said
// plainly, reading the package again, after which the fixed track and length drawn are
// the package's own, never the choice the editor did not send (T069; PR #116's review). Not drawn on the board and left out: the weekly
// slots hint and the «الباقة فعّالة» check (a new package is active; pausing is the list's).
// 003:T135 (FR-311 as amended, SRS DEC-131; the owner's Q5 (a), F2): a package carries no subject and
// `PackageSubjectPicker` is gone; a new package is sent with no `subjectId`. On the ijazah track it
// names one of the teacher's approved ijazahs («الرواية», `PackageIjazahPicker`), sent as
// `credentialId`, and the save waits for one; a recitation package names none. An ijazah the server
// refuses (`ijazah_not_approved`) is said under «الرواية»; a package of the list shows its ijazah fixed.
// 006:T020 (FR-704, FR-704a; B-P4's conflict check): a programme package of the list opens its own
// form, its three prices (`ProgrammePackageForm`). B-P4 round 2 (Q-B1 (a); R-503): while the
// programme's switch is on (`platform.publicConfig.programmeEnabled`), a new package on the ijazah track
// is a programme package: its three prices (`ProgrammePriceFields`) in place of the count, the length
// and the total, sent as `prices`; `assessment_fee_unset` said in its words. Off, or on the recitation
// track, today's fields. Reading 1 (the owner, «د», 2026-11-25): while it is on, an existing unfrozen
// recitation package's track is shown fixed, as a frozen package's is, with no ijazah-track option; a
// programme is made as a new package. Off, today's choice stays.
// 006:T030 (B-FA; SRS DEC-116, FR-752; Q-p6 (a)), 006:T034 (FR-764): once the server answers
// `packageCreation`, a new package on the recitation track is a programme package too: its three prices
// with the recitation track's averages, created on its track. A track whose creation is off shows the
// owner's line under the track before any press, and the save stays disabled; a create refused
// `package_creation_off` in a race says the same line.
import type { PackageTrack, SessionLengthMinutes, TeacherFixedPackage } from '@ijazah/contracts';
import { MAX_SESSION_COUNT, SESSION_LENGTHS_MINUTES } from '@ijazah/contracts';
import { perSession, piasters, teacherShare } from '@ijazah/money';
import * as Crypto from 'expo-crypto';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import {
  ActionBar,
  Banner,
  Button,
  Field,
  Input,
  NavHeader,
  Segmented,
  Select,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useLocale, useT } from '../../../../i18n';
import { errorCodeOf, errorDetailsOf } from '../../../../lib/client';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { formatPoundAmount } from '../../../../lib/formatters';
import { StackScreen } from '../../../shared/screen';
import { NotLoaded } from '../../../shared/states';
import {
  CREATION_OFF_LINE,
  creationOffIn,
  isCreationOffRefusal,
  useAveragePrice,
  usePackageActions,
  usePackageCreation,
  usePackages,
  useProgrammeEnabled,
  useTeacherShareRate,
} from '../api';
import { TRACK_LABEL } from '../components/PackageCard';
import { useCredentials } from '../../credentials';
import {
  approvedIjazahs,
  PackageIjazahPicker,
  useIjazahLabel,
  usePackageIjazahLine,
} from '../components/PackageIjazahPicker';
import {
  EMPTY_PRICES_TEXT,
  type PricesText,
  ProgrammePackageForm,
  programmePackageRefusalOf,
  ProgrammePriceFields,
  programmePricesOf,
} from '../components/ProgrammePackageForm';
import { piastersOfPounds, poundsOf, sessionCountOf } from '../price';

const NEW = 'new';

const TRACKS: readonly PackageTrack[] = ['recitation', 'ijazah_track'];

type Refusal = 'ijazah' | 'frozen' | ErrorMessage;

/** 003:T135: the ijazah the package names is not one of the teacher's approved ijazahs. */
function isIjazahRefusal(caught: unknown): boolean {
  return (
    errorCodeOf(caught) === 'CONFLICT' &&
    errorDetailsOf(caught).some(({ code }) => code === 'ijazah_not_approved')
  );
}

export function PackageEditor() {
  const t = useT();
  const { id } = useLocalSearchParams<{ id: string }>();
  const list = usePackages();
  if (id === NEW) return <PackageForm />;
  const item = list.data?.packages.find((candidate) => candidate.id === id);
  if (item?.isProgramme === true) return <ProgrammePackageForm key={item.id} item={item} />;
  if (item !== undefined) return <PackageForm key={item.id} item={item} />;
  return (
    <StackScreen header={<EditorHeader title={t('teacher.packages.editor.title')} />}>
      <NotLoaded
        failed={list.isError || list.data !== undefined}
        error={list.error}
        onRetry={() => void list.refetch()}
      />
    </StackScreen>
  );
}

function EditorHeader({ title }: { readonly title: string }) {
  return <NavHeader title={title} back={{ kind: 'back', onPress: () => router.back() }} />;
}

function PackageForm({ item }: { readonly item?: TeacherFixedPackage }) {
  const t = useT();
  const locale = useLocale();
  const labelOf = useIjazahLabel();
  const credentials = useCredentials();
  const actions = usePackageActions();
  const shareRate = useTeacherShareRate();
  const [idempotencyKey] = useState(() => Crypto.randomUUID());
  const [credentialId, setCredentialId] = useState<string | undefined>(item?.ijazah?.credentialId);
  const [track, setTrack] = useState<PackageTrack>(item?.track ?? 'recitation');
  const [minutes, setMinutes] = useState<SessionLengthMinutes>(
    item?.sessionDurationMinutes ?? SESSION_LENGTHS_MINUTES[0],
  );
  const [countText, setCountText] = useState(item === undefined ? '' : String(item.sessionCount));
  const [priceText, setPriceText] = useState(
    item === undefined ? '' : poundsOf(piasters(item.price_piasters)),
  );
  const [picking, setPicking] = useState(false);
  const [sending, setSending] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | undefined>(undefined);
  const programmeOn = useProgrammeEnabled();
  const creation = usePackageCreation();
  const [pricesText, setPricesText] = useState<PricesText>(EMPTY_PRICES_TEXT);

  // The package as read once it is frozen: what the fixed fields draw, read again after
  // `PACKAGE_FROZEN`, so an unsent track or length never shows as the package's.
  const fixed = item?.frozen === true ? item : undefined;
  const frozen = fixed !== undefined;
  const sessionCount = sessionCountOf(countText);
  const price_piasters = piastersOfPounds(priceText);
  // 003:T113: the average for the track and length the package will have, a frozen one's own.
  const average = useAveragePrice(fixed?.track ?? track, fixed?.sessionDurationMinutes ?? minutes);
  const share_piasters =
    price_piasters !== null && shareRate !== undefined
      ? teacherShare(price_piasters, shareRate)
      : undefined;
  const countWrong = countText.trim() !== '' && sessionCount === null;
  const priceWrong = priceText.trim() !== '' && price_piasters === null;
  // B-P4 round 2 (Q-B1 (a)): a new package on the ijazah track while the switch is on; 006:T030
  // (Q-p6 (a)), 006:T034: on the recitation track once `packageCreation` is answered.
  const asProgramme =
    item === undefined &&
    ((programmeOn && track === 'ijazah_track') ||
      (creation !== undefined && track === 'recitation'));
  const creationOff = item === undefined && creationOffIn(creation, track);
  // Reading 1 («د»): the track a package of the list shows fixed, a frozen one's or, while the switch is
  // on, a recitation one's.
  // 003:T135 (the owner, 2026-12-14, third round, 2 (a)): an existing recitation package never turns
  // onto the ijazah track, the programme on or off; 006:T028's turn is removed (the server refuses it).
  // PR #174 r1 C1: nor does one that names an ijazah turn onto مسار الحفظ (the server refuses it).
  const trackLocked =
    item !== undefined && (item.track === 'recitation' || item.ijazah !== undefined);
  const shownTrack = fixed?.track ?? (trackLocked ? item.track : undefined);
  const prices = programmePricesOf(pricesText);
  // 003:T135: a new ijazah-track package names an approved ijazah; a recitation one names none.
  const naming = item === undefined && track === 'ijazah_track';
  const ijazahTerms = naming && credentialId !== undefined ? { credentialId } : {};
  const chosen = approvedIjazahs(credentials.data ?? []).find(
    (ijazah) => ijazah.credentialId === credentialId,
  );
  const fixedIjazah = usePackageIjazahLine(item);
  const ready =
    (!naming || credentialId !== undefined) &&
    !sending &&
    !creationOff &&
    (asProgramme ? prices !== null : sessionCount !== null && price_piasters !== null);

  async function createProgramme(): Promise<void> {
    if (prices === null) return;
    setSending(true);
    setRefusal(undefined);
    try {
      await actions.create({
        track,
        ...ijazahTerms,
        prices,
        isActive: true,
        idempotencyKey,
      });
      router.back();
    } catch (caught) {
      setRefusal(
        isIjazahRefusal(caught)
          ? 'ijazah'
          : isCreationOffRefusal(caught)
            ? { key: CREATION_OFF_LINE[track] }
            : programmePackageRefusalOf(caught),
      );
    } finally {
      setSending(false);
    }
  }

  async function save(): Promise<void> {
    if (asProgramme) {
      await createProgramme();
      return;
    }
    if (sessionCount === null || price_piasters === null) return;
    setSending(true);
    setRefusal(undefined);
    try {
      if (item === undefined) {
        await actions.create({
          track,
          ...ijazahTerms,
          sessionCount,
          sessionDurationMinutes: minutes,
          price_piasters,
          isActive: true,
          idempotencyKey,
        });
      } else {
        await actions.update({
          packageId: item.id,
          sessionCount,
          ...(frozen ? {} : { track, sessionDurationMinutes: minutes }),
          price_piasters,
        });
      }
      router.back();
    } catch (caught) {
      const code = errorCodeOf(caught);
      if (code === 'PACKAGE_FROZEN') void actions.refreshed();
      setRefusal(
        isIjazahRefusal(caught)
          ? 'ijazah'
          : code === 'PACKAGE_FROZEN'
            ? 'frozen'
            : genericErrorKey(caught, 'common.state.actionError'),
      );
    } finally {
      setSending(false);
    }
  }

  return (
    <StackScreen
      header={
        <EditorHeader
          title={t(
            item === undefined
              ? 'teacher.packages.editor.newTitle'
              : 'teacher.packages.editor.title',
          )}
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
      {shownTrack !== undefined ? (
        <Field label={t('teacher.packages.editor.track')}>
          <Text variant="body-lg">{t(TRACK_LABEL[shownTrack])}</Text>
        </Field>
      ) : (
        <Field
          label={t('teacher.packages.editor.track')}
          hint={t('teacher.packages.editor.trackHint')}
        >
          <Segmented
            accessibilityLabel={t('teacher.packages.editor.track')}
            options={TRACKS.map((value) => ({ value, label: t(TRACK_LABEL[value]) }))}
            value={track}
            onChange={(value) => setTrack(value as PackageTrack)}
          />
        </Field>
      )}
      {naming ? (
        <Field
          label={t('teacher.packages.editor.ijazah')}
          {...(refusal === 'ijazah'
            ? { error: t('teacher.packages.editor.error.ijazahNotApproved') }
            : {})}
        >
          <Select
            label={t('teacher.packages.editor.ijazah')}
            placeholder={t('teacher.packages.editor.ijazahPlaceholder')}
            {...(chosen === undefined ? {} : { value: labelOf(chosen) })}
            onPress={() => setPicking(true)}
          />
        </Field>
      ) : fixedIjazah !== undefined ? (
        <Field label={t('teacher.packages.editor.ijazah')}>
          <Text variant="body-lg">{fixedIjazah}</Text>
        </Field>
      ) : null}
      {creationOff ? (
        <Banner icon={{ name: 'info' }} tone="info">
          {t(CREATION_OFF_LINE[track])}
        </Banner>
      ) : null}

      {asProgramme ? (
        <ProgrammePriceFields track={track} texts={pricesText} onChange={setPricesText} />
      ) : (
        <>
          <Field
            label={t('teacher.packages.editor.sessionCount')}
            {...(countWrong
              ? {
                  error: t('teacher.packages.editor.error.sessionCount', {
                    min: 1,
                    max: MAX_SESSION_COUNT,
                  }),
                }
              : {})}
          >
            <Input value={countText} onChangeText={setCountText} keyboard="numeric" />
          </Field>

          {fixed !== undefined ? (
            <Field label={t('teacher.packages.editor.duration')}>
              <Text variant="body-lg">
                {t('common.format.duration', { minutes: fixed.sessionDurationMinutes })}
              </Text>
            </Field>
          ) : (
            <Field label={t('teacher.packages.editor.duration')}>
              <Segmented
                accessibilityLabel={t('teacher.packages.editor.duration')}
                options={SESSION_LENGTHS_MINUTES.map((value) => ({
                  value: String(value),
                  label: t('teacher.packages.editor.durationOption', { minutes: value }),
                }))}
                value={String(minutes)}
                onChange={(value) => setMinutes(Number(value) as SessionLengthMinutes)}
              />
            </Field>
          )}

          {frozen ? (
            <Banner icon={{ name: 'lock' }} tone="neutral">
              {t('teacher.packages.editor.frozenHint')}
            </Banner>
          ) : null}

          <Field
            label={t('teacher.packages.editor.totalPrice')}
            {...(priceWrong ? { error: t('teacher.packages.editor.error.price') } : {})}
            {...(price_piasters !== null && sessionCount !== null
              ? {
                  hint: t('teacher.packages.editor.perSessionHint', {
                    amount: formatPoundAmount(perSession(price_piasters, sessionCount), locale),
                  }),
                }
              : {})}
          >
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.space['3'] }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Input value={priceText} onChangeText={setPriceText} keyboard="numeric" />
              </View>
              <Text tone="muted">{t('teacher.packages.editor.currency')}</Text>
            </View>
          </Field>

          {/* 003:T104 (ADR 0025 D1, Q-A3 (a)): the price guide. The teacher's share of the price as it
              is typed, at the rate the platform answers, rounded up as the order will be; nothing while
              the rate is unread. 003:T113 (SRS DEC-88): beside it, the other teachers' average price
              per session on the same track and length; nothing when fewer than three have one. */}
          {share_piasters !== undefined || average.state === 'read' ? (
            <View style={{ gap: tokens.space['1'] }}>
              {share_piasters !== undefined && shareRate !== undefined ? (
                <Text tone="muted">
                  {t('money.packageEditor.teacherShare', {
                    amount: formatPoundAmount(share_piasters, locale),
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
          ) : null}
        </>
      )}

      {item === undefined ? null : (
        <Banner icon={{ name: 'info' }} tone="info">
          {t('teacher.packages.editor.editNote')}
        </Banner>
      )}

      {refusal === 'frozen' ? (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t('teacher.packages.editor.error.frozen')}
        </Banner>
      ) : typeof refusal === 'object' ? (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(refusal.key, refusal.values)}
        </Banner>
      ) : null}

      {item === undefined ? (
        <PackageIjazahPicker
          open={picking}
          {...(credentialId === undefined ? {} : { value: credentialId })}
          onChange={(id) => {
            setCredentialId(id);
            if (refusal === 'ijazah') setRefusal(undefined);
          }}
          onClose={() => setPicking(false)}
        />
      ) : null}
    </StackScreen>
  );
}
