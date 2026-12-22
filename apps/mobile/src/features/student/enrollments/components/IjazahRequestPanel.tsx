// T020 of specs/005-certification (FR-602, FR-605, FR-607, FR-608; R-HONEST-6): the enrollment's
// ijazah request, as the student reads it. Awaiting the student's name: «بانتظار اسمك», what the
// teacher asked, and the name's page; pending: «قيد المراجعة»; issued: «صدرت» and the certificate's
// page, or «قيد الإعداد» until an administrator signs it off; revoked: «مسحوبة», never opened, with no
// reason; rejected: «لم تُعتمد», with no reason (FR-608; the reason is the teacher's). The
// certificates are read under a key holding the enrollment, so the request's live event reads them
// again with it.
//
// 002:T240 (diff B #70 to #73; frames st150 to st153): the section «الإجازة», its card naming the
// ijazah «برواية …» beside the state's badge, and one line for each state: under review it names the
// teacher who asked, issued it says the day, and not approved it says whom to ask for the reason (a
// deleted teacher is not one). «عرض الإجازة» opens «إجازتك» and «أدخل اسمك» the name's page.
import type { EnrollmentsGetOutput } from '@ijazah/contracts';
import { router } from 'expo-router';
import { View } from 'react-native';

import {
  Badge,
  type BadgeProps,
  Button,
  Card,
  IconTile,
  Section,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { useFormatters } from '../../../../lib/formatters';
import { useTeacherName } from '../../../../lib/party';
import {
  CERTIFICATE_ROUTE,
  certificatesOfEnrollmentQueryKey,
  useCertificates,
} from '../../certificates';
import { CERTIFICATE_NAME_ROUTE } from '../api';
import { type StudentRequestState, studentRequestStateOf } from '../ijazah-request';

type ShownState = Exclude<StudentRequestState, 'none'>;

const BADGE = {
  awaitingName: { label: 'student.ijazahRequest.awaitingName', tone: 'warning' },
  pending: { label: 'status.ijazah.pending', tone: 'warning' },
  rejected: { label: 'status.ijazah.rejected', tone: 'neutral' },
  preparing: { label: 'student.credentials.preparing', tone: 'neutral' },
  issued: { label: 'status.ijazah.issued', tone: 'success' },
  revoked: { label: 'status.ijazah.revoked', tone: 'danger' },
} as const satisfies Readonly<Record<ShownState, { label: MessageKey; tone: BadgeProps['tone'] }>>;

export function IjazahRequestPanel({
  enrollment,
  zone,
}: {
  readonly enrollment: EnrollmentsGetOutput;
  /** The student's own zone. */
  readonly zone: string;
}) {
  const t = useT();
  const format = useFormatters();
  // The teacher's gender is the student's own (every pairing is of one gender, SRS §3.7).
  const gender = useMe().data?.gender ?? 'male';
  const teacher = useTeacherName()(enrollment.teacher);
  const request = enrollment.ijazahRequest;
  const approved = request?.status === 'approved' && request.revoked !== true;
  const certificates = useCertificates(
    certificatesOfEnrollmentQueryKey(enrollment.enrollmentId),
    approved,
  );
  const state = studentRequestStateOf(request, certificates.data?.items);
  if (state === 'none' || request === null) return null;
  const { ijazahId } = request;
  const issued = certificates.data?.items.find((item) => item.ijazahId === ijazahId);
  const line: Readonly<Record<ShownState, () => string>> = {
    awaitingName: () => t('student.ijazahRequest.awaitingNameText'),
    pending: () => t('student.ijazahRequest.pending', { gender, teacher }),
    preparing: () => t('student.ijazahRequest.preparing'),
    issued: () =>
      issued === undefined
        ? ''
        : t('student.ijazahRequest.issued', { date: format.date(issued.issuedAt, zone) }),
    rejected: () =>
      enrollment.teacher.deleted
        ? t('student.ijazahRequest.rejectedAlone')
        : t('student.ijazahRequest.rejected', { teacher }),
    revoked: () => t('student.certificate.revoked.title'),
  };
  const badge = BADGE[state];
  return (
    <Section title={t('student.certificate.title')}>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.space['2'] }}>
          <IconTile icon={{ name: 'award', size: 'sm' }} size="sm" tone="accent" />
          <View style={{ flex: 1, minWidth: 0 }}>
            {request.riwaya === undefined ? null : (
              <Text variant="headline">
                {t('student.ijazahRequest.riwaya', { riwaya: request.riwaya })}
              </Text>
            )}
          </View>
          <Badge label={t(badge.label)} tone={badge.tone} />
        </View>
        <Text variant="callout" tone="muted">
          {line[state]()}
        </Text>
        {state === 'awaitingName' ? (
          <Button
            label={t('student.ijazahRequest.enterName')}
            layout="block"
            onPress={() => router.push(CERTIFICATE_NAME_ROUTE)}
          />
        ) : null}
        {state === 'issued' && ijazahId !== undefined ? (
          <Button
            label={t('student.credentials.view')}
            variant="secondary"
            layout="block"
            onPress={() => router.push({ pathname: CERTIFICATE_ROUTE, params: { ijazahId } })}
          />
        ) : null}
      </Card>
    </Section>
  );
}
