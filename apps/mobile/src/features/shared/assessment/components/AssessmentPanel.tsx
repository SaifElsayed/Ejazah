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
// 002:T247's screens (frames st62, te28; `aspost`, app.js:333): the postponement is one step. The sheet
// says whose assessment and when, that each party may postpone it once at least the served notice
// hours before; «موعدها الجديد» lists the teacher's free make-up times inside the window as the server
// serves them (`sessions.assessmentPostponeOptions`); none, it says so. «تأجيل الحلقة» is enabled only
// once a time is picked and a reason written; the time goes with the reason in one request.
import type { AssessmentPostponeTime, MeOutput, SessionsGetOutput } from '@ijazah/contracts';
import { router } from 'expo-router';
import { type ReactElement, useState } from 'react';
import { View } from 'react-native';

import {
  Banner,
  Button,
  Card,
  Choice,
  Field,
  Input,
  Sheet,
  Text,
  TextLink,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import type { ErrorMessage } from '../../../../lib/error-message';
import { useFormatters } from '../../../../lib/formatters';
import { usePartyName } from '../../../../lib/party';
import { useSessionRead } from '../../room/api';
import { ZoneLines } from '../../room/components/ZoneLines';
import { ReasonForm } from '../../sessions/components/ReasonForm';
import { participantReasonOf, reasonTooLong } from '../../sessions/reason';
import {
  assessmentPostponeRefusal,
  assessmentPostponeShown,
  noSuitableTimeShown,
  noTimeCancelShown,
  notHeldAnswerRefusal,
  notHeldClaimRefusal,
  notHeldClaimShown,
  postponeTimeGone,
  useAnswerNotHeld,
  useAssessmentPostpone,
  useAssessmentPostponeOptions,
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

/**
 * 002:T247: how many of the served times the sheet lists; undefined lists them all, as served. The
 * frame draws two: set it to 2 to cap the list.
 */
const SHOWN_TIMES: number | undefined = undefined;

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
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        label={t('session.assessment.postpone.action')}
        variant="secondary"
        layout="block"
        onPress={() => setOpen(true)}
      />
      {open ? (
        <PostponeSheet
          session={session}
          viewer={viewer}
          gender={gender}
          viewerZone={viewerZone}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </>
  );
}

function PostponeSheet({
  session,
  viewer,
  gender,
  viewerZone,
  onClose,
}: {
  readonly session: SessionsGetOutput;
  readonly viewer: Viewer;
  readonly gender: Gender;
  readonly viewerZone: string;
  readonly onClose: () => void;
}) {
  const t = useT();
  const format = useFormatters();
  const partyName = usePartyName();
  const options = useAssessmentPostponeOptions(session.enrollmentId);
  const postponing = useAssessmentPostpone(session.enrollmentId);
  const [picked, setPicked] = useState<AssessmentPostponeTime | undefined>(undefined);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | undefined>(undefined);
  const served = options.data?.times;
  const times =
    served === undefined || SHOWN_TIMES === undefined ? served : served.slice(0, SHOWN_TIMES);
  const days = options.data?.windowDays;
  const ready = picked !== undefined && participantReasonOf(text) !== undefined;
  const idOf = (time: AssessmentPostponeTime) => `${time.makeupTimeId}|${time.localDate}`;
  async function send(): Promise<void> {
    if (picked === undefined) return;
    setBusy(true);
    setFailure(undefined);
    try {
      if ((await postponing.postpone(text, picked)) !== undefined) onClose();
    } catch (caught: unknown) {
      setFailure(assessmentPostponeRefusal(caught));
      if (postponeTimeGone(caught)) {
        setPicked(undefined);
        void options.refetch();
      }
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet open onClose={onClose} title={t('session.assessment.postpone.action')}>
      <View style={{ gap: tokens.space['4'] }}>
        <View style={{ gap: tokens.space['1'] }}>
          <Text variant="callout" tone="muted">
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
          {options.data === undefined ? null : (
            <Text variant="callout" tone="muted">
              {t('session.assessment.postpone.rule', { hours: options.data.noticeHours })}
            </Text>
          )}
        </View>
        {times === undefined || days === undefined ? null : (
          <Field
            label={t('session.assessment.postpone.newTime')}
            hint={t('session.assessment.postpone.fromMakeup', { viewer, gender, days })}
          >
            {times.length === 0 ? (
              <Text tone="muted">
                {t('session.assessment.postpone.noTime', { viewer, gender, days })}
              </Text>
            ) : (
              <View style={{ gap: tokens.space['2'] }}>
                {times.map((time) => (
                  <Choice
                    key={idOf(time)}
                    label={t('common.format.dateTime', {
                      date: format.weekdayDate(time.startsAt, viewerZone),
                      time: format.time(time.startsAt, viewerZone),
                    })}
                    selected={picked !== undefined && idOf(picked) === idOf(time)}
                    onPress={() => {
                      setFailure(undefined);
                      setPicked(time);
                    }}
                  />
                ))}
              </View>
            )}
          </Field>
        )}
        <Field
          label={t('session.assessment.postpone.reason')}
          hint={t('session.assessment.postpone.hint', { viewer, gender })}
          {...(reasonTooLong(text) ? { error: t('postponement.form.tooLong') } : {})}
        >
          <Input value={text} onChangeText={setText} multiline />
        </Field>
        {failure === undefined ? null : <Text tone="danger">{t(failure.key, failure.values)}</Text>}
        <Button
          label={t('session.assessment.postpone.send')}
          layout="block"
          loading={busy}
          disabled={!ready}
          onPress={() => void send()}
        />
      </View>
    </Sheet>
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
