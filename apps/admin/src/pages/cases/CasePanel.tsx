// T050 (FR-478, FR-451, FR-426, FR-467, FR-487, FR-493; R-MONEY-6; admin-surface.md, `cases.get`):
// a case's page beside the queue, `/cases?case=<id>`. The header names the case by its reason (a
// complaint by its kind), its state, its opening and its closing; then a complaint's text and its
// decision, a closed case's resolution and note; the enrollment with both parties (a deleted one by
// its stand-in, lane S's `PartyName`), its status, track, Teacher-No-Show count and mark (lane S's
// `NoShowMark`), with links to its sessions (`/sessions?enrollment=`) and to its orders on the
// payments monitor (`/payments?enrollment=`, from `paymentsLink`; Q6 (a)); on a compensation case that
// closes the enrollment, the amount its cause gives and its parts (003:T110: DEC-85 and ADR 0025 D4
// supersede «never an amount here»; payments' `payments.caseAmount`, nothing drawn for a reason it
// gives none, and no button: the administrator executes it in the gateway's dashboard, DEC-82);
// what the case covers, each session by its number with its status and remedy; and, on an open
// case or complaint whose enrollment has a deleted party, that party's held files (lane S's
// `HeldFilesSection`, with this case's id). The footer offers what the server's answer allows: an
// open compensation case resolved or dismissed, an open complaint decided (never resolved or
// dismissed here), and on any case a manual case on its enrollment (lane S's `ManualCaseDialog`).
// 003:T124 (SRS DEC-91): a close on the student's ban or confirmed fault shows no refund: the
// sessions owed before it, owed to the student; the rest, the administration's decision, refunded
// only if it decides so; the teacher's release. 003:T112: a covered postponed session reads «مؤجلة».
// 006:T032 (B-FA; SRS DEC-120, FR-762): «صرف بعذر» to the teacher (`AddExcusedDialog`, the payouts
// page's) is offered where the case's amount answers this package's cap (`excusableCap_piasters`,
// lane x's Q-a3: a recitation dropout or an end that covered one, where `payouts.addExcused` would
// admit an add now), and its dialog states that cap; the add itself decides again under its lock.
// Where the amount answers an excused release already live (`excusedLive`, Q-a6 (a)), the section
// says so and links to the teacher's payouts (`/payouts?teacher=`), where it is cancelled.
// 006:T065 (FR-813, FR-816, FR-817): what the student is owed in their own currency beside its pounds, the
// instalment fee in it, and the administration's addition apart. An amount in pounds that rests on an
// order whose pounds are not recorded is said to be awaited, never drawn as 0.
// L7-5 of the third review: while the amount is read the section says so; a failed read says so with
// a retry; and a compensation case is neither resolved nor dismissed before its amount is read, so none
// is closed as one that owes nothing.
import type { MoneyAmount } from '@ijazah/contracts';
import { type Piasters, piasters } from '@ijazah/money';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import {
  Badge,
  Banner,
  Button,
  KeyValue,
  List,
  ListRow,
  Panel,
  Skeleton,
  TextLink,
} from '../../design/components';
import { type MessageKey, useLocale, useT } from '../../i18n';
import { UserText } from '../../i18n/UserText';
import { useAdmin } from '../../lib/admin-context';
import type { AdminClient } from '../../lib/client';
import { errorMessageKey } from '../../lib/error-message';
import {
  dayMonth,
  formatMoney,
  formatMoneyAndPounds,
  formatPounds,
  timeOfDay,
} from '../../lib/format';
import { panelTimeZone } from '../../lib/zone';
import { HeldFilesSection, ManualCaseDialog, NoShowMark, PartyName, partyLabel } from '../_shared';
import { AddExcusedDialog, type ExcusableFigures, ExcusableLines } from '../payouts/ExcusedDialogs';
import { type Closing, CloseCaseDialog, DecideComplaintDialog } from './CaseDialogs';
import { type CaseView, useCase, useCasesRefresh } from './queries';
import { CASE_STATUS, caseTitle, DECISION, REMEDY_KIND, REMEDY_STATUS, RESOLUTION } from './words';

