// T042 of specs/004-sessions (FR-452, FR-495; SRS FR-NOSHOW-4; T060): the student's complaint of the
// teacher's absence on the enrollment's screen. On a `confirmed` enrollment, a button taking a
// mandatory free-text reason (`ReasonForm`, the notes under T042, Q4), then, while `enrollments.get`'s
// `complaintOpen` is true, the button reads «شكوتك قيد المراجعة» and does nothing. Refusals in the
// complaint's own words (`complaintRefusal`). The hook and the server decide; this draws.
//
// R3 004:T095 (SRS DEC-146; FR-453 as amended; the owner's decision of 2026-12-11): the enrollment's
// latest decided complaint (`sessions.complaint.decision`), above the button: «أغلقت الإدارة شكواك،
// ويستمر الاشتراك» or the enrollment ended after it, with «ملاحظة الإدارة: …»; shown on an enrollment
// that ended too. Q2 (أ): the button names the teacher by the student's own gender.
//
// 002:T239 (diff B #52, #53; `cmp`, app.js:339; `zRs`): a row at the page's end opening the reason in its own
// sheet, then the same row «قيد المراجعة»; the enrollment it ended says so in a banner under its card
// (`ComplaintEnded`), what is due being the administration's to consider.
import type { EnrollmentsGetOutput, SessionsComplaintDecisionOutput } from '@ijazah/contracts';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';

import { Badge, Banner, Card, Icon, List, ListRow, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { useApi } from '../../../../lib/api';
import type { ErrorMessage } from '../../../../lib/error-message';
import { ReasonSheet } from '../../../shared/sessions';
import { complaintRefusal, complaintStateOf, useRaiseComplaint } from '../complaint';

/** R3 T095: the enrollment's latest decided complaint, read by either party. */
export function useComplaintDecision(enrollmentId: string) {
  const { client } = useApi();
  return useQuery<SessionsComplaintDecisionOutput>({
    queryKey: ['sessions', 'complaint', 'decision', enrollmentId] as const,
    queryFn: () => client.api.sessions.complaint.decision.query({ enrollmentId }),
  });
}

/** 002:T239 (st135): the enrollment ended after the complaint, with the administration's note. */
export function ComplaintEnded({ note }: { readonly note: string }) {
  const t = useT();
  return (
    <View style={{ gap: tokens.space['2'] }}>
      <Banner icon={{ name: 'info' }} tone="info">
        {t('student.complaint.ended')}
      </Banner>
      <Text variant="caption" tone="muted">
        {t('student.complaint.decided.note', { note })}
      </Text>
    </View>
  );
}

/** R3 T095: a closed complaint with the enrollment going on, and the administration's note. */
function DecisionCard({
  decision,
}: {
  readonly decision: NonNullable<SessionsComplaintDecisionOutput['decision']>;
}) {
  const t = useT();
  return (
    <Card variant="surface">
      <Text weight="medium">{t('student.complaint.decided.continued')}</Text>
      <Text tone="muted">{t('student.complaint.decided.note', { note: decision.note })}</Text>
    </Card>
  );
}

export function ComplaintPanel({ enrollment }: { readonly enrollment: EnrollmentsGetOutput }) {
  const decision = useComplaintDecision(enrollment.enrollmentId).data?.decision;
  const action = <ComplaintAction enrollment={enrollment} />;
  if (decision?.outcome !== 'continued') return action;
  return (
    <View style={{ gap: tokens.space['3'] }}>
      <DecisionCard decision={decision} />
      {action}
    </View>
  );
}

function ComplaintAction({ enrollment }: { readonly enrollment: EnrollmentsGetOutput }) {
  const t = useT();
  // Q2 (أ): «الشيخ» or «المعلمة» by the student's own gender; the server's record.
  const gender = useMe().data?.gender ?? 'male';
  const complaints = useRaiseComplaint(enrollment.enrollmentId);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | undefined>(undefined);
  const state = complaintStateOf(enrollment);
  if (state === 'none') return null;
  const label = t('student.complaint.raise', { gender });
  const icon = <Icon name="flag" tone="muted" />;
  if (state === 'open') {
    // A `COMPLAINT_OPEN` refusal reads the enrollment again, which turns the form into this.
    return (
      <View style={{ gap: tokens.space['2'] }}>
        {failure === undefined ? null : <Text tone="danger">{t(failure.key, failure.values)}</Text>}
        <List>
          <ListRow
            label={label}
            leading={icon}
            trailing={<Badge label={t('student.complaint.open')} tone="warning" />}
          />
        </List>
      </View>
    );
  }
  async function send(text: string): Promise<void> {
    setBusy(true);
    setFailure(undefined);
    try {
      if ((await complaints.raise(text)) !== undefined) setOpen(false);
    } catch (caught: unknown) {
      setFailure(complaintRefusal(caught));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <List>
        <ListRow label={label} leading={icon} onPress={() => setOpen(true)} />
      </List>
      {open ? (
        <ReasonSheet
          title={label}
          words={{
            label: t('student.complaint.form.reason'),
            hint: t('student.complaint.form.hint'),
            placeholder: t('student.complaint.form.placeholder'),
            send: t('student.complaint.form.send'),
            back: t('student.complaint.form.back'),
            tooLong: t('student.complaint.form.tooLong'),
          }}
          busy={busy}
          failure={failure === undefined ? undefined : t(failure.key, failure.values)}
          onSend={(text) => void send(text)}
          onBack={() => {
            setOpen(false);
            setFailure(undefined);
          }}
        />
      ) : null}
    </>
  );
}
