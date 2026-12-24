// T042 of specs/004-sessions (FR-473, FR-474, FR-494, FR-495; SRS FR-DISPUTE-1): a session's dispute
// on its screen, the same for both roles (R-MOBILE-3; the note under T042, Q1 (a)): each role's
// session wrapper places it in the session screen's slot. From `sessions.get`: the latest dispute's
// state (`dispute`: open, by the viewer or the other party, resolved or dismissed); while
// `canRaiseDispute`, the control with the window's close (`disputeClosesAt`) in the session's zone
// and the viewer's (`ZoneLines`) and a free-text reason (Q4). Refusals in the screen's words or
// through `genericErrorKey` (`disputeRefusal`). The hooks and the server decide; this draws.
// R3 004:T095 (SRS DEC-146; FR-476, FR-495 as amended; the owner's Q-E2 (a)): once closed, the raiser
// reads «قُبل اعتراضك» or «لم يُقبل اعتراضك» by the served `outcome`, and both parties read the
// administrator's note as «ملاحظة الإدارة: …»; the server serves neither while the dispute is open.
// 002:T239 (diff B #57, #61, #62; `dsp`, `zRs`, app.js:340, 156): plain ledes, no card; the raiser of an
// accepted or refused one reads what it means for the session; the note is a section of its own; a
// refused one ends with the support's row. The control is a section, «هل النتيجة غير صحيحة؟», with the
// last day to object in the viewer's zone (both zones when they differ, FR-494), and the reason opens
// in its own sheet (`DisputeSheet`).
import type { SessionsGetOutput } from '@ijazah/contracts';
import { useState } from 'react';
import { View } from 'react-native';

