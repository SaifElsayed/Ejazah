// 006:T030 of specs/006-programme (B-FA; SRS DEC-118; FR-755 to FR-757; the owner's Q-10 (a), Q-s8 and
// the screen addition of 2026-12-01): a programme's assessment on its session screen, the same for
// both roles (R-MOBILE-3), each role's wrapper placing it in the screen's slot. From `sessions.get`:
// - «تأجيل جلسة التقييم» while `assessmentPostponeOpen` is true: a confirmation that says what it does
//   and, in a small line, that it is allowed once per party, then the mandatory reason, whose send
//   confirms it (today's `PostponePanel` pattern); a refusal in its words, the sheet kept open;
// - «الجلسة لم تتم» on the assessment past its end: what it does, the reason, sent keyed; once sent,
//   until when the other party may answer; a refusal in its words;
// - to the student (`chatRoute` given), after the teacher's postponement with no new time booked,
//   «لا يوجد موعد مناسب؟ تواصل مع المعلم ليضيف موعدًا» and the chat.
// The hooks and the server decide; this draws. Nothing is drawn when nothing applies.
// 006:T030, run 2 (the owner's words of 2026-12-01; Q-p1 (a), Q-p2 (a)): the request is a small link
// «الجلسة لم تتم؟» (`TextLink`, muted), never a prominent button, and only while no request waits; its
// sender then reads «ينتظر طلبك ردّ الطرف الآخر حتى …»; the other party reads who sent it, why and
// until when, with «أوافق، الجلسة لم تتم» and «لا أوافق». The student's cancel for no suitable time
// (`noTimeCancel`, drawn by the student's wrapper) shows under the line from `noTimeCancelOpensAt` on.
// 006:T050's rest (the frames «تأجيل حلقة التقييم» and «حلقة التقييم لم تتم: طلب إعادتها»): the
// postponement's sheet opens with whose assessment it is and when (`ZoneLines`), and says who reads the
// reason; the other party's request says the assessment of which day was not held, the reason, what
// agreeing records and until when, then «موافق، تُعاد الحلقة» and «رفض، الحلقة تمّت». The other party is
// named by the viewer's own gender: «الشيخ» or «المعلمة», «الطالب» or «الطالبة».
import type { MeOutput, SessionsGetOutput } from '@ijazah/contracts';
import { router } from 'expo-router';
import { type ReactElement, useState } from 'react';

import { Banner, Button, Card, Sheet, Text, TextLink } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import type { ErrorMessage } from '../../../../lib/error-message';
import { useFormatters } from '../../../../lib/formatters';
import { usePartyName } from '../../../../lib/party';
import { postponementRefusal, usePostpone } from '../../postponement/postponement';
import { useSessionRead } from '../../room/api';
import { ZoneLines } from '../../room/components/ZoneLines';
import { ReasonForm } from '../../sessions/components/ReasonForm';
import {
  assessmentPostponeShown,
  noSuitableTimeShown,
  noTimeCancelShown,
  notHeldAnswerRefusal,
  notHeldClaimRefusal,
  notHeldClaimShown,
  useAnswerNotHeld,
  useClaimNotHeld,
  type WaitingClaim,
  waitingClaimOf,
} from '../assessment';

/** The viewer's own gender, by which the other party is named (003:T137 Q2 (أ)). */
type Gender = NonNullable<MeOutput['gender']>;
/** Whose screen it is. */
type Viewer = 'student' | 'teacher';

