// 006:T021 (FR-706a, FR-706b, FR-709, FR-725 to FR-727; SRS DEC-112, DEC-113; B-P4's conflict check
// Q-1 (a) amended, Q-8 (b); admin-surface.md `programmes.get`): one programme beside the queue, as
// `programmes.get` answers it. The header names its two parties and its state. Then its terms: the
// offer's and the payment's deadlines, the offer (count, length, total, the teacher's words), how
// the rest is paid, the months paid of the count, the next month due, the pause and the close, and
// whether a card is saved (a yes or no, never a card detail, SC-707). Its orders by kind, each with
// its month, how it was paid, its decline, its status and its link to the monitor (the amounts are
// the monitor's). Its items with their reasons: the teacher's on a stop, the one recorded at the
// decision on a `no_offer` item (FR-727). An open item says why it opened, a `pay_blocked` one
// whether the payout account is verified now (the queue's row, when the page was opened from it),
// and each decision it takes with what it does (`decisionsOf`; an extension's hours read from its
// setting, or the setting named when they cannot be read). Where the assessment was not held (an
// open `no_offer` item's, or a closed programme's with no `assessment` release): the fee unreleased,
// the fee the student's, the fee's order, and the button that opens a compensation case for the
// student, the party locked (Q-8 (b)); 006:T079 (SRS DEC-183): closing the request with no offer opens
// the fee's refund case by itself. 006:T072 (V14):
// that is a paid assessment; a free one's chance is to be returned, said on an open `no_offer` item
// only (a closed free programme never has a release, so the flag proves nothing there), and a
// refunded one says so with its order, neither with a case. The owner's
// review of part (A) (2026-11-25, Reading 1 changed): the fee's amount, read from the assessment's
// order through the monitor's audited `payments.get` (`usePaidAmountText`, the monitor's, where
// the gateway's amounts are named, R-MONEY-6), «رسوم جلسة التقييم 500.00 ج.م من حق الطالب»; when that
// read fails, the fee's name and its link alone. A programme
// an approved stop closed can be reopened (FR-727), with a mandatory reason.
// 006:T031 (Q-a1): the assessment's kind, allowance, postponements and «did not happen» request,
// with a free one's return and re-count (`AssessmentSection`).
// 006:T047 (R4; FR-754, FR-802): when the month's renewal opened and when its weekly time was given
// back, both automatic; each undone where it is today (the renewal's cancel, the time offered again).
// 003:T145 (batch A1, L6-10): and, where it did not open, why, as the server works it out at the read.
// 006:T048 (R4; SRS DEC-139; FR-799, FR-800): the offer's weekly times under its terms, the minutes a
// time was stretched by and the time it was swapped from.
import { piasters } from '@ijazah/money';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import {
  Badge,
  Banner,
  Button,
  KeyValue,
  Panel,
  Skeleton,
  TextLink,
} from '../../design/components';
import { type MessageKey, useLocale, useT } from '../../i18n';
import { UserText } from '../../i18n/UserText';
import { errorMessageKey } from '../../lib/error-message';
import { dayMonthYear, formatPounds, timeOfDay } from '../../lib/format';
import { panelTimeZone } from '../../lib/zone';
import { ManualCaseDialog } from '../_shared';
import { DecisionDialog } from '../gender/DecisionDialog';
import { orderTerms, PAYMENT_STATUS, usePaidAmountText } from '../payments/PaymentPanel';
import { labelKey } from '../settings/words';
import { AssessmentSection } from './AssessmentSection';
import { DecideDialog } from './DecideDialog';
import { NotesSection } from './NotesSection';
import {
  type ProgrammeDetail,
  type ProgrammeQueueRow,
  type ProgrammeRequest,
  useExtendHours,
  useProgramme,
  useProgrammeActions,
} from './queries';
import {
  decisionsOf,
  type ExtendSetting,
  feeOf,
  KIND_DECISIONS,
  type KindDecision,
  PROGRAMME_STATE,
  RENEWAL_NOT_OPENED,
  REQUEST_KIND,
  REQUEST_STATUS,
  offerTimeText,
  reopenFailureIn,
  whyOpened,
} from './words';

export interface ProgrammePanelProps {
  readonly enrollmentId: string;
  /** The queue's row of this programme, when the page was opened from it. */
  readonly queued?: ProgrammeQueueRow;
}

