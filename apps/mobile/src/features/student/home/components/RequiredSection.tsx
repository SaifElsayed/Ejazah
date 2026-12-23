// 003:T137 (FR-415; the notes items 15, 53, 54): «مطلوب منك», the rows the server answers in its
// order (a payment first, then the nearest deadline), each with its real deadline in the student's
// zone (a month's instalment, R3's Q-D1 (a), among the payments). The first `NEEDS_YOU_ROWS` here;
// hidden when none. A payment or a weekly-time
// change opens the enrollment, where it is paid or answered; a make-up to pick or a move to answer
// opens the session.
// R3 integration, the owner's six subject-name lines (a) (003:T135, FR-358 as amended): the package
// is named «إجازة برواية …» on the ijazah track when it names an ijazah of the list, else by its track.
// 004:T106 (decision 7; M7): the teacher's claim that the assessment did not happen
// (`assessmentClaimWaiting`, a field of its own) is a row first, opening the session's page.
// 005:T048 (decisions 11, 29; M11): the teacher's request waiting on the student's name
// (`certificateNameWanted`, 006:T047) is a row too, after the claim, opening the page that takes
// the name (002:T240). The teacher is named by the student's gender, as
// the first-time home names them: every pairing is of one gender (SRS §3.7).
// 002:T266 (PR #185 r1 M21; P66): the payments first, then the claim and the name, then the rest as
// served; «عرض الكل (n)» opens the page of them all (`RequiredAll`), in the same order.
// 002:T233 (T235's helper, in the home's own screens): each row's teacher titled «الشيخ» / «المعلمة».
import type {
  EnrollmentsHomeOutput,
  Gender,
  StudentHomeRow,
  StudentHomeRowKind,
} from '@ijazah/contracts';
import { router } from 'expo-router';
import { View } from 'react-native';

import { IconTile, List, ListRow, Section, Text } from '../../../../design/primitives';
import type { IconName } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useT } from '../../../../i18n';
import { NEEDS_YOU_ROWS } from '../../../../lib/display-counts';
import { useFormatters } from '../../../../lib/formatters';
import { useTeacherName } from '../../../../lib/party';
import { usePackageName } from '../../../shared/packages';
import { CERTIFICATE_NAME_ROUTE, ENROLLMENT_ROUTE } from '../../enrollments/api';
import { STUDENT_PRE_SESSION_ROUTE } from '../../sessions/api';

const KIND: Readonly<Record<StudentHomeRowKind, MessageKey>> = {
  // R3 integration (Q-D1 (a)): a month's instalment.
  pay_month: 'student.home.required.kind.pay_month',
  pay_offer: 'student.home.required.kind.pay_offer',
  pay_renewal: 'student.home.required.kind.pay_renewal',
  pick_makeup: 'student.home.required.kind.pick_makeup',
  answer_move: 'student.home.required.kind.answer_move',
  answer_time_change: 'student.home.required.kind.answer_time_change',
};

const DUE: Readonly<Record<StudentHomeRowKind, MessageKey>> = {
  pay_month: 'student.home.required.due.pay',
  pay_offer: 'student.home.required.due.pay',
  pay_renewal: 'student.home.required.due.pay',
  pick_makeup: 'student.home.required.due.pick',
  answer_move: 'student.home.required.due.answer',
  answer_time_change: 'student.home.required.due.answer',
};

const ICON: Readonly<Record<StudentHomeRowKind, IconName>> = {
  pay_month: 'credit-card',
  pay_offer: 'credit-card',
  pay_renewal: 'credit-card',
  pick_makeup: 'calendar',
  answer_move: 'calendar',
  answer_time_change: 'refresh-cw',
};

/** Where a row is done: the session for a make-up or a move, else the enrollment. */
function openRow(row: StudentHomeRow): void {
  if (row.session !== undefined) {
    router.push({ pathname: STUDENT_PRE_SESSION_ROUTE, params: { id: row.session.sessionId } });
    return;
  }
  router.push({ pathname: ENROLLMENT_ROUTE, params: { id: row.enrollmentId } });
}

/** 004:T106: the teacher's claim waiting on the student, as the home answers it. */
type ClaimWaiting = NonNullable<EnrollmentsHomeOutput['assessmentClaimWaiting']>;

/** 005:T048: the teacher's request waiting on the student's name for the certificate. */
type NameWanted = NonNullable<EnrollmentsHomeOutput['certificateNameWanted']>;

/**
 * A row of the list: one of the server's, the claim waiting on the student (004:T106), or the name
 * the certificate waits for (005:T048).
 */
export type RequiredItem =
  | { readonly row: StudentHomeRow }
  | { readonly claim: ClaimWaiting }
  | { readonly name: NameWanted };

/** 002:T266: the page of every row, `RequiredAll`. */
const REQUIRED_ROUTE = '/(student)/required';

const PAYMENTS: ReadonlySet<StudentHomeRowKind> = new Set([
  'pay_month',
  'pay_offer',
  'pay_renewal',
]);

