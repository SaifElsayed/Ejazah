// T030 (FR-336, FR-DISC-4, FR-PROFILE-6, FR-PROFILE-7): the teacher's profile a student opens from
// discovery (screens.md §4, `TeacherProfile`). The photo when one is set (the only place a student
// sees it), else the initials; the name, the gender and the subjects; the rating line, or the
// no-reviews line with no stars; the bio, the qualification and the active packages. No riwaya,
// tariq or chain, which are Phase 4's (FR-ISNAD-5). An excluded teacher is the unknown-teacher
// state, with no hint of why (R-GENDER-2); the shared states draw loading, failure and offline.
// T044 (FR-BOOK-1, screens.md §4 and §5): the student chooses a package, the first until another is
// pressed, and the action bar «اختيار الموعد · {package}» opens the booking sheet for it over the page.
// 005:T021 (FR-611, FR-614; B47's Q-R4 (a)): «إبلاغ» opens the report and flag sheet on the teacher
// the profile shows (`teacherId`), from the profile; an unknown teacher offers none.
// 006:T019 (FR-701): a programme package's bar names its assessment's time.
// 003:T136 (FR-336 as amended; the notes items 31, 36, 50ي, 50ب8; frames «صفحة المعلم», «صفحة
// المعلمة», «السند»): no gender badge, no subjects, no rating and no «لا تقييمات بعد» (until reviews
// ship); the tracks the teacher is listed on («مسار الإجازة»، «مسار الحفظ») under the name. «السند»:
// one row per approved ijazah with a chain (`discovery.teacher`'s `ijazahs`, read after the
// predicate), «عرض السند كاملًا · {n} جيلًا» for one, each named «إجازة برواية …» for more, where n
// counts the teacher's own line; it opens the chain in a sheet (`Chain`): the riwaya and its tariq
// first, the chain from the Prophet ﷺ to the teacher, the middle folded.
// 002:T235 (frames st39, st42, st67; the owner's yes, round 1, 6): «الشيخ» / «المعلمة» before the
// name and the chain's holder (`lib/party.ts`'s helper); the button «اختيار المواعيد · …», or «احجز
// مجددًا · …» on a package booked again with no assessment.
// 006:T059 (FR-805, FR-807): above the packages, the discount's own text where the server explains it,
// or why nothing can be paid from the student's country, which the booking sheet says too in place
// of its buttons; the teacher and the times stay open to read.
// 002:T248 (the owner's round 1, 19): «سنوات التدريس» under the qualification, when answered.
import type {
  DiscoveryTeacherIjazah,
  DiscoveryTeacherOutput,
  DiscoveryTeacherPackage,
} from '@ijazah/contracts';
import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import {
  ActionBar,
  Button,
  EmptyState,
  List,
  ListRow,
  Section,
  Sheet,
  SheetScrollView,
  Skeleton,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useLocale, useT } from '../../../../i18n';
import { useTeacherTitle } from '../../../../lib/party';
import { pricingRefusalKey } from '../../../../lib/play-country';
import { initialOf } from '../../../shared/account';
import { Chain } from '../../../shared/credentials/components/Chain';
import { ReportEntry } from '../../../shared/reports';
import { BookingSheet } from '../../booking';
import { BackBar, StackScreen } from '../../../shared/screen';
import { useNewBookingsOpen } from '../../checkout/new-bookings';
import { NotLoaded, OfflineNotice } from '../../../shared/states';
import { ProfilePackage } from '../components/ProfilePackage';
import { usePackageName, useRiwayaName } from '../../../shared/packages';
import { PersonPhoto } from '../../../shared/photo';
import { TAB_LABEL } from '../tracks';
import { isTeacherId, isUnknownTeacher, useDiscoveryTeacher } from '../teacher-api';