export function ProgrammePanel({ enrollmentId, queued }: ProgrammePanelProps) {
  const t = useT();
  const read = useProgramme(enrollmentId);
  if (read.data !== undefined) {
    return <ProgrammeRecord programme={read.data} {...(queued === undefined ? {} : { queued })} />;
  }
  if (read.isError) {
    const failure = errorMessageKey(read.error, 'admin.common.loadError.text');
    return (
      <Banner icon={{ name: 'alert-circle' }} tone="danger">
        {t(failure.key, failure.values)}
      </Banner>
    );
  }
  return <Skeleton shape="block" />;
}

interface Deciding {
  readonly request: ProgrammeRequest;
  readonly choice: KindDecision;
}

function ProgrammeRecord({
  programme,
  queued,
}: {
  readonly programme: ProgrammeDetail;
  readonly queued?: ProgrammeQueueRow;
}) {
  const t = useT();
  const locale = useLocale();
  const zone = panelTimeZone();
  const actions = useProgrammeActions();
  const [deciding, setDeciding] = useState<Deciding | null>(null);
  const [reopening, setReopening] = useState(false);
  const [compensating, setCompensating] = useState(false);
  const open = programme.requests.filter((request) => request.status === 'open');
  const hours = useExtendHours(
    open.some((request) => KIND_DECISIONS[request.kind].some((one) => one.window !== undefined)),
  );
  const state = PROGRAMME_STATE[programme.state];
  const at = (value: string) =>
    t('admin.common.dateTime', {
      date: dayMonthYear(value, locale, zone),
      time: timeOfDay(value, locale, zone),
    });
  const windowOf = (setting: ExtendSetting) => {
    const value = hours[setting];
    return value === undefined
      ? t('admin.programme.effects.windowOfSetting', { setting: t(labelKey(setting)) })
      : t('admin.programme.effects.window', { hours: value });
  };
  const openNotHeld = open.some(
    (request) => request.kind === 'no_offer' && request.assessmentHeld === false,
  );
  const notHeld = programme.assessmentHeld === false || openNotHeld;
  // 006:T079 (SRS DEC-183): while a missing offer waits for the decision, its own line says what becomes
  // of the fee; a case is opened by hand only where the close would give the fee back, and on a closed
  // programme only where none is open on it.
  const openNoOffer = open.find((request) => request.kind === 'no_offer');
  const feeCaseOpen = programme.feeCaseOpen === true;
  const feeGoesBack =
    openNoOffer === undefined ? !feeCaseOpen : openNoOffer.feeOnClose === 'returns';
  const fee = feeOf(programme);
  const assessmentOrder = programme.orders.find(
    (order) => order.kind === 'assessment' && (fee !== 'refunded' || order.status === 'refunded'),
  );
  const stoppedByItsStop =
    programme.state === 'closed' &&
    programme.requests.some((request) => request.kind === 'stop' && request.status === 'approved');
  const monthsValue =
    programme.monthCount === null
      ? String(programme.monthsPaid)
      : t('admin.programme.detail.monthsOf', {
          paid: programme.monthsPaid,
          count: programme.monthCount,
        });
  const planValue =
    programme.plan === null
      ? t('admin.programme.detail.planNone')
      : t(
          programme.plan === 'in_full'
            ? 'admin.programme.detail.planInFull'
            : 'admin.programme.detail.planMonthly',
        );
  const dated = (label: MessageKey, value: string | null) =>
    value === null ? [] : [{ label: t(label), value: at(value) }];

  return (
    <>
      <Panel
        header={
          <span className="stack grow">
            <strong className="text-title-3">
              <UserText>{programme.student.displayName}</UserText>
            </strong>
            <span className="text-caption tone-muted">
              {t('admin.programme.row.teacher', { name: programme.teacher.displayName })}
            </span>
            <span className="self-start">
              <Badge label={t(state.label)} tone={state.tone} />
            </span>
          </span>
        }
      >
        <section className="section">
          <KeyValue
            columns={2}
            items={[
              ...dated('admin.programme.detail.offerDueAt', programme.offerDueAt),
              ...dated('admin.programme.detail.payBy', programme.payBy),
              { label: t('admin.programme.detail.plan'), value: planValue },
              { label: t('admin.programme.detail.months'), value: monthsValue },
              ...dated('admin.programme.detail.nextDueAt', programme.nextDueAt),
              ...dated('admin.programme.detail.pausedAt', programme.pausedAt),
              ...dated('admin.programme.detail.closedAt', programme.closedAt),
              ...dated('admin.programme.detail.renewalOpenedAt', programme.renewalOpenedAt ?? null),
              ...(programme.renewalNotOpened == null
                ? []
                : [
                    {
                      label: t('admin.programme.detail.renewalNotOpened.label'),
                      value: t(RENEWAL_NOT_OPENED[programme.renewalNotOpened]),
                    },
                  ]),
              ...dated(
                'admin.programme.detail.weeklyTimeReleasedAt',
                programme.weeklyTimeReleasedAt ?? null,
              ),
              {
                label: t('admin.programme.detail.cardSaved'),
                value: t(programme.cardSaved ? 'admin.common.yes' : 'admin.common.no'),
              },
            ]}
          />
        </section>
        {programme.offer === null ? null : (
          <section className="section">
            <h2 className="group-label">{t('admin.programme.detail.offer')}</h2>
            <p className="text-callout">
              {t('admin.programme.detail.offerTerms', {
                sessions: t('admin.common.sessions', { count: programme.offer.sessionCount }),
                minutes: t('admin.common.minutes', { count: programme.offer.durationMinutes }),
                total: formatPounds(piasters(programme.offer.total_piasters), locale),
              })}
            </p>
            {programme.offer.times === undefined || programme.offer.times.length === 0 ? null : (
              <ul
                className="stack gap-1 text-callout"
                aria-label={t('admin.programme.detail.offerTimes')}
              >
                {programme.offer.times.map((time) => (
                  <li key={time.slotId}>{offerTimeText(time, t, locale)}</li>
                ))}
              </ul>
            )}
            <KeyValue
              items={[
                // 006:T046 (SRS DEC-128; FR-795): the one notes field the teacher wrote.
                {
                  label: t('admin.programme.detail.offerNotes'),
                  value: <UserText>{programme.offer.assessmentNotes}</UserText>,
                },
              ]}
            />
          </section>
        )}
        <NotesSection programme={programme} />
        <AssessmentSection programme={programme} />
        {programme.assessmentDisputed === true ? (
          <section className="section">
            <Banner icon={{ name: 'scale' }} tone="info">
              {t('admin.programme.compensation.disputed')}
            </Banner>
          </section>
        ) : null}
        {fee === 'free' && openNotHeld && (programme.freeReturn ?? null) === null ? (
          <section className="section">
            <Banner icon={{ name: 'triangle-alert' }} tone="warning">
              {t('admin.programme.compensation.notHeldFree')}
            </Banner>
          </section>
        ) : null}
        {fee === 'refunded' && notHeld ? (
          <section className="section">
            <Banner icon={{ name: 'info' }} tone="info">
              {t('admin.programme.compensation.notHeldRefunded')}
            </Banner>
            {assessmentOrder === undefined ? null : <OrderLink order={assessmentOrder} />}
          </section>
        ) : null}
        {fee === 'paid' && notHeld ? (
          <section className="section">
            <Banner icon={{ name: 'triangle-alert' }} tone="warning">
              {t('admin.programme.compensation.notHeld')}
            </Banner>
            {assessmentOrder === undefined ? null : (
              <AssessmentFee paymentId={assessmentOrder.paymentId} isStudents={feeGoesBack} />
            )}
            {feeGoesBack ? (
              <p className="text-callout">{t('admin.programme.compensation.feeIsStudents')}</p>
            ) : null}
            {feeCaseOpen ? (
              <p className="text-callout">{t('admin.programme.effects.fee.askedBack')}</p>
            ) : null}
            <span className="row wrap gap-2">
              {assessmentOrder === undefined ? null : <OrderLink order={assessmentOrder} />}
              {feeGoesBack ? (
                <Button
                  label={t('admin.programme.compensation.open')}
                  icon={{ name: 'scale' }}
                  variant="secondary"
                  onPress={() => setCompensating(true)}
                />
              ) : null}
            </span>
          </section>
        ) : null}
        <section className="section">
          <h2 className="group-label">{t('admin.programme.detail.requestsTitle')}</h2>
          {programme.requests.length === 0 ? (
            <p className="text-callout tone-muted">{t('admin.programme.detail.requestsEmpty')}</p>
          ) : (
            <ul className="stack gap-4">
              {programme.requests.map((request) => (
                <RequestItem
                  key={request.requestId}
                  request={request}
                  decisions={request.status === 'open' ? decisionsOf(programme, request) : []}
                  at={at}
                  payeeVerifiedNow={
                    queued?.request?.requestId === request.requestId
                      ? queued.payeeVerifiedNow
                      : null
                  }
                  windowOf={windowOf}
                  onDecide={(choice) => setDeciding({ request, choice })}
                />
              ))}
            </ul>
          )}
        </section>
        {stoppedByItsStop ? (
          <section className="section">
            <p className="text-callout">{t('admin.programme.reopen.explain')}</p>
            <span className="row wrap gap-2">
              <Button
                label={t('admin.programme.reopen.action')}
                icon={{ name: 'rotate-ccw' }}
                variant="secondary"
                onPress={() => setReopening(true)}
              />
            </span>
          </section>
        ) : null}
        <section className="section">
          <h2 className="group-label">{t('admin.programme.detail.ordersTitle')}</h2>
          <p className="text-caption tone-muted">{t('admin.programme.detail.ordersNote')}</p>
          {programme.orders.length === 0 ? (
            <p className="text-callout tone-muted">{t('admin.programme.detail.ordersEmpty')}</p>
          ) : (
            <ul className="stack gap-2">
              {programme.orders.map((order) => {
                const terms = orderTerms(order, t);
                return (
                  <li key={order.paymentId} className="stack text-callout">
                    <span className="row wrap gap-2">
                      <strong className="text-medium">{terms.kind}</strong>
                      {order.instalmentMonth === undefined ? null : <span>{terms.month}</span>}
                      <Badge
                        label={t(PAYMENT_STATUS[order.status].label)}
                        tone={PAYMENT_STATUS[order.status].tone}
                      />
                      {order.declineKind === undefined ? null : (
                        <span className="text-caption">{terms.declineKind}</span>
                      )}
                    </span>
                    <span className="row wrap gap-2 text-caption tone-muted">
                      {order.automatic ? (
                        <Badge label={t('admin.payments.columns.automatic')} tone="neutral" />
                      ) : null}
                      <span>{at(order.createdAt)}</span>
                      <OrderLink order={order} />
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </Panel>
      {deciding === null ? null : (
        <DecideDialog
          requestId={deciding.request.requestId}
          choice={deciding.choice}
          needsReason={deciding.request.kind === 'no_offer'}
          window={
            deciding.choice.window === undefined ? undefined : windowOf(deciding.choice.window)
          }
          onClose={() => setDeciding(null)}
        />
      )}
      {reopening ? (
        <DecisionDialog
          title={t('admin.programme.reopen.title')}
          icon="rotate-ccw"
          tone="primary"
          effects={[
            t('admin.programme.reopen.effects.paused'),
            t('admin.programme.reopen.effects.time'),
          ]}
          reasonLabel={t('admin.programme.reopen.reasonLabel')}
          confirm={t('admin.programme.reopen.confirm')}
          run={(reason, _extra, key) => actions.reopen(programme.enrollmentId, reason, key)}
          failureOf={reopenFailureIn(locale)}
          onClose={() => setReopening(false)}
        />
      ) : null}
      {compensating ? (
        <ManualCaseDialog
          enrollmentId={programme.enrollmentId}
          party="student"
          onClose={() => setCompensating(false)}
        />
      ) : null}
    </>
  );
}

/** A link to one order in the monitor. */
function OrderLink({ order }: { readonly order: ProgrammeDetail['orders'][number] }) {
  const t = useT();
  const navigate = useNavigate();
  const href = `/payments?payment=${order.paymentId}`;
  return (
    <TextLink
      label={t('admin.common.action.openInPayments')}
      href={href}
      onPress={() => void navigate(href)}
    />
  );
}

/** The assessment fee's amount, as its order holds it; L7-5: a line while it is read, and the words and a
 *  retry when the read fails. */
/** The assessment's fee as paid; `isStudents`, and that it is the student's, only where it goes back. */
function AssessmentFee({
  paymentId,
  isStudents,
}: {
  readonly paymentId: string;
  readonly isStudents: boolean;
}) {
  const t = useT();
  const { text: amount, failed, retry } = usePaidAmountText(paymentId);
  if (amount !== undefined) {
    return (
      <p className="text-callout text-medium">
        {t(
          isStudents
            ? 'admin.programme.compensation.feeAmount'
            : 'admin.programme.compensation.feeAmountAlone',
          { amount },
        )}
      </p>
    );
  }
  if (!failed) {
    return (
      <p className="text-callout tone-muted">{t('admin.programme.compensation.feeLoading')}</p>
    );
  }
  return (
    <>
      <Banner icon={{ name: 'alert-circle' }} tone="danger">
        {t('admin.programme.compensation.feeFailed')}
      </Banner>
      <span className="self-start">
        <Button label={t('admin.common.action.retry')} variant="secondary" onPress={retry} />
      </span>
    </>
  );
}

function RequestItem({
  request,
  decisions,
  at,
  payeeVerifiedNow,
  windowOf,
  onDecide,
}: {
  readonly request: ProgrammeRequest;
  /** What it takes while open; none once decided. */
  readonly decisions: readonly KindDecision[];
  readonly at: (value: string) => string;
  readonly payeeVerifiedNow: boolean | null;
  readonly windowOf: (setting: ExtendSetting) => string;
  readonly onDecide: (choice: KindDecision) => void;
}) {
  const t = useT();
  const status = REQUEST_STATUS[request.status];
  const isOpen = request.status === 'open';
  const reasonLabel: MessageKey | null =
    request.kind === 'stop'
      ? 'admin.programme.detail.stopReason'
      : request.kind === 'no_offer'
        ? 'admin.programme.detail.noOfferReason'
        : null;
  return (
    <li className="stack gap-2">
      <span className="row wrap gap-2">
        <strong className="text-medium">{t(REQUEST_KIND[request.kind])}</strong>
        <Badge label={t(status.label)} tone={status.tone} />
      </span>
      <span className="row wrap gap-2 text-caption tone-muted">
        <span>{t('admin.programme.row.openedAt', { date: at(request.createdAt) })}</span>
        {request.reportedAt === undefined ? null : (
          <span>{t('admin.programme.row.reportedAt', { date: at(request.reportedAt) })}</span>
        )}
        {request.decidedAt === undefined ? null : (
          <span>{t('admin.programme.detail.decidedAt', { date: at(request.decidedAt) })}</span>
        )}
      </span>
      {reasonLabel === null || request.reason === undefined ? null : (
        <KeyValue
          items={[{ label: t(reasonLabel), value: <UserText>{request.reason}</UserText> }]}
        />
      )}
      {(isOpen ? whyOpened(request) : []).map((why) => (
        <p key={why} className="text-callout">
          {t(why)}
        </p>
      ))}
      {isOpen && request.kind === 'pay_blocked' && payeeVerifiedNow !== null ? (
        <p className="text-callout">
          {t(
            payeeVerifiedNow
              ? 'admin.programme.payeeNow.verified'
              : 'admin.programme.payeeNow.unverified',
          )}
        </p>
      ) : null}
      {decisions.length === 0 ? null : (
        <section className="section" aria-label={t('admin.programme.detail.decisionsTitle')}>
          <h3 className="group-label">{t('admin.programme.detail.decisionsTitle')}</h3>
          {decisions.map((choice) => {
            const window = choice.window === undefined ? undefined : windowOf(choice.window);
            return (
              <div key={choice.decision} className="stack gap-1">
                <span className="self-start">
                  <Button
                    label={t(choice.label)}
                    variant={choice.decision === 'approve' ? 'primary' : 'secondary'}
                    onPress={() => onDecide(choice)}
                  />
                </span>
                {choice.effects.map((effect) => (
                  <span key={effect} className="text-caption">
                    {t(effect, window === undefined ? undefined : { window })}
                  </span>
                ))}
                {choice.beside === undefined ? null : (
                  <span className="text-caption text-medium">{t(choice.beside)}</span>
                )}
              </div>
            );
          })}
        </section>
      )}
    </li>
  );
}
