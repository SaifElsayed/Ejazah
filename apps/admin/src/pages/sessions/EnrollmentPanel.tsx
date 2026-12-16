// B42, T047 (FR-479, FR-460, FR-454, FR-439, FR-493, FR-451, FR-426; R-MONEY-6; R-323 GAP-1, GAP-2,
// GAP-4): one enrollment beside the monitor's list, as `sessions.monitor.get` answers it.
// - The header names its parties (a deleted one's stand-in, `PartyName`/`partyLabel`), its status
//   and its Teacher-No-Show count and mark (`NoShowMark`), the server's figures.
// - Its sessions by number, each in its own zone with its city and in the panel's, its status (the
//   outcome a dispute holds), the session it makes up for, and its remedy: the state, the offer and
//   the choice's deadline, the proposal, a pending counter-proposal with the teacher's answer
//   deadline, the decision, «booking refused, retried until …», and its case's link.
// - Its compensation cases, each linking to `/cases?case=`, and its timeline, newest first as the
//   server answered it.
// - Each session no longer scheduled links to its telemetry, `/review?session=` (GAP-2).
// - The actions, each shown only while the server's field allows it and each a dialog with its
//   reason: the cancellation (`cancellable`), the correction (`correctable`, lane S's dialog), the
//   restore (`restorableUntil`, saying until when), and the manual case (lane S's dialog) on the
//   enrollment and beside each open remedy with its `remedyId`. A hidden button is never the
//   enforcement: the server's refusal is.
// - Payment status only as a link to `/payments?enrollment=`; no amount anywhere (FR-479).
// - B42b, T075 (FR-503, FR-454 as amended; SRS FR-CANCEL-9, DEC-69; N11): the restore stays offered
//   while `restorableUntil` is answered, past or not (a restore is possible at any time); its words
//   say the slot is held until `slotHeldUntil` or was released at `slotReleasedAt`; «تحرير الموعد»
//   on a held slot, while the server answers `slotHeldUntil`.
// - B42c, T083 (FR-513, FR-514; SRS FR-CANCEL-10; N9): «إنهاء الاشتراك» beside restore and cancel on
//   a `confirmed` enrollment only (a paused one is `confirmed`), its dialog's `{days}` the monitor's
//   `enrollmentRestoreWindowDays`. An end's closing is restorable at any time: the restore's button
//   reads `restorableUntil`, which the monitor answers for an `admin_ended` closing too.
// - 003:T134 (SRS DEC-111, Q-9 (a), Q-8a): a remedy names its placement when the server answers
//   one, a proposal's fallback reason, a held remedy's ruling, and each make-up of its session
//   withdrawn before it started; and a lapse a ruling wrote (`remedy_lapsed_by_ruling`) in its
//   own words.
// - 006:T031 (B-FA; SRS DEC-118; Q-10 (a), Q-a1): an assessment both parties agreed did not happen
//   (`notHeldAgreed`, a `cancelled_by_agreement` session) reads «لم تتم (باتفاق الطرفين)» in place of
//   its status, with who asked, the reason and when the other party agreed.
// - 006:T065 (FR-817): the country it was priced in and its discount, with who bears it, or that none
//   is recorded; and that the teacher does not see it.
// - 004:T090 (R3; SRS DEC-132; the task's «The administrator», as FR-785 for time requests): every
//   move request of its sessions, «طلبات النقل», newest first as the server answered it: its
//   session's number and sender, its old time (its session's) and its new time in the time's own
//   zone with the panel's (none until the student picks one on accepting the teacher's), its
//   outcome, when it was sent and answered, its reason (the server's fixed text when none was
//   sent); and the counts each party sent on this enrollment.
import { useState } from 'react';
import { useNavigate } from 'react-router';

