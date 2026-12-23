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
// Batch DC-B (st63; `asredo`): the request «الحلقة لم تتم» asks for the new time with the same field;
// with none to pick, one line says it is chosen after the agreement and the request goes without one.
// The other party's card names the time asked for, in the frame's row; an agreement whose time was no
// longer free says so once, in the panel's own card, the request being gone by then.
import type { AssessmentPostponeTime, MeOutput, SessionsGetOutput } from '@ijazah/contracts';
import { type ReactElement, useState } from 'react';
import { View } from 'react-native';

import {
  Banner,
  Button,
  Card,
  Choice,
  Field,
  Input,
  List,
  ListRow,
  Note,
  Sheet,
  Text,
  TextLink,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import type { ErrorMessage } from '../../../../lib/error-message';
import { useFormatters } from '../../../../lib/formatters';
import { openPage } from '../../../../lib/navigate';
import { usePartyName, useTeacherName } from '../../../../lib/party';
import { useSessionRead } from '../../room/api';
import { ZoneLines } from '../../room/components/ZoneLines';
import { participantReasonOf, reasonTooLong } from '../../sessions/reason';
import { NotLoaded } from '../../states';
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
  useNotHeldOptions,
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
  const t = useT();
  /** 002:T247: this party agreed, and the new time asked for was no longer free. */
  const [timeUnavailable, setTimeUnavailable] = useState(false);
  if (read.data === undefined || viewerZone === undefined) return null;
  const session = read.data;
  const postpone = assessmentPostponeShown(session);
  const now = new Date();
  const claim = notHeldClaimShown(session, now);
  const waiting = waitingClaimOf(session, viewer);
  const noTime = chatRoute !== undefined && noSuitableTimeShown(session);
  const cancel = noTime && noTimeCancel !== undefined && noTimeCancelShown(session, now);
  if (!postpone && !claim && waiting === undefined && !noTime && !timeUnavailable) return null;
  return (
    <Card variant="surface">
      {timeUnavailable ? <Text>{t('session.assessment.notHeld.timeUnavailable')}</Text> : null}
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
          onTimeUnavailable={() => setTimeUnavailable(true)}
        />
      )}
      {claim ? (
        <ClaimControl session={session} viewer={viewer} gender={gender} viewerZone={viewerZone} />
      ) : null}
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
        onPress={() => openPage({ pathname: chatRoute, params: { id: session.enrollmentId } })}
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