type EnrollmentStatus = CaseView['enrollment']['status'];
type SessionStatus = CaseView['covers'][number]['status'];
type Track = CaseView['enrollment']['track'];

const ENROLLMENT_STATUS: Readonly<
  Record<
    EnrollmentStatus,
    { readonly label: MessageKey; readonly tone: 'warning' | 'success' | 'neutral' | 'danger' }
  >
> = {
  pending_payment: { label: 'admin.status.enrollment.pendingPayment', tone: 'warning' },
  confirmed: { label: 'admin.status.enrollment.confirmed', tone: 'success' },
  completed: { label: 'admin.status.enrollment.completed', tone: 'neutral' },
  terminated_no_show: { label: 'admin.status.enrollment.terminatedNoShow', tone: 'danger' },
  cancelled: { label: 'admin.status.enrollment.cancelled', tone: 'danger' },
};

const SESSION_STATUS: Readonly<Record<SessionStatus, MessageKey>> = {
  scheduled: 'admin.status.session.scheduled',
  done: 'admin.status.session.done',
  student_no_show: 'admin.status.session.studentNoShow',
  teacher_no_show: 'admin.status.session.teacherNoShow',
  both_no_show: 'admin.status.session.bothNoShow',
  under_threshold: 'admin.status.session.underThreshold',
  provider_outage: 'admin.status.session.providerOutage',
  cancelled_by_agreement: 'admin.status.session.cancelledByAgreement',
  cancelled_by_admin: 'admin.status.session.cancelledByAdmin',
  disputed: 'admin.status.session.disputed',
  postponed: 'admin.status.session.postponed',
  // 003:T134 (T131, Q-8a): a make-up withdrawn before it started; it owes nothing.
  makeup_withdrawn: 'admin.status.session.makeupWithdrawn',
};

const TRACK: Readonly<Record<Track, MessageKey>> = {
  recitation: 'admin.status.track.recitation',
  ijazah_track: 'admin.status.track.ijazah',
};

export function CasePanel({ caseId }: { readonly caseId: string }) {
  const t = useT();
  const read = useCase(caseId);
  const loadFailure = errorMessageKey(read.error, 'admin.common.loadError.text');
  if (read.data !== undefined) return <CaseDetailPanel view={read.data} />;
  if (read.isError) {
    return (
      <Banner icon={{ name: 'alert-circle' }} tone="danger">
        {t(loadFailure.key, loadFailure.values)}
      </Banner>
    );
  }
  return <Skeleton shape="block" />;
}

type Opened =
  | { readonly kind: Closing }
  | { readonly kind: 'decide' }
  | { readonly kind: 'manual' }
  | { readonly kind: 'excuse'; readonly figures: ExcusableFigures };