export function AssessmentPanel({
  sessionId,
  viewer,
  chatRoute,
  noTimeCancel,
}: {
  readonly sessionId: string;
  /** Whose screen it is: a waiting request is the viewer's own, or the other party's to answer. */
  readonly viewer: Viewer;
  /** The student's chat route, opened with the enrollment's id; the teacher passes none. */
  readonly chatRoute?: string;
  /** The student's cancel for no suitable time, drawn once the server admits it. */
  readonly noTimeCancel?: ReactElement;
}) {
  const read = useSessionRead(sessionId);
  const me = useMe().data;
  const viewerZone = me?.timezone;
  const gender = me?.gender ?? 'male';
  if (read.data === undefined || viewerZone === undefined) return null;
  const session = read.data;
  const postpone = assessmentPostponeShown(session);
  const now = new Date();
  const claim = notHeldClaimShown(session, now);
  const waiting = waitingClaimOf(session, viewer);
  const noTime = chatRoute !== undefined && noSuitableTimeShown(session);
  const cancel = noTime && noTimeCancel !== undefined && noTimeCancelShown(session, now);
  if (!postpone && !claim && waiting === undefined && !noTime) return null;
  return (
    <Card variant="surface">
      {noTime ? <NoSuitableTime session={session} chatRoute={chatRoute} gender={gender} /> : null}
      {cancel ? noTimeCancel : null}
      {postpone ? (
        <PostponeControl
          session={session}
          viewer={viewer}
          gender={gender}
          viewerZone={viewerZone}
        />
      ) : null}
      {waiting === undefined ? null : waiting.mine ? (
        <WaitingLine answerBy={waiting.claim.answerBy} viewerZone={viewerZone} />
      ) : (
        <IncomingClaim
          session={session}
          claim={waiting.claim}
          gender={gender}
          viewerZone={viewerZone}
        />
      )}
      {claim ? <ClaimControl session={session} viewerZone={viewerZone} /> : null}
    </Card>
  );
}

function NoSuitableTime({
  session,
  chatRoute,
  gender,
}: {
  readonly session: SessionsGetOutput;
  readonly chatRoute: string;
  readonly gender: Gender;
}) {
  const t = useT();
  return (
    <>
      <Text>{t('session.assessment.noTime.line', { gender })}</Text>
      <Button
        label={t('student.enrollmentDetail.chat')}
        variant="secondary"
        layout="block"
        icon={{ name: 'message-square' }}
        onPress={() => router.push({ pathname: chatRoute, params: { id: session.enrollmentId } })}
      />
    </>
  );
}