import {
  Badge,
  Banner,
  Button,
  KeyValue,
  Panel,
  Skeleton,
  type StatusTone,
  TextLink,
} from '../../design/components';
import { type MessageKey, useLocale, useT } from '../../i18n';
import { UserText } from '../../i18n/UserText';
import { errorMessageKey } from '../../lib/error-message';
import { panelTimeZone } from '../../lib/zone';
import { CorrectionDialog, ManualCaseDialog, NoShowMark, partyLabel, PartyName } from '../_shared';
// 006:T045 (B-MW lane g; FR-785; the owner's §H 59 group 4): the weekly times and time requests.
import { TimesSection } from '../enrollments/TimesSection';
// 006:T065 (FR-817): the country it was priced in and its discount.
import { BEARER, countryName } from '../pricing/words';
// R3 004:T094 (SRS DEC-137, FR-ADMIN-4 as amended; the owner's Q-E8): the enrollment's chat blocks.
import { ChatBlocksSection } from '../chat-blocks/ChatBlocksSection';
import {
  type MonitorDetail,
  type MonitoredRemedy,
  type MonitoredSession,
  useMonitoredEnrollment,
  useRereadMonitor,
} from './queries';
import {
  CancelSessionDialog,
  EndEnrollmentDialog,
  MoveRequestDialog,
  ReleaseSlotDialog,
  RestoreDialog,
} from './SessionDialogs';
import {
  CASE_REASON,
  CASE_STATUS,
  ENROLLMENT_STATUS,
  eventWords,
  fallbackOf,
  instant,
  isOpenRemedy,
  lapsedByRulingOf,
  ownTime,
  panelTime,
  REMEDY_KIND,
  REMEDY_PLACEMENT,
  remedyStatusOf,
  SESSION_STATUS,
  type SlotHold,
  slotHoldOf,
  TRACK,
  withdrawnMakeupsOf,
} from './words';

export function EnrollmentPanel({ enrollmentId }: { readonly enrollmentId: string }) {
  const t = useT();
  const read = useMonitoredEnrollment(enrollmentId);
  const loadFailure = errorMessageKey(read.error, 'admin.common.loadError.text');
  if (read.data !== undefined) return <EnrollmentDetail detail={read.data} />;
  if (read.isError) {
    return (
      <Banner icon={{ name: 'alert-circle' }} tone="danger">
        {t(loadFailure.key, loadFailure.values)}
      </Banner>
    );
  }
  return <Skeleton shape="block" />;
}

/** The dialog open on the panel, if any. */
type Opened =
  | { readonly action: 'cancel'; readonly session: MonitoredSession }
  | { readonly action: 'correct'; readonly sessionId: string }
  | { readonly action: 'restore'; readonly hold: SlotHold }
  | { readonly action: 'release'; readonly until: string }
  | { readonly action: 'case'; readonly remedyId?: string }
  | { readonly action: 'end' }
  // 004:T090 (B1 (a1)): a move request's withdrawal or return to the weekly count.
  | { readonly action: 'withdraw' | 'exclude'; readonly requestId: string };