export function TeacherProfile() {
  const params = useLocalSearchParams<{ teacherId: string }>();
  const teacherId = typeof params.teacherId === 'string' ? params.teacherId : '';
  const profile = useDiscoveryTeacher(teacherId);
  const retry = () => void profile.refetch();
  const [chosenId, setChosenId] = useState<string | null>(null);
  const [booking, setBooking] = useState(false);
  const packages = profile.data?.packages ?? [];
  const chosen = packages.find(({ packageId }) => packageId === chosenId) ?? packages[0];
  return (
    <StackScreen
      header={<BackBar onPress={() => router.back()} />}
      footer={
        chosen === undefined || isUnknownTeacher(profile.error) ? undefined : (
          <ChooseSlot item={chosen} onPress={() => setBooking(true)} />
        )
      }
    >
      {!isTeacherId(teacherId) || isUnknownTeacher(profile.error) ? (
        <UnknownTeacher />
      ) : profile.data === undefined ? (
        <NotLoaded
          failed={profile.isError}
          error={profile.error}
          onRetry={retry}
          loading={<Skeleton shape="block" />}
        />
      ) : (
        <>
          <OfflineNotice onRetry={retry} />
          <Profile
            teacher={profile.data}
            chosenId={chosen?.packageId}
            onChoose={setChosenId}
            refresh={retry}
          />
          {booking && chosen !== undefined ? (
            <BookingSheet
              item={chosen}
              pricing={profile.data.pricing}
              onClose={() => setBooking(false)}
            />
          ) : null}
        </>
      )}
    </StackScreen>
  );
}

function UnknownTeacher() {
  const t = useT();
  return (
    <EmptyState
      icon={{ name: 'user-x' }}
      title={t('student.teacherProfile.notFound.title')}
      text={t('student.teacherProfile.notFound.text')}
    />
  );
}

/** «اختيار الموعد · {package}»: the booking sheet for the package chosen. */
function ChooseSlot({
  item,
  onPress,
}: {
  readonly item: DiscoveryTeacherPackage;
  readonly onPress: () => void;
}) {
  const t = useT();
  const packageNameOf = usePackageName();
  // R3 integration, the owner's six subject-name lines (a): the programme's package by its name too.
  const named = packageNameOf({ track: item.track, riwaya: item.ijazah?.riwaya });
  // 002:T250: new bookings turned off, the line in place of the button.
  if (!useNewBookingsOpen()) {
    return (
      <ActionBar>
        <Text variant="callout" align="center">
          {t('student.booking.newBookings.off')}
        </Text>
      </ActionBar>
    );
  }
  return (
    <ActionBar>
      <Button
        label={
          // 002:T235 (st39, st42): «اختيار المواعيد · …», or «احجز مجددًا · …» with no assessment.
          item.isProgramme === true
            ? t(
                item.bookAgainOpen === true
                  ? 'programme.student.profile.bookAgain'
                  : 'programme.student.profile.chooseSlot',
                { subject: named },
              )
            : t('student.teacherProfile.chooseSlot', {
                package: t('common.format.packageShort', {
                  subject: named,
                  count: item.sessionCount,
                }),
              })
        }
        layout="block"
        onPress={onPress}
      />
    </ActionBar>
  );
}

function Profile({
  teacher,
  chosenId,
  onChoose,
  refresh,
}: {
  readonly teacher: DiscoveryTeacherOutput;
  readonly chosenId: string | undefined;
  readonly onChoose: (packageId: string) => void;
  /** Reads the teacher again, for a fresh link to the photo. */
  readonly refresh: () => void;
}) {
  const t = useT();
  const title = useTeacherTitle();
  return (
    <>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: tokens.space['4'] }}>
        <PersonPhoto
          title={title(teacher.displayName)}
          initials={initialOf(teacher.displayName)}
          size="2xl"
          refresh={refresh}
          {...(teacher.photoUrl === undefined ? {} : { imageUri: teacher.photoUrl })}
        />
        <View style={{ flex: 1, minWidth: 0, gap: tokens.space['1'] }}>
          <Text variant="title-2">{title(teacher.displayName)}</Text>
          <Tracks teacher={teacher} />
        </View>
      </View>
      <Text variant="callout">{teacher.bio}</Text>
      <Section title={t('student.teacherProfile.qualification')}>
        <Text variant="callout">{teacher.qualificationSummary}</Text>
      </Section>
      {teacher.yearsTeaching === undefined ? null : (
        <Section title={t('student.teacherProfile.yearsTeaching')}>
          <Text variant="callout">
            {t('student.teacherProfile.yearsTeachingValue', { count: teacher.yearsTeaching })}
          </Text>
        </Section>
      )}
      <Isnad teacher={teacher} />
      {teacher.packages.length === 0 ? null : (
        <Section title={t('student.teacherProfile.packages')}>
          <PricingLine pricing={teacher.pricing} />
          {teacher.packages.map((item) => (
            <ProfilePackage
              key={item.packageId}
              item={item}
              selected={item.packageId === chosenId}
              onPress={() => onChoose(item.packageId)}
            />
          ))}
        </Section>
      )}
      <View style={{ alignItems: 'flex-start' }}>
        <ReportEntry
          label={t('student.teacherProfile.report')}
          target={{
            userId: teacher.teacherId,
            role: 'teacher',
            name: title(teacher.displayName),
            place: { context: 'profile' },
          }}
        />
      </View>
    </>
  );
}

