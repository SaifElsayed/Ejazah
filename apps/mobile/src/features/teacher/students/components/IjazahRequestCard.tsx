// 005:T019 (FR-603, FR-608; contracts/app-surface.md, «Enrollment reads gain»): the ijazah on an
// ijazah-track enrollment of the teacher's, as `teacher.students.get` answers its latest request. The
// request's status: waiting for the student's certificate name (its own words, the note under T019),
// pending, issued with its certificate (opened by its signed link; «being prepared» until signed off,
// FR-629), rejected with the reason, or revoked. T035 (SRS DEC-141; FR-603 as amended; frames «…جارٍ،
// بلا طلب إجازة», «…انتهى، طلب إجازة»): once the enrollment has ended (completed) and no request is
// open or issued (none, rejected, closed, or an issued one revoked), the row «طلب إجازة» opens the
// request's page (FR-603's `already_issued` is one ijazah until a revocation); a running enrollment
// with no request draws nothing here. The live channel's signal of the enrollment reads it again (`lib/live-channel.ts`), so the status
// follows each decision while the screen is open. 002:T240: the request is a page (`IjazahRequest`), and
// the status names the riwaya once the server says it.
import type { EnrollmentIjazahRequest, TeacherStudentsGetOutput } from '@ijazah/contracts';
import * as Linking from 'expo-linking';
import { useState } from 'react';
import { View } from 'react-native';

import {
  Banner,
  Button,
  Card,
  IconTile,
  List,
  ListRow,
  Section,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import type { ErrorMessage } from '../../../../lib/error-message';
import { openPage } from '../../../../lib/navigate';
import { usePartyName } from '../../../../lib/party';
import { certificateFailureOf, useIjazahRequestActions } from '../ijazah-request';

/** The status's words, or null for a request that is no longer one (closed). */
function statusWordOf(request: EnrollmentIjazahRequest): MessageKey | null {
  switch (request.status) {
    case 'awaiting_student_name':
      return 'teacher.enrollment.ijazahRequest.awaitingName';
    case 'pending':
      return 'status.ijazah.pending';
    case 'approved':
      return request.revoked === true ? 'status.ijazah.revoked' : 'status.ijazah.issued';
    case 'rejected':
      return 'status.ijazah.rejected';
    case 'closed':
      return null;
  }
}

/** Whether a new request may be asked: none open and none issued unrevoked. */
function mayRequest(request: EnrollmentIjazahRequest | null): boolean {
  if (request === null) return true;
  if (request.status === 'approved') return request.revoked === true;
  return request.status === 'rejected' || request.status === 'closed';
}

export function IjazahRequestCard({
  enrollment,
}: {
  readonly enrollment: TeacherStudentsGetOutput;
}) {
  const t = useT();
  const partyName = usePartyName();
  const actions = useIjazahRequestActions(enrollment.enrollmentId);
  const [opening, setOpening] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  // The student's gender is the teacher's own (ADR 0006).
  const gender = useMe().data?.gender ?? 'male';
  if (enrollment.summary.track !== 'ijazah_track') return null;
  const request = enrollment.ijazahRequest;
  const word = request === null ? null : statusWordOf(request);
  const student = partyName(enrollment.student, 'student');
  const ijazahId =
    request?.status === 'approved' && request.revoked !== true ? request.ijazahId : undefined;
  const askable = enrollment.status === 'completed' && mayRequest(request);

  async function openCertificate(id: string): Promise<void> {
    setFailure(null);
    setOpening(true);
    try {
      await Linking.openURL(await actions.certificateLink(id));
    } catch (caught: unknown) {
      setFailure(certificateFailureOf(caught));
    } finally {
      setOpening(false);
    }
  }

  return (
    <>
      {word === null ? null : (
        <Section title={t('teacher.enrollment.ijazah.title')}>
          <Card variant="accent">
            <Text weight="medium">
              {t('teacher.enrollment.ijazahRequest.status', { status: t(word) })}
            </Text>
            {request?.riwaya === undefined ? null : (
              <Text variant="callout">
                {t('common.format.ijazahIn', { riwaya: request.riwaya })}
              </Text>
            )}
            {request?.status === 'rejected' && request.reason !== undefined ? (
              <Text variant="callout" tone="muted">
                {t('teacher.enrollment.ijazahRequest.rejectedReason', { reason: request.reason })}
              </Text>
            ) : null}
            {ijazahId === undefined ? null : (
              <Button
                label={t('teacher.enrollment.ijazah.view')}
                variant="secondary"
                loading={opening}
                disabled={opening}
                onPress={() => void openCertificate(ijazahId)}
              />
            )}
            {failure === null ? null : (
              <Banner icon={{ name: 'info' }} tone="info">
                {t(failure.key, failure.values)}
              </Banner>
            )}
          </Card>
        </Section>
      )}
      {askable ? (
        <List>
          <ListRow
            leading={<IconTile icon={{ name: 'award', size: 'sm' }} tone="accent" size="sm" />}
            label={
              <View style={{ gap: tokens.space['1'] }}>
                <Text weight="medium">
                  {t('teacher.enrollment.ijazah.request', { name: student })}
                </Text>
                <Text variant="caption" tone="muted">
                  {t('teacher.enrollment.ijazahRequest.endedNote', { gender })}
                </Text>
              </View>
            }
            onPress={() =>
              openPage({
                pathname: '/(teacher)/students/[enrollmentId]/ijazah-request',
                params: { enrollmentId: enrollment.enrollmentId },
              })
            }
          />
        </List>
      ) : null}
    </>
  );
}