function CaseDetailPanel({ view }: { readonly view: CaseView }) {
  const t = useT();
  const locale = useLocale();
  const zone = panelTimeZone();
  const navigate = useNavigate();
  const refresh = useCasesRefresh();
  const [opened, setOpened] = useState<Opened | null>(null);
  const { case: detail, complaint, enrollment } = view;
  const at = (instant: string) =>
    t('admin.common.dateTime', {
      date: dayMonth(instant, locale, zone),
      time: timeOfDay(instant, locale, zone),
    });
  const status = CASE_STATUS[detail.status];
  const isOpen = detail.status === 'open';
  const isComplaint = detail.kind === 'absence_complaint';
  const partyDeleted = enrollment.student.deleted || enrollment.teacher.deleted;
  const enrollmentStatus = ENROLLMENT_STATUS[enrollment.status];
  const sessionsHref = `/sessions?enrollment=${enrollment.enrollmentId}`;
  const paymentsHref = `/payments?enrollment=${view.paymentsLink.enrollmentId}`;
  // 006:T048's follow-up (2): the paid months whose sessions could not be written.
  const months = view.monthsToGenerate;
  // L7-5: the same read the amount's section draws; never asked for a complaint.
  const amountUnread = useCaseAmount(detail.caseId, !isComplaint).data === undefined;
  const closed = () => {
    setOpened(null);
    refresh();
  };

  return (
    <>
      <Panel
        header={
          <span className="stack grow">
            <strong className="text-title-3">{t(caseTitle(detail))}</strong>
            <span className="text-caption tone-muted">
              {t('admin.cases.openedAt', { date: at(detail.openedAt) })}
            </span>
            {detail.closedAt === undefined ? null : (
              <span className="text-caption tone-muted">
                {t('admin.cases.closedAt', { date: at(detail.closedAt) })}
              </span>
            )}
            <span className="self-start">
              <Badge label={t(status.label)} tone={status.tone} />
            </span>
          </span>
        }
        actions={
          <>
            {isOpen && !isComplaint ? (
              <>
                {months === undefined ? null : (
                  <Button
                    label={t('admin.cases.generate.action')}
                    onPress={() => setOpened({ kind: 'generate' })}
                  />
                )}
                <Button
                  label={t('admin.cases.action.resolve')}
                  {...(months === undefined ? {} : { variant: 'secondary' as const })}
                  disabled={amountUnread}
                  onPress={() => setOpened({ kind: 'resolve' })}
                />
                <Button
                  label={t('admin.cases.action.dismiss')}
                  variant="danger"
                  disabled={amountUnread}
                  onPress={() => setOpened({ kind: 'dismiss' })}
                />
              </>
            ) : null}
            {isOpen && isComplaint ? (
              <Button
                label={t('admin.cases.action.decide')}
                onPress={() => setOpened({ kind: 'decide' })}
              />
            ) : null}
            <Button
              label={t('admin.cases.detail.openManual')}
              variant="secondary"
              onPress={() => setOpened({ kind: 'manual' })}
            />
          </>
        }
      >
        {months === undefined ? null : (
          <Banner icon={{ name: 'calendar' }} tone="warning">
            {t('admin.cases.generate.banner', {
              months: new Intl.ListFormat(locale, { type: 'conjunction' }).format(
                months.map((month) => t('admin.cases.generate.month', { number: month })),
              ),
            })}
          </Banner>
        )}
        {complaint === undefined ? null : (
          <section className="section">
            <h2 className="group-label">{t('admin.cases.detail.complaintTitle')}</h2>
            <p className="text-callout">
              <UserText>{complaint.reason}</UserText>
            </p>
            <span className="text-caption tone-muted">
              {t('admin.cases.detail.raisedAt', { date: at(complaint.raisedAt) })}
            </span>
            {complaint.decision === undefined ? null : (
              <KeyValue
                items={[
                  {
                    label: t('admin.cases.detail.decisionLabel'),
                    value: t(DECISION[complaint.decision].label),
                  },
                ]}
              />
            )}
          </section>
        )}
        {isOpen ? null : (
          <section className="section">
            <h2 className="group-label">{t('admin.cases.detail.closingTitle')}</h2>
            {detail.resolution === undefined ? null : (
              <p className="text-callout">{t(RESOLUTION[detail.resolution])}</p>
            )}
            {detail.note === undefined ? null : (
              <KeyValue
                items={[
                  {
                    label: t('admin.cases.detail.note'),
                    value: <UserText>{detail.note}</UserText>,
                  },
                ]}
              />
            )}
          </section>
        )}
        <section className="section">
          <h2 className="group-label">{t('admin.cases.detail.enrollmentTitle')}</h2>
          <KeyValue
            items={[
              {
                label: t('admin.cases.detail.student'),
                value: <PartyName party={enrollment.student} role="student" />,
              },
              {
                label: t('admin.cases.detail.teacher'),
                value: <PartyName party={enrollment.teacher} role="teacher" />,
              },
              {
                label: t('admin.cases.detail.enrollmentStatus'),
                value: <Badge label={t(enrollmentStatus.label)} tone={enrollmentStatus.tone} />,
              },
              { label: t('admin.cases.detail.track'), value: t(TRACK[enrollment.track]) },
              {
                label: t('admin.cases.detail.noShows'),
                value: (
                  <NoShowMark
                    teacherNoShows={enrollment.teacherNoShows}
                    repeatedAbsence={enrollment.repeatedAbsence}
                  />
                ),
              },
            ]}
          />
          <span className="row wrap gap-4">
            <TextLink
              label={t('admin.cases.detail.sessionsLink')}
              href={sessionsHref}
              icon={{ name: 'chevron-right' }}
              onPress={() => void navigate(sessionsHref)}
            />
            <TextLink
              label={t('admin.common.action.openInPayments')}
              href={paymentsHref}
              icon={{ name: 'chevron-right' }}
              onPress={() => void navigate(paymentsHref)}
            />
          </span>
          <p className="text-caption tone-muted">{t('admin.cases.detail.paymentsNote')}</p>
        </section>
        {detail.kind === 'compensation_case' ? (
          <CaseAmountSection
            caseId={detail.caseId}
            afterClose={detail.reason === 'ruling_after_close'}
            paymentsHref={paymentsHref}
            teacherUserId={enrollment.teacher.userId}
            onExcuse={(figures) => setOpened({ kind: 'excuse', figures })}
          />
        ) : null}
        <section className="section">
          <h2 className="group-label">{t('admin.cases.detail.coversTitle')}</h2>
          {view.covers.length === 0 ? (
            <p className="text-callout">{t('admin.cases.detail.coversEmpty')}</p>
          ) : (
            <List>
              {view.covers.map((covered) => (
                <ListRow
                  key={covered.sessionId}
                  label={
                    <span className="stack gap-half">
                      <span>
                        {t('admin.cases.detail.session', { number: covered.sequenceNumber })}
                      </span>
                      {covered.remedy === undefined ? null : (
                        <span className="row wrap gap-2 text-caption tone-muted">
                          <span>{t(REMEDY_KIND[covered.remedy.kind])}</span>
                          <span>{t(REMEDY_STATUS[covered.remedy.status])}</span>
                        </span>
                      )}
                    </span>
                  }
                  trailing={<Badge label={t(SESSION_STATUS[covered.status])} tone="neutral" />}
                />
              ))}
            </List>
          )}
        </section>
        {isOpen && partyDeleted ? <HeldFilesSection disputeId={detail.caseId} /> : null}
      </Panel>
      {opened === null ? null : opened.kind === 'manual' ? (
        <ManualCaseDialog
          enrollmentId={enrollment.enrollmentId}
          onDone={refresh}
          onClose={() => setOpened(null)}
        />
      ) : opened.kind === 'excuse' ? (
        <AddExcusedDialog
          enrollmentId={enrollment.enrollmentId}
          teacher={partyLabel(enrollment.teacher, 'teacher', t)}
          figures={opened.figures}
          onClose={() => setOpened(null)}
        />
      ) : opened.kind === 'decide' ? (
        <DecideComplaintDialog
          caseId={detail.caseId}
          onDone={refresh}
          onClose={() => setOpened(null)}
        />
      ) : (
        <CloseCaseDialog
          kind={opened.kind}
          detail={detail}
          onDone={closed}
          onClose={() => setOpened(null)}
        />
      )}
    </>
  );
}

