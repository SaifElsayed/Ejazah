// T045 (FR-358, screens.md §5): the one payment summary as the checkout screens draw it: the
// teacher, then the package as subject · sessions · minutes with its track's badge, then, where the
// screen gives them, the first and last session dates the student would get if confirmed now
// (FR-386, T085: `checkout.current`'s previews, each its local date in the slot's zone, drawn as the
// calendar date `PaymentSuccess` compares it with), then what each screen adds (the total, the
// amount, the time left, the status). The boards' weekly slot row is not drawn (T085 names the dates).
// 002:T236 (st44, st45): the teacher titled «الشيخ» / «المعلمة» (T235's helper); an assessment's
// package as «{package} · حلقة التقييم» with its track's badge, the session dates left to the caller.
import type { CheckoutSummary, PackageTrack, SessionPreview } from '@ijazah/contracts';
import { View } from 'react-native';

import { Summary, type SummaryProps, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useT } from '../../../../i18n';
import { usePackageName } from '../../../shared/packages';
import { useFormatters } from '../../../../lib/formatters';
import { useTeacherTitle } from '../../../../lib/party';
import { TrackTag } from '../../discovery/components/TrackTag';

const TRACK_LABEL: Readonly<Record<PackageTrack, MessageKey>> = {
  recitation: 'common.track.recitation',
  ijazah_track: 'common.track.ijazahTrack',
};

type Row = SummaryProps['rows'][number];

/** The first and last session a confirmation now would give (FR-386). */
export interface SessionDates {
  readonly firstSession: SessionPreview;
  readonly lastSession: SessionPreview;
}

export function OrderSummary({
  summary,
  label,
  sessions,
  rows = [],
  assessment = false,
}: {
  readonly summary: CheckoutSummary;
  /** What a screen reader calls the summary: «الطلب», «الطلب السابق». */
  readonly label: string;
  /** Drawn after the package when given: «أول جلسة», «آخر جلسة». */
  readonly sessions?: SessionDates;
  readonly rows?: readonly Row[];
  /** 002:T236: a programme's assessment, its package written «… · حلقة التقييم». */
  readonly assessment?: boolean;
}) {
  const t = useT();
  const format = useFormatters();
  const titled = useTeacherTitle();
  const dates: readonly Row[] =
    sessions === undefined
      ? []
      : [
          {
            label: t('student.checkout.firstSession'),
            value: format.calendarDate(sessions.firstSession.localDate),
          },
          {
            label: t('student.checkout.lastSession'),
            value: format.calendarDate(sessions.lastSession.localDate),
          },
        ];
  return (
    <View accessibilityLabel={label}>
      <Summary
        look="order"
        rows={[
          { label: t('student.checkout.teacher'), value: titled(summary.teacher.displayName) },
          {
            label: t('student.checkout.package'),
            value: <PackageValue summary={summary} assessment={assessment} />,
          },
          ...dates,
          ...rows,
        ]}
      />
    </View>
  );
}

function PackageValue({
  summary,
  assessment,
}: {
  readonly summary: CheckoutSummary;
  readonly assessment: boolean;
}) {
  const t = useT();
  const nameOf = usePackageName();
  return (
    <View
      style={{
        flex: 1,
        flexDirection: 'row',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'flex-end',
        gap: tokens.space['2'],
      }}
    >
      <Text variant="body" weight="medium" align="end">
        {assessment
          ? t('student.checkout.assessmentPackage', { package: nameOf(summary) })
          : t('student.checkout.packageValue', {
              subject: nameOf(summary),
              sessions: t('common.sessions', { count: summary.sessionCount }),
              minutes: summary.sessionDurationMinutes,
            })}
      </Text>
      <TrackTag track={summary.track} beside={nameOf(summary)} />
    </View>
  );
}