function PostponeControl({
  session,
  viewer,
  gender,
  viewerZone,
}: {
  readonly session: SessionsGetOutput;
  readonly viewer: Viewer;
  readonly gender: Gender;
  readonly viewerZone: string;
}) {
  const t = useT();
  const partyName = usePartyName();
  const postponing = usePostpone(session.enrollmentId);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | undefined>(undefined);
  const close = () => {
    setOpen(false);
    setFailure(undefined);
  };
  async function send(text: string): Promise<void> {
    setBusy(true);
    setFailure(undefined);
    try {
      if ((await postponing.postpone(text)) !== undefined) setOpen(false);
    } catch (caught: unknown) {
      setFailure(postponementRefusal(caught));
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        label={t('session.assessment.postpone.action')}
        variant="secondary"
        layout="block"
        onPress={() => setOpen(true)}
      />
      {open ? (
        <Sheet open onClose={close} title={t('session.assessment.postpone.action')}>
          <Text>
            {t('session.assessment.postpone.with', {
              name: partyName(
                {
                  displayNameOrNull: session.counterparty.displayName,
                  deleted: session.counterparty.deleted,
                },
                viewer === 'student' ? 'teacher' : 'student',
              ),
            })}
          </Text>
          <ZoneLines
            instant={session.startsAt}
            sessionZone={session.timezone}
            viewerZone={viewerZone}
          />
          <Text>{t('session.assessment.postpone.text', { viewer, gender })}</Text>
          <Text variant="caption" tone="muted">
            {t('session.assessment.postpone.once')}
          </Text>
          <ReasonForm
            words={{
              label: t('session.assessment.postpone.reason'),
              hint: t('session.assessment.postpone.hint', { viewer, gender }),
              send: t('session.assessment.postpone.send'),
              back: t('postponement.form.back'),
              tooLong: t('postponement.form.tooLong'),
            }}
            busy={busy}
            failure={failure === undefined ? undefined : t(failure.key, failure.values)}
            onSend={(text) => void send(text)}
            onBack={close}
          />
        </Sheet>
      ) : null}
    </>
  );
}

function ClaimControl({
  session,
  viewerZone,
}: {
  readonly session: SessionsGetOutput;
  readonly viewerZone: string;
}) {
  const t = useT();
  const claiming = useClaimNotHeld(session);
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | undefined>(undefined);
  const [answerBy, setAnswerBy] = useState<string | undefined>(undefined);
  const close = () => {
    setOpen(false);
    setFailure(undefined);
  };
  async function send(text: string): Promise<void> {
    setBusy(true);
    setFailure(undefined);
    try {
      const answer = await claiming.claim(text);
      if (answer !== undefined) {
        setAnswerBy(answer.answerBy);
        setOpen(false);
      }
    } catch (caught: unknown) {
      setFailure(notHeldClaimRefusal(caught));
    } finally {
      setBusy(false);
    }
  }
  if (answerBy !== undefined) return <WaitingLine answerBy={answerBy} viewerZone={viewerZone} />;
  return (
    <>
      <TextLink
        label={t('session.assessment.notHeld.link')}
        variant="muted"
        onPress={() => setOpen(true)}
      />
      {open ? (
        <Sheet open onClose={close} title={t('session.assessment.notHeld.action')}>
          <ReasonForm
            words={{
              label: t('session.assessment.notHeld.reason'),
              hint: t('session.assessment.notHeld.text'),
              send: t('common.action.send'),
              back: t('postponement.form.back'),
              tooLong: t('postponement.form.tooLong'),
            }}
            busy={busy}
            failure={failure === undefined ? undefined : t(failure.key, failure.values)}
            onSend={(text) => void send(text)}
            onBack={close}
          />
        </Sheet>
      ) : null}
    </>
  );
}

/** An instant as a date and a time in `zone` (`common.format.dateTime`). */
function useWhen(zone: string): (instant: string) => string {
  const t = useT();
  const format = useFormatters();
  return (instant) =>
    t('common.format.dateTime', {
      date: format.date(instant, zone),
      time: format.time(instant, zone),
    });
}

/** The sender's own request waiting: until when the other party may answer (the owner's string 14). */
function WaitingLine({
  answerBy,
  viewerZone,
}: {
  readonly answerBy: string;
  readonly viewerZone: string;
}) {
  const t = useT();
  const when = useWhen(viewerZone);
  return (
    <Text tone="muted">{t('session.assessment.notHeld.waiting', { when: when(answerBy) })}</Text>
  );
}

/** The other party's request: what it says, why, what agreeing does and until when; the answer, keyed. */
function IncomingClaim({
  session,
  claim,
  gender,
  viewerZone,
}: {
  readonly session: SessionsGetOutput;
  readonly claim: WaitingClaim;
  readonly gender: Gender;
  readonly viewerZone: string;
}) {
  const t = useT();
  const format = useFormatters();
  const when = useWhen(viewerZone);
  const answering = useAnswerNotHeld(session);
  const [busy, setBusy] = useState<'agreed' | 'refused' | null>(null);
  const [failure, setFailure] = useState<ErrorMessage | undefined>(undefined);
  async function send(answer: 'agreed' | 'refused'): Promise<void> {
    setBusy(answer);
    setFailure(undefined);
    try {
      await answering.answer(answer);
    } catch (caught: unknown) {
      setFailure(notHeldAnswerRefusal(caught));
    } finally {
      setBusy(null);
    }
  }
  return (
    <>
      <Text variant="headline">{t('session.assessment.notHeld.redo')}</Text>
      <Text>
        {t('session.assessment.notHeld.incoming', {
          by: claim.by,
          gender,
          date: format.date(session.startsAt, viewerZone),
        })}
      </Text>
      <Text tone="muted">
        {t('session.assessment.notHeld.incomingReason', { reason: claim.reason })}
      </Text>
      <Text variant="callout" tone="muted">
        {t('session.assessment.notHeld.ifAgreed', { when: when(claim.answerBy) })}
      </Text>
      <Button
        label={t('session.assessment.notHeld.agree')}
        layout="block"
        loading={busy === 'agreed'}
        disabled={busy !== null}
        onPress={() => void send('agreed')}
      />
      <Button
        label={t('session.assessment.notHeld.disagree')}
        variant="ghost"
        layout="block"
        loading={busy === 'refused'}
        disabled={busy !== null}
        onPress={() => void send('refused')}
      />
      {failure === undefined ? null : (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      )}
    </>
  );
}