/** P66: the payments, the claim, the name, then the rest, each part in the server's order. */
export function requiredItems({
  rows,
  claim,
  name,
}: {
  readonly rows: readonly StudentHomeRow[];
  readonly claim?: ClaimWaiting | undefined;
  readonly name?: NameWanted | undefined;
}): readonly RequiredItem[] {
  return [
    ...rows.filter(({ kind }) => PAYMENTS.has(kind)).map((row) => ({ row })),
    ...(claim === undefined ? [] : [{ claim }]),
    ...(name === undefined ? [] : [{ name }]),
    ...rows.filter(({ kind }) => !PAYMENTS.has(kind)).map((row) => ({ row })),
  ];
}

export function RequiredSection({
  rows: served,
  claim,
  name,
  gender,
  zone,
}: {
  readonly rows: readonly StudentHomeRow[];
  /** 004:T106: the teacher's claim waiting on the student's answer. */
  readonly claim?: ClaimWaiting | undefined;
  /** 005:T048: the teacher's request waiting on the student's name for the certificate. */
  readonly name?: NameWanted | undefined;
  /** The student's own gender, which their teachers share (005:T048). */
  readonly gender: Gender;
  /** The student's own zone. */
  readonly zone: string;
}) {
  const t = useT();
  const rows = requiredItems({ rows: served, claim, name });
  if (rows.length === 0) return null;
  const more = rows.length > NEEDS_YOU_ROWS;
  return (
    <Section
      title={t('student.home.required.title')}
      {...(more
        ? {
            action: {
              label: t('student.home.required.all', { count: rows.length }),
              onPress: () => router.push(REQUIRED_ROUTE),
            },
          }
        : {})}
    >
      <RequiredRows rows={rows.slice(0, NEEDS_YOU_ROWS)} gender={gender} zone={zone} />
    </Section>
  );
}

/** The list's rows, on the home and on their own page. */
export function RequiredRows({
  rows,
  gender,
  zone,
}: {
  readonly rows: readonly RequiredItem[];
  readonly gender: Gender;
  /** The student's own zone. */
  readonly zone: string;
}) {
  const t = useT();
  const format = useFormatters();
  const teacherName = useTeacherName();
  const packageName = usePackageName();
  const when = (instant: string) =>
    t('common.format.dateTime', {
      date: format.weekdayDate(instant, zone),
      time: format.time(instant, zone),
    });
  return (
    <List>
      {rows.map((item) => {
        if ('claim' in item) {
          const { claim } = item;
          return (
            <ListRow
              key={`answer_not_held:${claim.sessionId}`}
              leading={
                <IconTile icon={{ name: 'calendar', size: 'sm' }} size="sm" tone="warning" />
              }
              label={
                <View style={{ gap: tokens.space['1'], minWidth: 0 }}>
                  <Text weight="medium">{t('student.home.required.kind.answer_not_held')}</Text>
                  <Text variant="caption" tone="muted">
                    {t('student.home.required.session', {
                      date: format.weekdayDate(claim.startsAt, zone),
                      teacher: teacherName(claim.teacher),
                    })}
                  </Text>
                  <Text variant="caption" weight="medium" tone="warning">
                    {t('student.home.required.due.answer', { when: when(claim.answerBy) })}
                  </Text>
                </View>
              }
              onPress={() =>
                router.push({
                  pathname: STUDENT_PRE_SESSION_ROUTE,
                  params: { id: claim.sessionId },
                })
              }
            />
          );
        }
        if ('name' in item) {
          const { enrollmentId } = item.name;
          return (
            <ListRow
              key={`certificate_name:${enrollmentId}`}
              leading={<IconTile icon={{ name: 'award', size: 'sm' }} size="sm" tone="warning" />}
              label={
                <Text weight="medium">
                  {t('student.home.required.certificateName', { gender })}
                </Text>
              }
              onPress={() => router.push(CERTIFICATE_NAME_ROUTE)}
            />
          );
        }
        const { row } = item;
        const teacher = teacherName(row.teacher);
        const about =
          row.session === undefined
            ? t('student.home.required.package', {
                track: packageName(row.summary),
                teacher,
              })
            : t(
                row.kind === 'pick_makeup'
                  ? 'student.home.required.missed'
                  : 'student.home.required.session',
                { date: format.weekdayDate(row.session.startsAt, zone), teacher },
              );
        return (
          <ListRow
            key={`${row.kind}:${row.session?.sessionId ?? row.enrollmentId}`}
            leading={
              <IconTile icon={{ name: ICON[row.kind], size: 'sm' }} size="sm" tone="warning" />
            }
            label={
              <View style={{ gap: tokens.space['1'], minWidth: 0 }}>
                <Text weight="medium">{t(KIND[row.kind])}</Text>
                <Text variant="caption" tone="muted">
                  {about}
                </Text>
                <Text variant="caption" weight="medium" tone="warning">
                  {t(DUE[row.kind], { when: when(row.dueAt) })}
                </Text>
              </View>
            }
            onPress={() => openRow(row)}
          />
        );
      })}
    </List>
  );
}