function EnrollmentDetail({ detail }: { readonly detail: MonitorDetail }) {
  const t = useT();
  const locale = useLocale();
  const zone = panelTimeZone();
  const navigate = useNavigate();
  const reread = useRereadMonitor();
  const [opened, setOpened] = useState<Opened | null>(null);
  const close = () => setOpened(null);
  const { enrollment } = detail;
  const numbers = new Map(detail.sessions.map((each) => [each.sessionId, each.sequenceNumber]));
  const status = ENROLLMENT_STATUS[enrollment.status];
  const paymentsHref = `/payments?enrollment=${enrollment.enrollmentId}`;
  const link = (href: string) => () => void navigate(href);
  const { restorableUntil, slotHeldUntil, pricing = null } = enrollment;
  // T075 (N11): the hold's words; the restore's button reads `restorableUntil` alone.
  const hold = slotHoldOf(enrollment);

  return (
    <>
      <Panel
        header={
          <span className="stack grow gap-1">
            <strong className="text-title-3">
              {t('admin.sessions.detail.heading', {
                student: partyLabel(enrollment.student, 'student', t),
                teacher: partyLabel(enrollment.teacher, 'teacher', t),
              })}
            </strong>
            <span className="row wrap gap-2">
              <Badge label={t(status.label)} tone={status.tone} />
              <NoShowMark
                teacherNoShows={enrollment.teacherNoShows}
                repeatedAbsence={enrollment.repeatedAbsence}
              />
            </span>
          </span>
        }
        actions={
          <span className="row wrap gap-2">
            <TextLink
              label={t('admin.sessions.detail.payments')}
              href={paymentsHref}
              onPress={link(paymentsHref)}
            />
            <Button
              label={t('admin.sessions.detail.openCase')}
              variant="secondary"
              onPress={() => setOpened({ action: 'case' })}
            />
            {slotHeldUntil === undefined ? null : (
              <Button
                label={t('admin.sessions.detail.release')}
                variant="secondary"
                onPress={() => setOpened({ action: 'release', until: slotHeldUntil })}
              />
            )}
            {restorableUntil === undefined || hold === undefined ? null : (
              <Button
                label={t('admin.sessions.detail.restore')}
                onPress={() => setOpened({ action: 'restore', hold })}
              />
            )}
            {enrollment.status === 'confirmed' ? (
              <Button
                label={t('admin.sessions.detail.end')}
                variant="danger"
                onPress={() => setOpened({ action: 'end' })}
              />
            ) : null}
          </span>
        }
        note={t('admin.sessions.detail.footer')}
      >
        <section className="section">
          <KeyValue
            items={[
              {
                label: t('admin.sessions.detail.student'),
                value: <PartyName party={enrollment.student} role="student" />,
              },
              {
                label: t('admin.sessions.detail.teacher'),
                value: <PartyName party={enrollment.teacher} role="teacher" />,
              },
              { label: t('admin.sessions.detail.track'), value: t(TRACK[enrollment.track]) },
              {
                label: t('admin.sessions.detail.progress'),
                value: t('admin.sessions.progress', {
                  done: enrollment.completed,
                  total: enrollment.sessionCount,
                  remaining: enrollment.remaining,
                }),
              },
              {
                label: t('admin.sessions.detail.country'),
                value:
                  pricing === null
                    ? t('admin.sessions.detail.noCountry')
                    : countryName(pricing.country, t),
              },
              ...(pricing === null
                ? []
                : [
                    {
                      label: t('admin.sessions.detail.discount'),
                      value:
                        pricing.discount === null
                          ? t('admin.sessions.detail.noDiscount')
                          : t('admin.sessions.detail.discountLine', {
                              percent: pricing.discount.percent,
                              bearer: t(BEARER[pricing.discount.bearer]),
                            }),
                    },
                  ]),
            ]}
          />
          <p className="text-caption tone-muted">{t('admin.sessions.detail.countryPrivate')}</p>
          {restorableUntil === undefined || hold === undefined ? null : (
            <p className="text-callout">
              {hold.state === 'held'
                ? t('admin.sessions.detail.restorableUntil', {
                    when: instant(hold.until, t, locale, zone),
                  })
                : t('admin.sessions.detail.slotReleased', {
                    when: instant(hold.at, t, locale, zone),
                  })}
            </p>
          )}
        </section>
        <section className="section" aria-label={t('admin.sessions.detail.sessionsTitle')}>
          <h2 className="group-label">{t('admin.sessions.detail.sessionsTitle')}</h2>
          {detail.sessions.length === 0 ? (
            <p className="text-callout tone-muted">{t('admin.sessions.detail.sessionsEmpty')}</p>
          ) : (
            <ul className="stack gap-4">
              {detail.sessions.map((each) => (
                <SessionRow
                  key={each.sessionId}
                  session={each}
                  withdrawn={withdrawnMakeupsOf(detail.sessions, each.sessionId)}
                  lapsedByRuling={lapsedByRulingOf(detail.events, each.sessionId)}
                  onCancel={() => setOpened({ action: 'cancel', session: each })}
                  onCorrect={() => setOpened({ action: 'correct', sessionId: each.sessionId })}
                  onHandToCase={(remedyId) => setOpened({ action: 'case', remedyId })}
                />
              ))}
            </ul>
          )}
        </section>
        <MoveRequests
          requests={detail.cancellationRequests}
          sessions={detail.sessions}
          onAct={(action, requestId) => setOpened({ action, requestId })}
        />
        <section className="section" aria-label={t('admin.sessions.detail.casesTitle')}>
          <h2 className="group-label">{t('admin.sessions.detail.casesTitle')}</h2>
          {detail.cases.length === 0 ? (
            <p className="text-callout tone-muted">{t('admin.sessions.detail.casesEmpty')}</p>
          ) : (
            <ul className="stack gap-2">
              {detail.cases.map((each) => {
                const href = `/cases?case=${each.caseId}`;
                const drawn = CASE_STATUS[each.status];
                return (
                  <li key={each.caseId} className="row wrap gap-2 text-callout">
                    <span>{t(CASE_REASON[each.reason])}</span>
                    <Badge label={t(drawn.label)} tone={drawn.tone} />
                    <TextLink
                      label={t('admin.sessions.detail.viewCase')}
                      href={href}
                      onPress={link(href)}
                    />
                  </li>
                );
              })}
            </ul>
          )}
        </section>
        <section className="section" aria-label={t('admin.sessions.detail.timelineTitle')}>
          <h2 className="group-label">{t('admin.sessions.detail.timelineTitle')}</h2>
          {detail.events.length === 0 ? (
            <p className="text-callout tone-muted">{t('admin.sessions.detail.timelineEmpty')}</p>
          ) : (
            <ol className="stack gap-2">
              {detail.events.map((event, index) => {
                const words = eventWords(event, numbers, t, locale, zone);
                return (
                  // The server's order is the timeline's; two rows may share a kind and an instant.
                  <li key={index} className="stack">
                    <strong className="text-callout">{words.title}</strong>
                    {words.detail === undefined ? null : (
                      <span className="text-caption">{words.detail}</span>
                    )}
                    <span className="text-caption tone-muted">
                      {instant(event.occurredAt, t, locale, zone)}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
        </section>
      </Panel>
      <TimesSection enrollmentId={enrollment.enrollmentId} />
      <ChatBlocksSection
        kind="enrollment"
        enrollmentId={enrollment.enrollmentId}
        student={enrollment.student}
        teacher={enrollment.teacher}
      />
      {opened?.action === 'cancel' ? (
        <CancelSessionDialog
          sessionId={opened.session.sessionId}
          sequenceNumber={opened.session.sequenceNumber}
          onClose={close}
        />
      ) : null}
      {opened?.action === 'correct' ? (
        <CorrectionDialog
          sessionId={opened.sessionId}
          onDone={() => {
            void reread();
            close();
          }}
          onClose={close}
        />
      ) : null}
      {opened?.action === 'restore' ? (
        <RestoreDialog enrollmentId={enrollment.enrollmentId} hold={opened.hold} onClose={close} />
      ) : null}
      {opened?.action === 'release' ? (
        <ReleaseSlotDialog
          enrollmentId={enrollment.enrollmentId}
          slotHeldUntil={opened.until}
          onClose={close}
        />
      ) : null}
      {opened?.action === 'case' ? (
        <ManualCaseDialog
          enrollmentId={enrollment.enrollmentId}
          {...(opened.remedyId === undefined ? {} : { remedyId: opened.remedyId })}
          onDone={() => void reread()}
          onClose={close}
        />
      ) : null}
      {opened?.action === 'withdraw' || opened?.action === 'exclude' ? (
        <MoveRequestDialog action={opened.action} requestId={opened.requestId} onClose={close} />
      ) : null}
      {opened?.action === 'end' ? (
        <EndEnrollmentDialog
          enrollmentId={enrollment.enrollmentId}
          days={enrollment.enrollmentRestoreWindowDays}
          onClose={close}
        />
      ) : null}
    </>
  );
}

type MoveRequest = MonitorDetail['cancellationRequests'][number];

const MOVE_STATUS: Readonly<
  Record<MoveRequest['status'], { readonly label: MessageKey; readonly tone: StatusTone }>
> = {
  pending: { label: 'admin.sessions.detail.moves.status.pending', tone: 'warning' },
  accepted: { label: 'admin.sessions.detail.moves.status.accepted', tone: 'success' },
  declined: { label: 'admin.sessions.detail.moves.status.declined', tone: 'neutral' },
  expired: { label: 'admin.sessions.detail.moves.status.expired', tone: 'neutral' },
  // 004:T090 (B1 (a1)).
  withdrawn: { label: 'admin.sessions.detail.moves.status.withdrawn', tone: 'neutral' },
};

const MOVE_SENDER: Readonly<Record<MoveRequest['requestedBy'], MessageKey>> = {
  student: 'admin.sessions.detail.moves.by.student',
  teacher: 'admin.sessions.detail.moves.by.teacher',
};

/**
 * 004:T090: the enrollment's move requests and each party's count; B1 (a1): a pending one may be
 * withdrawn, a closed one not yet returned may be returned to its sender's weekly count.
 */
function MoveRequests({
  requests,
  sessions,
  onAct,
}: {
  readonly requests: readonly MoveRequest[];
  readonly sessions: readonly MonitoredSession[];
  readonly onAct: (action: 'withdraw' | 'exclude', requestId: string) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const zone = panelTimeZone();
  const byId = new Map(sessions.map((each) => [each.sessionId, each]));
  const sentBy = (who: MoveRequest['requestedBy']) =>
    requests.filter(({ requestedBy }) => requestedBy === who).length;
  return (
    <section className="section" aria-label={t('admin.sessions.detail.moves.title')}>
      <h2 className="group-label">{t('admin.sessions.detail.moves.title')}</h2>
      {requests.length === 0 ? (
        <p className="text-callout tone-muted">{t('admin.sessions.detail.moves.empty')}</p>
      ) : (
        <>
          <p className="text-callout">
            {t('admin.sessions.detail.moves.counts', {
              student: sentBy('student'),
              teacher: sentBy('teacher'),
            })}
          </p>
          <ul className="stack gap-4">
            {requests.map((request) => {
              const session = byId.get(request.sessionId);
              const drawn = MOVE_STATUS[request.status];
              const name = t('admin.sessions.detail.moves.row', {
                n: session?.sequenceNumber ?? '—',
                by: t(MOVE_SENDER[request.requestedBy]),
              });
              const { requested } = request;
              return (
                <li key={request.requestId} className="stack gap-2" aria-label={name}>
                  <span className="row wrap gap-2">
                    <strong className="text-callout">{name}</strong>
                    <Badge label={t(drawn.label)} tone={drawn.tone} />
                  </span>
                  <KeyValue
                    items={[
                      ...(session === undefined
                        ? []
                        : [
                            {
                              label: t('admin.sessions.detail.moves.old'),
                              value: <span>{ownTime(session, t, locale)}</span>,
                            },
                          ]),
                      {
                        label: t('admin.sessions.detail.moves.new'),
                        value:
                          requested === undefined ? (
                            <span className="tone-muted">
                              {t('admin.sessions.detail.moves.newNone')}
                            </span>
                          ) : (
                            <span className="stack">
                              <span>{ownTime(requested, t, locale)}</span>
                              <span className="text-caption tone-muted">
                                {panelTime(requested.startsAt, t, locale, zone)}
                              </span>
                            </span>
                          ),
                      },
                      // 004:T090: always one, the server's fixed text when none was sent.
                      {
                        label: t('admin.sessions.detail.moves.reason'),
                        value: <UserText>{request.reason}</UserText>,
                      },
                    ]}
                  />
                  <span className="text-caption tone-muted">
                    {t('admin.sessions.detail.moves.sentAt', {
                      when: instant(request.createdAt, t, locale, zone),
                    })}
                    {request.respondedAt === undefined
                      ? null
                      : ` · ${t('admin.sessions.detail.moves.answeredAt', {
                          when: instant(request.respondedAt, t, locale, zone),
                        })}`}
                  </span>
                  {request.withdrawnAt === undefined ? null : (
                    <AdminNote
                      line={t('admin.sessions.detail.moves.withdrawnAt', {
                        when: instant(request.withdrawnAt, t, locale, zone),
                      })}
                      reason={request.withdrawReason}
                    />
                  )}
                  {request.returnedAt === undefined ? null : (
                    <AdminNote
                      line={t('admin.sessions.detail.moves.excludedAt', {
                        when: instant(request.returnedAt, t, locale, zone),
                      })}
                      reason={request.returnReason}
                    />
                  )}
                  {request.status === 'pending' ? (
                    <span className="row wrap gap-2">
                      <Button
                        label={t('admin.sessions.detail.moves.withdraw.action')}
                        variant="secondary"
                        onPress={() => onAct('withdraw', request.requestId)}
                      />
                    </span>
                  ) : request.returnedAt === undefined ? (
                    <span className="row wrap gap-2">
                      <Button
                        label={t('admin.sessions.detail.moves.exclude.action')}
                        variant="secondary"
                        onPress={() => onAct('exclude', request.requestId)}
                      />
                    </span>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </>
      )}
    </section>
  );
}

/** 004:T090 (B1 (a1)): an administrator's action on a move request: when, and his reason. */
function AdminNote({
  line,
  reason,
}: {
  readonly line: string;
  readonly reason?: string | undefined;
}) {
  const t = useT();
  return (
    <span className="stack">
      <span className="text-caption tone-muted">{line}</span>
      {reason === undefined ? null : (
        <span className="text-caption">
          {t('admin.sessions.detail.moves.adminReason')}: <UserText>{reason}</UserText>
        </span>
      )}
    </span>
  );
}

function SessionRow({
  session,
  withdrawn,
  lapsedByRuling,
  onCancel,
  onCorrect,
  onHandToCase,
}: {
  readonly session: MonitoredSession;
  readonly withdrawn: readonly MonitoredSession[];
  readonly lapsedByRuling: boolean;
  readonly onCancel: () => void;
  readonly onCorrect: () => void;
  readonly onHandToCase: (remedyId: string) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const zone = panelTimeZone();
  const navigate = useNavigate();
  const drawn = SESSION_STATUS[session.status];
  const agreed = session.notHeldAgreed;
  const telemetryHref = `/review?session=${session.sessionId}`;
  return (
    <li
      className="stack gap-2"
      aria-label={t('admin.sessions.detail.session', { n: session.sequenceNumber })}
    >
      <span className="row wrap gap-2">
        <strong className="text-callout">
          {t('admin.sessions.detail.session', { n: session.sequenceNumber })}
        </strong>
        {agreed === undefined ? (
          <Badge label={t(drawn.label)} tone={drawn.tone} />
        ) : (
          <Badge label={t('admin.notHeld.agreedLabel')} tone={drawn.tone} />
        )}
      </span>
      {agreed === undefined ? null : (
        <span className="stack gap-1">
          <span className="text-caption">
            {t(agreed.by === 'student' ? 'admin.notHeld.byStudent' : 'admin.notHeld.byTeacher')}
          </span>
          <KeyValue
            items={[
              {
                label: t('admin.notHeld.reasonLabel'),
                value: <UserText>{agreed.reason}</UserText>,
              },
            ]}
          />
          <span className="text-caption tone-muted">
            {t('admin.notHeld.agreedAt', { date: instant(agreed.answeredAt, t, locale, zone) })}
          </span>
        </span>
      )}
      {session.makeupFor === undefined ? null : (
        <span className="text-caption tone-muted">
          {t('admin.sessions.detail.makeupFor', { n: session.makeupFor.sequenceNumber })}
        </span>
      )}
      <span className="stack">
        <span className="text-callout">{ownTime(session, t, locale)}</span>
        <span className="text-caption tone-muted">
          {panelTime(session.startsAt, t, locale, zone)}
        </span>
      </span>
      {session.outcomeUnderDispute === undefined ? null : (
        <span className="text-caption">
          {t('admin.sessions.detail.underDispute', {
            outcome: t(SESSION_STATUS[session.outcomeUnderDispute].label),
          })}
        </span>
      )}
      {session.remedy === undefined ? null : (
        <RemedyBlock
          remedy={session.remedy}
          withdrawn={withdrawn}
          lapsedByRuling={lapsedByRuling}
          onHandToCase={onHandToCase}
        />
      )}
      <span className="row wrap gap-2">
        {session.cancellable ? (
          <Button
            label={t('admin.sessions.detail.cancel')}
            variant="secondary"
            onPress={onCancel}
          />
        ) : null}
        {session.correctable ? (
          <Button
            label={t('admin.sessions.detail.correct')}
            variant="secondary"
            onPress={onCorrect}
          />
        ) : null}
        {session.status === 'scheduled' ? null : (
          <TextLink
            label={t('admin.sessions.detail.telemetry')}
            href={telemetryHref}
            onPress={() => void navigate(telemetryHref)}
          />
        )}
      </span>
    </li>
  );
}

function RemedyBlock({
  remedy,
  withdrawn,
  lapsedByRuling,
  onHandToCase,
}: {
  readonly remedy: MonitoredRemedy;
  readonly withdrawn: readonly MonitoredSession[];
  readonly lapsedByRuling: boolean;
  readonly onHandToCase: (remedyId: string) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const zone = panelTimeZone();
  const navigate = useNavigate();
  const when = (value: string) => instant(value, t, locale, zone);
  const caseHref = remedy.caseId === undefined ? undefined : `/cases?case=${remedy.caseId}`;
  const fallback = fallbackOf(remedy);
  return (
    <span className="stack gap-1">
      <span className="row wrap gap-2">
        <span className="text-callout text-medium">
          {t('admin.sessions.remedy.title', { kind: t(REMEDY_KIND[remedy.kind]) })}
        </span>
        <Badge label={t(remedyStatusOf(remedy, lapsedByRuling))} tone="neutral" />
      </span>
      {remedy.placement === undefined ? null : (
        <span className="text-caption">{t(REMEDY_PLACEMENT[remedy.placement])}</span>
      )}
      {fallback === undefined ? null : (
        <span className="text-caption tone-warning">{t(fallback)}</span>
      )}
      {remedy.status === 'held' ? (
        <span className="text-caption">{t('admin.sessions.remedy.heldNote')}</span>
      ) : null}
      {withdrawn.map((makeup) => (
        <span key={makeup.sessionId} className="text-caption">
          {t('admin.sessions.remedy.withdrawn', {
            n: makeup.sequenceNumber,
            time: ownTime(makeup, t, locale),
          })}
        </span>
      ))}
      <span className="text-caption tone-muted">
        {t('admin.sessions.remedy.offeredAt', { when: when(remedy.offeredAt) })}
      </span>
      <span className="text-caption tone-muted">
        {t('admin.sessions.remedy.choiceClosesAt', { when: when(remedy.choiceClosesAt) })}
      </span>
      {remedy.proposal === undefined ? null : (
        <span className="text-caption">
          {t('admin.sessions.remedy.proposal', { time: ownTime(remedy.proposal, t, locale) })}
        </span>
      )}
      {remedy.counter === undefined ? null : (
        <>
          <span className="text-caption">
            {t('admin.sessions.remedy.counter', {
              time: ownTime(remedy.counter, t, locale),
              when: when(remedy.counter.proposedAt),
            })}
          </span>
          <span className="text-caption">
            {t('admin.sessions.remedy.answerClosesAt', {
              when: when(remedy.counter.answerClosesAt),
            })}
          </span>
        </>
      )}
      {remedy.bookingRetriedUntil === undefined ? null : (
        <span className="text-caption tone-warning">
          {t('admin.sessions.remedy.bookingRetried', { when: when(remedy.bookingRetriedUntil) })}
        </span>
      )}
      {remedy.decidedAt === undefined ? null : (
        <span className="text-caption tone-muted">
          {t('admin.sessions.remedy.decidedAt', { when: when(remedy.decidedAt) })}
        </span>
      )}
      {caseHref === undefined ? null : (
        <span className="self-start">
          <TextLink
            label={t('admin.sessions.detail.viewCase')}
            href={caseHref}
            onPress={() => void navigate(caseHref)}
          />
        </span>
      )}
      {isOpenRemedy(remedy) ? (
        <span className="self-start">
          <Button
            label={t('admin.sessions.remedy.handToCase')}
            variant="secondary"
            onPress={() => onHandToCase(remedy.remedyId)}
          />
        </span>
      ) : null}
    </span>
  );
}