/** 006:T059: the discount's text, or why nothing can be paid; nothing otherwise. */
function PricingLine({ pricing }: Pick<DiscoveryTeacherOutput, 'pricing'>) {
  const t = useT();
  const locale = useLocale();
  if (pricing?.payable === false) {
    return (
      <Text variant="callout" tone="muted">
        {t(pricingRefusalKey(pricing.cause))}
      </Text>
    );
  }
  return pricing?.explanation === undefined ? null : (
    <Text variant="callout">{pricing.explanation[locale]}</Text>
  );
}

/** 003:T136: the tracks the teacher is listed on, in place of the gender and the subjects. */
function Tracks({ teacher }: { readonly teacher: DiscoveryTeacherOutput }) {
  const t = useT();
  const tracks = teacher.tracks ?? [];
  if (tracks.length === 0) return null;
  return (
    <Text variant="callout" tone="muted">
      {tracks
        .map((track) => t(TAB_LABEL[track]))
        .join(t('student.teacherProfile.subjectsSeparator'))}
    </Text>
  );
}

/**
 * 003:T136 (50ي): «السند», a row per approved ijazah with a chain, opening its chain in a sheet;
 * nothing when none carries one.
 */
function Isnad({ teacher }: { readonly teacher: DiscoveryTeacherOutput }) {
  const t = useT();
  const riwayaOf = useRiwayaOf();
  const title = useTeacherTitle();
  const [open, setOpen] = useState<DiscoveryTeacherIjazah | null>(null);
  const ijazahs = (teacher.ijazahs ?? []).filter(({ chain }) => chain.length > 0);
  if (ijazahs.length === 0) return null;
  const heading = t('student.teacherProfile.isnad.heading');
  return (
    <Section title={heading}>
      <List>
        {ijazahs.map((ijazah) => (
          <ListRow
            key={ijazah.credentialId}
            label={
              ijazahs.length === 1
                ? t('student.teacherProfile.showFullChain')
                : t('common.format.ijazahIn', { riwaya: riwayaOf(ijazah) })
            }
            // The teacher's own line is the chain's last generation (the frame «السند»).
            value={t('common.unit.generations', { count: ijazah.chain.length + 1 })}
            onPress={() => setOpen(ijazah)}
          />
        ))}
      </List>
      {open === null ? null : (
        <Sheet open onClose={() => setOpen(null)} title={heading} snapPoints={[0.9]}>
          <SheetScrollView>
            <Chain
              generations={open.chain}
              holder={title(teacher.displayName)}
              riwaya={
                open.tariq === undefined
                  ? riwayaOf(open)
                  : t('student.teacherProfile.isnad.riwayaValue', {
                      riwaya: riwayaOf(open),
                      tariq: open.tariq,
                    })
              }
            />
          </SheetScrollView>
        </Sheet>
      )}
    </Section>
  );
}

/** An ijazah's riwaya: the list's name, or the riwaya as transcribed on an older unlinked one. */
function useRiwayaOf(): (ijazah: DiscoveryTeacherIjazah) => string {
  const nameOf = useRiwayaName();
  return (ijazah) =>
    ijazah.riwaya === undefined ? (ijazah.riwayaText ?? '') : nameOf(ijazah.riwaya);
}