// 003:T110 (ADR 0025 D4, SRS DEC-85, DEC-86): the case's amount, payments' `payments.caseAmount`,
// an audited read (`payments.case_amount_viewed`) kept under the `cases` key, so a closing reads it
// again (`useCasesRefresh`).
type CaseAmount = NonNullable<
  Awaited<ReturnType<AdminClient['api']['payments']['caseAmount']['query']>>['amount']
>;

const CAUSE: Readonly<Record<CaseAmount['cause'], MessageKey>> = {
  ijazah_dropout: 'admin.money.caseAmount.cause.ijazahDropout',
  recitation_dropout: 'admin.money.caseAmount.cause.recitationDropout',
  student_complaint_close: 'admin.money.caseAmount.cause.studentComplaintClose',
  // 003:T124 (SRS DEC-91, FR-ADMIN-5; ADR 0018 D5): a close on the student's ban or confirmed fault.
  student_fault_close: 'admin.money.caseAmount.cause.studentFaultClose',
  // 003:T125 (SRS DEC-104; Q-3 (a)): an end by the administration, «أنهت الإدارة الباقة».
  direct_end: 'admin.money.caseAmount.cause.directEnd',
};

/** 006:T082 (SRS DEC-199): a teacher who stopped before the rest was paid is said as such. */
const causeOf = (amount: CaseAmount): MessageKey =>
  amount.cause === 'recitation_dropout' && amount.assessmentOnly === true
    ? 'admin.money.caseAmount.cause.assessmentDropout'
    : CAUSE[amount.cause];