import { Button, Card, Icon, List, ListRow, Section, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import type { ErrorMessage } from '../../../../lib/error-message';
import { useFormatters } from '../../../../lib/formatters';
import { useWriteToSupport } from '../../account/support';
import { useSessionRead } from '../../room/api';
import { ZoneLines, zonesShown } from '../../room/components/ZoneLines';
import { disputeRaiseShown, disputeRefusal, useRaiseDispute } from '../dispute';
import { ReasonSheet } from './ReasonForm';

type DisputeView = NonNullable<SessionsGetOutput['dispute']>;
type Viewer = 'student' | 'teacher';

/** The session's dispute panel, from `sessions.get` for `sessionId`; nothing until it is read. */
export function DisputePanel({
  sessionId,
  viewer,
}: {
  readonly sessionId: string;
  readonly viewer: Viewer;
}) {
  const t = useT();
  const read = useSessionRead(sessionId);
  const me = useMe().data;
  if (read.data === undefined || me?.timezone === undefined) return null;
  const session = read.data;
  const { dispute } = session;
  const raiseShown = disputeRaiseShown(session);
  if (dispute === undefined && !raiseShown) return null;
  return (
    <View style={{ gap: tokens.space['4'] }}>
      {dispute === undefined ? null : (
        <Text variant="callout">
          {t(rulingOf(dispute, session, viewer), { viewer, gender: me.gender ?? 'male' })}
        </Text>
      )}
      {dispute?.note === undefined ? null : (
        <Section title={t('session.dispute.noteTitle')}>
          <Card variant="surface">
            <Text variant="callout">{dispute.note}</Text>
          </Card>
        </Section>
      )}
      {dispute?.raisedByMe === true && dispute.outcome === 'not_accepted' ? <SupportRow /> : null}
      {raiseShown ? <RaiseControl session={session} viewerZone={me.timezone} /> : null}
    </View>
  );
}

/** A remedy the student still waits for or chooses. */
const AHEAD: ReadonlySet<string> = new Set([
  'awaiting_choice',
  'proposed',
  'counter_proposed',
  'frozen',
  'held',
]);

/** The latest dispute's state as the parties read it; never the outcome frozen beside it (R-308). */
function rulingOf(dispute: DisputeView, session: SessionsGetOutput, viewer: Viewer): MessageKey {
  // R3 T095: the raiser reads the ruling as their own dispute accepted or not.
  if (dispute.raisedByMe && dispute.outcome === 'accepted') {
    return viewer === 'student' && session.remedy !== undefined && AHEAD.has(session.remedy.status)
      ? 'session.dispute.ruled.acceptedMakeup'
      : 'session.dispute.ruled.accepted';
  }
  if (dispute.raisedByMe && dispute.outcome === 'not_accepted') {
    return viewer === 'student' && session.status === 'student_no_show'
      ? 'session.dispute.ruled.notAcceptedAbsent'
      : 'session.dispute.ruled.notAccepted';
  }
  if (dispute.status === 'resolved') return 'session.dispute.state.resolved';
  if (dispute.status === 'dismissed') return 'session.dispute.state.dismissed';
  return dispute.raisedByMe ? 'session.dispute.state.openMine' : 'session.dispute.state.openTheirs';
}

/** st142: «للاستفسار تواصل مع الدعم», writing to the support's address. */
export function SupportRow() {
  const t = useT();
  const support = useWriteToSupport();
  return (
    <View style={{ gap: tokens.space['2'] }}>
      <List>
        <ListRow
          label={t('session.dispute.support')}
          leading={<Icon name="mail" />}
          onPress={support.write}
        />
      </List>
      {support.failure === null ? null : (
        <Text tone="danger">{t(support.failure.key, support.failure.values)}</Text>
      )}
    </View>
  );
}

function RaiseControl({
  session,
  viewerZone,
}: {
  readonly session: SessionsGetOutput;
  readonly viewerZone: string;
}) {
  const t = useT();
  const format = useFormatters();
  const [open, setOpen] = useState(false);
  const closes = session.disputeClosesAt;
  return (
    <Section title={t('session.dispute.wrongResult')}>
      <View style={{ gap: tokens.space['3'] }}>
        {closes === undefined ? null : (
          <View style={{ gap: tokens.space['1'] }}>
            <Text variant="callout" tone="muted">
              {t('session.dispute.until', {
                date: t('common.format.dateTime', {
                  date: format.weekdayDate(closes, viewerZone),
                  time: format.time(closes, viewerZone),
                }),
              })}
            </Text>
            {zonesShown(closes, session.timezone, viewerZone).length > 1 ? (
              <ZoneLines instant={closes} sessionZone={session.timezone} viewerZone={viewerZone} />
            ) : null}
          </View>
        )}
        <Button
          label={t('session.dispute.raise')}
          variant="secondary"
          layout="block"
          onPress={() => setOpen(true)}
        />
      </View>
      {open ? <DisputeSheet session={session} onClose={() => setOpen(false)} /> : null}
    </Section>
  );
}

/** 002:T239 (st139, te77): «اعتراض على نتيجة الحلقة», closed once the dispute is sent. */
export function DisputeSheet({
  session,
  onClose,
}: {
  readonly session: Pick<SessionsGetOutput, 'sessionId' | 'enrollmentId'>;
  readonly onClose: () => void;
}) {
  const t = useT();
  const disputes = useRaiseDispute(session);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | undefined>(undefined);
  async function send(text: string): Promise<void> {
    setBusy(true);
    setFailure(undefined);
    try {
      if ((await disputes.raise(text)) !== undefined) onClose();
    } catch (caught: unknown) {
      setFailure(disputeRefusal(caught));
    } finally {
      setBusy(false);
    }
  }
  return (
    <ReasonSheet
      title={t('session.dispute.form.title')}
      words={{
        label: t('session.dispute.form.reason'),
        hint: t('session.dispute.form.hint'),
        placeholder: t('session.dispute.form.placeholder'),
        send: t('session.dispute.form.send'),
        back: t('session.dispute.form.back'),
        tooLong: t('session.dispute.form.tooLong'),
      }}
      busy={busy}
      failure={failure === undefined ? undefined : t(failure.key, failure.values)}
      onSend={(text) => void send(text)}
      onBack={onClose}
    />
  );
}
