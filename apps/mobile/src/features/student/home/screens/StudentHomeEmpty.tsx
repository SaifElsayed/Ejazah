// T034 (FR-202), 003:T137 (FR-416, new; the notes items 17, 18; Q2 (أ)): the student's home with no
// enrollment, the first-time home. The greeting and the date; «كيف تبدأ», three grey numbered steps
// and no button, their teacher named by the student's own gender; «ابدأ باختيار مسارك», two rows with
// no icons, each opening Explore on its track; «معلمون متاحون هذا الأسبوع» from `available`, hidden
// when none. Drawn from what it is handed, with no read of its own. T074: the route's notice (the
// identity request's card) is drawn first.
// 002:T233 (diff A G7; frame st23 «الرئيسية أول مرة», `home0`): «كيف تبدأ» a hero card, the callout
// over the title «ثلاث خطوات حتى أول حلقة» and the steps; each track's row its name («مسار الإجازة»,
// «مسار الحفظ», Explore's) over its description, the teacher named by the student's gender.
import type { DiscoveryAvailableTeacher, Gender, PackageTrack } from '@ijazah/contracts';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Card, List, ListRow, Section, Text } from '../../../../design/primitives';
import { useTheme } from '../../../../design/theme';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useT } from '../../../../i18n';
import { useFormatters } from '../../../../lib/formatters';
import { TabScreen } from '../../../shared/screen';
import { TAB_LABEL } from '../../discovery/tracks';
import { DISCOVERY_ROUTE } from '../api';
import { AvailableTeachers } from '../components/AvailableTeachers';
import { HomeGreeting } from '../components/HomeGreeting';

const STEPS: readonly MessageKey[] = [
  'student.home.start.step1',
  'student.home.start.step2',
  'student.home.start.step3',
];

/** The tracks in the order the rows show them: the ijazah's first. */
const START_TRACKS: readonly PackageTrack[] = ['ijazah_track', 'recitation'];

/** 002:T233: each track's description under its name. */
const TRACK_TEXT: Readonly<Record<PackageTrack, MessageKey>> = {
  ijazah_track: 'student.home.tracks.ijazahText',
  recitation: 'student.home.tracks.recitationText',
};

export function StudentHomeEmpty({
  student,
  available,
  notice,
  bell,
}: {
  readonly student: { readonly name: string; readonly gender: Gender; readonly zone: string };
  /** «معلمون متاحون هذا الأسبوع», as `discovery.available` answers it; hidden while none. */
  readonly available?: readonly DiscoveryAvailableTeacher[];
  readonly notice?: ReactNode;
  /** 005:T029: the bell, drawn on the greeting's line. */
  readonly bell?: ReactNode;
}) {
  const t = useT();
  const format = useFormatters();
  const { color } = useTheme();
  return (
    <TabScreen pull header={null}>
      {notice}
      <HomeGreeting name={student.name} zone={student.zone} bell={bell} />
      <Card variant="hero">
        <Text variant="callout" tone="muted">
          {t('student.home.start.title')}
        </Text>
        <Text variant="title-3">{t('student.home.start.heading')}</Text>
        <View style={{ gap: tokens.space['3'] }}>
          {STEPS.map((step, index) => (
            <View
              key={step}
              style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.space['3'] }}
            >
              <View
                style={{
                  width: tokens.media.xs,
                  height: tokens.media.xs,
                  alignItems: 'center',
                  justifyContent: 'center',
                  borderRadius: tokens.radius.full,
                  borderWidth: tokens.borderWidth.hairline,
                  borderColor: color['border-strong'],
                  backgroundColor: color.bg,
                }}
              >
                <Text variant="caption" weight="bold" tone="muted">
                  {format.number(index + 1)}
                </Text>
              </View>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text tone="muted">{t(step, { gender: student.gender })}</Text>
              </View>
            </View>
          ))}
        </View>
      </Card>
      <Section title={t('student.home.tracks.title')}>
        <List>
          {START_TRACKS.map((track) => (
            <ListRow
              key={track}
              label={
                <View style={{ gap: tokens.space['1'], minWidth: 0 }}>
                  <Text weight="medium">{t(TAB_LABEL[track])}</Text>
                  <Text variant="caption" tone="muted">
                    {t(TRACK_TEXT[track], { gender: student.gender })}
                  </Text>
                </View>
              }
              onPress={() => router.navigate({ pathname: DISCOVERY_ROUTE, params: { track } })}
            />
          ))}
        </List>
      </Section>
      <AvailableTeachers teachers={available ?? []} gender={student.gender} zone={student.zone} />
    </TabScreen>
  );
}