/** 002:T247: «موعدها الجديد», every served make-up time as served, one picked. */
function NewTimeField({
  times,
  hint,
  viewerZone,
  picked,
  onPick,
  noTime,
}: {
  readonly times: readonly AssessmentPostponeTime[];
  /** Whose times they are, and the window they are in. */
  readonly hint: string;
  readonly viewerZone: string;
  readonly picked: AssessmentPostponeTime | undefined;
  readonly onPick: (time: AssessmentPostponeTime) => void;
  /** What is said when none is free. */
  readonly noTime: string;
}) {
  const t = useT();
  const when = useWeekdayWhen(viewerZone);
  const idOf = (time: AssessmentPostponeTime) => `${time.makeupTimeId}|${time.localDate}`;
  return (
    <Field label={t('session.assessment.postpone.newTime')} hint={hint}>
      {times.length === 0 ? (
        <Text tone="muted">{noTime}</Text>
      ) : (
        <List>
          {times.map((time) => (
            <Choice
              key={idOf(time)}
              label={when(time.startsAt)}
              selected={picked !== undefined && idOf(picked) === idOf(time)}
              onPress={() => onPick(time)}
            />
          ))}
        </List>
      )}
    </Field>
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
  const partyName = usePartyName();
  const teacherName = useTeacherName();
  const party = {
    displayNameOrNull: session.counterparty.displayName,
    deleted: session.counterparty.deleted,
  };
  const options = useAssessmentPostponeOptions(session.enrollmentId);
  const postponing = useAssessmentPostpone(session.enrollmentId);
  const [picked, setPicked] = useState<AssessmentPostponeTime | undefined>(undefined);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | undefined>(undefined);
  // 002:T247 (the owner's «no cap»): every served time is listed, as served.
  const times = options.data?.times;
  const days = options.data?.windowDays;
  const ready = picked !== undefined && participantReasonOf(text) !== undefined;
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
              name: viewer === 'student' ? teacherName(party) : partyName(party, 'student'),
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
        {times === undefined || days === undefined ? (
          <NotLoaded
            failed={options.isError}
            error={options.error}
            onRetry={() => void options.refetch()}
          />
        ) : (
          <NewTimeField
            times={times}
            // Review 3, L2-2: only times after the booked one, the window's days counted from it.
            hint={t('session.assessment.postpone.fromMakeupAfter', { viewer, gender, days })}
            viewerZone={viewerZone}
            picked={picked}
            onPick={(time) => {
              setFailure(undefined);
              setPicked(time);
            }}
            noTime={t('session.assessment.postpone.noTime', { viewer, gender, days })}
          />
        )}
        <Field
          label={t('session.assessment.postpone.reason')}
          hint={t('session.assessment.postpone.hint', { viewer, gender })}
          {...(reasonTooLong(text) ? { error: t('postponement.form.tooLong') } : {})}
        >
          <Input value={text} onChangeText={setText} multiline />
        </Field>
        {failure === undefined ? null : <Text tone="danger">{t(failure.key, failure.values)}</Text>}
        {ready || times === undefined || times.length === 0 ? null : (
          <Note>{t('session.assessment.postpone.needs')}</Note>
        )}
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
  const [answerBy, setAnswerBy] = useState<string | undefined>(undefined);
  if (answerBy !== undefined) return <WaitingLine answerBy={answerBy} viewerZone={viewerZone} />;
  return (
    <>
      <TextLink
        label={t('session.assessment.notHeld.link')}
        variant="muted"
        onPress={() => setOpen(true)}
      />
      {open ? (
        <ClaimSheet
          session={session}
          viewer={viewer}
          gender={gender}
          viewerZone={viewerZone}
          onClose={() => setOpen(false)}
          onSent={setAnswerBy}
        />
      ) : null}
    </>
  );
}

/** 002:T247: the request with its new time, as the postponement's sheet asks for one. */
function ClaimSheet({
  session,
  viewer,
  gender,
  viewerZone,
  onClose,
  onSent,
}: {
  readonly session: SessionsGetOutput;
  readonly viewer: Viewer;
  readonly gender: Gender;
  readonly viewerZone: string;
  readonly onClose: () => void;
  /** Sent: until when the other party may answer. */
  readonly onSent: (answerBy: string) => void;
}) {
  const t = useT();
  const options = useNotHeldOptions(session.sessionId);
  const claiming = useClaimNotHeld(session);
  const [picked, setPicked] = useState<AssessmentPostponeTime | undefined>(undefined);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | undefined>(undefined);
  const timeLater = t('session.assessment.notHeld.timeLater');
  // None to pick, or the times could not be read: the request goes without one, never blocked by it.
  const withoutTime =
    options.data === undefined ? options.isError : options.data.times.length === 0;
  const ready = (picked !== undefined || withoutTime) && participantReasonOf(text) !== undefined;
  async function send(): Promise<void> {
    if (!ready) return;
    setBusy(true);
    setFailure(undefined);
    try {
      const answer = await claiming.claim(text, picked);
      if (answer !== undefined) {
        onSent(answer.answerBy);
        onClose();
      }
    } catch (caught: unknown) {
      setFailure(notHeldClaimRefusal(caught));
      // The times are read again with the session's screens (`useClaimNotHeld`).
      if (postponeTimeGone(caught)) setPicked(undefined);
    } finally {
      setBusy(false);
    }
  }
  return (
    <Sheet open onClose={onClose} title={t('session.assessment.notHeld.action')}>
      <View style={{ gap: tokens.space['4'] }}>
        {options.data !== undefined ? (
          <NewTimeField
            times={options.data.times}
            hint={t('session.assessment.postpone.fromMakeup', {
              viewer,
              gender,
              days: options.data.windowDays,
            })}
            viewerZone={viewerZone}
            picked={picked}
            onPick={(time) => {
              setFailure(undefined);
              setPicked(time);
            }}
            noTime={timeLater}
          />
        ) : options.isError ? (
          <Text tone="muted">{timeLater}</Text>
        ) : null}
        <Field
          label={t('session.assessment.notHeld.reason')}
          hint={t('session.assessment.notHeld.text')}
          {...(reasonTooLong(text) ? { error: t('postponement.form.tooLong') } : {})}
        >
          <Input value={text} onChangeText={setText} multiline />
        </Field>
        {failure === undefined ? null : <Text tone="danger">{t(failure.key, failure.values)}</Text>}
        <Button
          label={t('common.action.send')}
          layout="block"
          loading={busy}
          disabled={!ready}
          onPress={() => void send()}
        />
      </View>
    </Sheet>
  );
}

/** An instant as its weekday, date and time in `zone`, as a new time is named. */
function useWeekdayWhen(zone: string): (instant: string) => string {
  const t = useT();
  const format = useFormatters();
  return (instant) =>
    t('common.format.dateTime', {
      date: format.weekdayDate(instant, zone),
      time: format.time(instant, zone),
    });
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
  onTimeUnavailable,
}: {
  readonly session: SessionsGetOutput;
  readonly claim: WaitingClaim;
  readonly gender: Gender;
  readonly viewerZone: string;
  /** 002:T247: agreed, and the new time was no longer free. */
  readonly onTimeUnavailable: () => void;
}) {
  const t = useT();
  const format = useFormatters();
  const when = useWhen(viewerZone);
  const weekdayWhen = useWeekdayWhen(viewerZone);
  const answering = useAnswerNotHeld(session);
  const [busy, setBusy] = useState<'agreed' | 'refused' | null>(null);
  const [failure, setFailure] = useState<ErrorMessage | undefined>(undefined);
  async function send(answer: 'agreed' | 'refused'): Promise<void> {
    setBusy(answer);
    setFailure(undefined);
    try {
      const answered = await answering.answer(answer);
      if (answered.timeUnavailable === true) onTimeUnavailable();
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
      {claim.requested === undefined ? null : (
        <List>
          <ListRow
            label={t('session.assessment.postpone.newTime')}
            value={weekdayWhen(claim.requested.startsAt)}
          />
        </List>
      )}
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