/** How a part is written: in pounds, in the orders' currency, or in both. */
interface Writers {
  readonly pounds: (value: number) => string;
  readonly money: (amount: MoneyAmount) => string;
  readonly both: (amount: MoneyAmount | undefined, value: number) => string;
}

/** The refunds recorded: in the orders' currency beside their pounds, or the pounds alone for none. */
function refundedOf(amount: CaseAmount, both: Writers['both'], none: string): string {
  return amount.refunded === undefined && amount.refunded_piasters === 0
    ? none
    : both(amount.refunded, amount.refunded_piasters);
}

/** One part of the amount: its words and its value. */
interface Part {
  readonly label: MessageKey;
  readonly value: string;
}

/**
 * The amount's parts by its cause, each written by `write`: in pounds, and beside the orders' currency
 * where the part is the student's. 003:T124 (Q-7a (a), Q-7b (a)): a ban's
 * or a confirmed fault's close shows the sessions owed before it as owed to the student, the rest
 * not taken as the administration's decision, and the teacher's release; no part of it is labelled
 * a refund.
 */
function partsOf(amount: CaseAmount, { pounds, both, money }: Writers): readonly Part[] {
  const addition = (label: MessageKey, value: number | undefined): readonly Part[] =>
    value === undefined ? [] : [{ label, value: pounds(value) }];
  switch (amount.cause) {
    case 'ijazah_dropout':
      return [
        {
          label: 'admin.money.caseAmount.total',
          value: both(amount.total, amount.total_piasters),
        },
        ...(amount.instalmentFee === undefined || amount.instalmentFee.amount_minor === 0
          ? []
          : [
              {
                label: 'admin.money.caseAmount.instalmentFee' as const,
                value: money(amount.instalmentFee),
              },
            ]),
        { label: 'admin.money.caseAmount.held', value: pounds(amount.held_piasters) },
        {
          label: 'admin.money.caseAmount.platformPart',
          value: pounds(amount.platformPart_piasters),
        },
        { label: 'admin.money.caseAmount.released', value: pounds(amount.released_piasters) },
        ...addition('admin.money.caseAmount.additionReleased', amount.additionReleased_piasters),
        ...addition('admin.money.caseAmount.additionStopped', amount.additionStopped_piasters),
        // 006:T080 (SRS DEC-186): paid on the earlier enrollment, in none of the parts above.
        ...(amount.earlierAssessment === undefined
          ? []
          : [
              {
                label: 'admin.money.caseAmount.earlierAssessment' as const,
                value: both(amount.earlierAssessment, amount.earlierAssessment_piasters ?? 0),
              },
            ]),
      ];
    case 'student_fault_close':
      return [
        { label: 'admin.money.caseAmount.owed', value: both(amount.owed, amount.owed_piasters) },
        {
          label: 'admin.money.caseAmount.decision',
          value: both(amount.decision, amount.decision_piasters),
        },
        { label: 'admin.money.caseAmount.release', value: pounds(amount.release_piasters) },
        ...addition('admin.money.caseAmount.releaseAddition', amount.releaseAddition_piasters),
      ];
    case 'recitation_dropout':
    case 'student_complaint_close':
    case 'direct_end':
      return [
        {
          label: 'admin.money.caseAmount.refund',
          value: both(amount.refund, amount.refund_piasters),
        },
        { label: 'admin.money.caseAmount.release', value: pounds(amount.release_piasters) },
        ...addition('admin.money.caseAmount.releaseAddition', amount.releaseAddition_piasters),
      ];
  }
}

/** 003:T147: the excused release's figures, where one may be added. */
function excusableOf(amount: CaseAmount): ExcusableFigures | undefined {
  if (!('excusableCap_piasters' in amount) || amount.excusableCap_piasters === undefined) {
    return undefined;
  }
  const { excusableCap_piasters, excusableAddition_piasters, excusableSessions } = amount;
  return {
    cap_piasters: piasters(excusableCap_piasters),
    sessions: excusableSessions,
    ...(excusableAddition_piasters === undefined
      ? {}
      : { addition_piasters: piasters(excusableAddition_piasters) }),
  };
}

function useCaseAmount(caseId: string, enabled = true) {
  const { client } = useAdmin();
  return useQuery({
    queryKey: ['cases', 'amount', caseId],
    queryFn: () => client.api.payments.caseAmount.query({ caseId }),
    staleTime: 30_000,
    enabled,
  });
}

/**
 * The amount and its parts with their words; for a case the read gives no amount, nothing but the lines
 * that a ruling or the review waits where it does. L7-5: a line
 * while it is read, and the words and a retry when the read fails. 006:T032: an
 * amount that answers this package's cap offers «صرف بعذر» (`onExcuse`, with the cap).
 */
function CaseAmountSection({
  caseId,
  afterClose,
  paymentsHref,
  teacherUserId,
  onExcuse,
}: {
  readonly caseId: string;
  /** 006:T084 (SRS DEC-203): opened by a ruling once the case of the end was closed. */
  readonly afterClose: boolean;
  /** The enrollment's orders on the payments monitor. */
  readonly paymentsHref: string;
  readonly teacherUserId: string;
  readonly onExcuse: (figures: ExcusableFigures) => void;
}) {
  const t = useT();
  const navigate = useNavigate();
  const locale = useLocale();
  const read = useCaseAmount(caseId);
  if (read.data === undefined) {
    return (
      <section className="section" aria-label={t('admin.money.caseAmount.title')}>
        <h2 className="group-label">{t('admin.money.caseAmount.title')}</h2>
        {read.isError && !read.isFetching ? (
          <>
            <Banner icon={{ name: 'alert-circle' }} tone="danger">
              {t('admin.money.caseAmount.failed')}
            </Banner>
            <span className="self-start">
              <Button
                label={t('admin.common.action.retry')}
                variant="secondary"
                onPress={() => void read.refetch()}
              />
            </span>
          </>
        ) : (
          <p className="text-callout tone-muted">{t('admin.money.caseAmount.loading')}</p>
        )}
      </section>
    );
  }
  const { amount, awaitsRuling, awaitsReview } = read.data;
  if (amount === undefined) {
    // PR #188's fourth review, Minor 2: the fee's case, with no amount of its own, while a ruling, or
    // (PR #189's first review) the review, waits.
    return awaitsRuling === true || awaitsReview === true ? (
      <section className="section">
        {awaitsRuling === true ? (
          <Banner icon={{ name: 'scale' }} tone="warning">
            {t('admin.money.caseAmount.feeAwaitsRuling')}
          </Banner>
        ) : null}
        {awaitsReview === true ? (
          <Banner icon={{ name: 'clock' }} tone="warning">
            {t('admin.money.caseAmount.feeAwaitsReview')}
          </Banner>
        ) : null}
      </section>
    ) : null;
  }
  const awaited = amount.egpAwaited === true;
  // An amount that rests on an order whose pounds are not recorded carries 0 (FR-813).
  const pounds = (value: number) =>
    awaited && value === 0
      ? t('admin.money.caseAmount.awaited')
      : formatPounds(piasters(value), locale);
  const both = (own: MoneyAmount | undefined, value: number) =>
    formatMoneyAndPounds(own, pounds(value), locale);
  const excusable = excusableOf(amount);
  const excusedLive = 'excusedLive' in amount && amount.excusedLive === true;
  const payoutsHref = `/payouts?teacher=${teacherUserId}`;
  const parts = partsOf(amount, {
    pounds,
    both,
    money: (own) => formatMoney(own, locale),
  }).map((part) => ({
    label: t(part.label),
    value: part.value,
  }));
  return (
    <section className="section" aria-label={t('admin.money.caseAmount.title')}>
      <h2 className="group-label">{t('admin.money.caseAmount.title')}</h2>
      <p className="text-callout">{t(causeOf(amount))}</p>
      {afterClose ? (
        <Banner icon={{ name: 'scale' }} tone="info">
          {/* DEC-91: there, what was refunded may be the administration's own decision. */}
          {amount.cause === 'student_fault_close'
            ? t('admin.money.caseAmount.afterCloseFault')
            : t('admin.money.caseAmount.afterClose')}
        </Banner>
      ) : null}
      {awaitsRuling === true ? (
        <Banner icon={{ name: 'scale' }} tone="warning">
          {t('admin.money.caseAmount.awaitsRuling')}
        </Banner>
      ) : null}
      {awaitsReview === true ? (
        <Banner icon={{ name: 'clock' }} tone="warning">
          {t('admin.money.caseAmount.awaitsReview')}
        </Banner>
      ) : null}
      <KeyValue
        items={[
          ...parts,
          {
            label: t('admin.money.caseAmount.refundedSoFar'),
            value: refundedOf(amount, both, formatPounds(piasters(0), locale)),
          },
        ]}
      />
      {awaited ? (
        <Banner icon={{ name: 'clock' }} tone="warning">
          <span className="stack gap-1">
            <span>{t('admin.money.caseAmount.awaitedNote')}</span>
            <TextLink
              label={t('admin.money.caseAmount.awaitedLink')}
              href={paymentsHref}
              onPress={() => void navigate(paymentsHref)}
            />
          </span>
        </Banner>
      ) : null}
      {amount.cause === 'student_fault_close' ? (
        <p className="text-caption tone-muted">{t('admin.money.caseAmount.decisionNote')}</p>
      ) : null}
      <p className="text-caption tone-muted">{t('admin.money.caseAmount.note')}</p>
      {excusable === undefined ? null : (
        <span className="stack gap-2">
          <ExcusableLines figures={excusable} />
          <span className="row">
            <Button
              label={t('admin.money.payouts.excuse.action')}
              variant="secondary"
              onPress={() => onExcuse(excusable)}
            />
          </span>
        </span>
      )}
      {excusedLive ? (
        <span className="stack gap-1">
          <p className="text-callout">{t('admin.money.payouts.excuse.liveHere')}</p>
          <span className="row">
            <TextLink
              label={t('admin.money.payouts.userLink')}
              href={payoutsHref}
              icon={{ name: 'chevron-right' }}
              onPress={() => void navigate(payoutsHref)}
            />
          </span>
        </span>
      ) : null}
    </section>
  );
}
