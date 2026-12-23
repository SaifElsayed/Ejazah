// T053 (FR-400, FR-401, `AdminPayments`): one gateway order beside the table. The header names the
// order, its student, package and teacher, and its status; then the amounts as the gateway reported
// them (a dash for one not reported, a paid order included), the gateway's references, the
// enrollment's package, status and progress, every paid order of the enrollment when it has more
// than one (a compensation case covers each, the note under T052), and the order's history as a
// timeline. The footer says no money moves here.
// 006:T065 (FR-813, FR-817): an order in another currency names its charge, the instalment fee in it,
// the refund in both currencies and the administration's addition apart; its pounds, while they are not
// recorded, are said to be awaited, and their record and its correction are the panel's one write
// (`ReceivedSection`).
// B42, T047 (R-323 GAP-8): the enrollment's holds, oldest first as the server answered them, each
// placed and expiring, then released with its reason, a release with none read «not recorded», or
// not released.
// 006:T018 (the follow-up carried from T014, option (d)): an automatic order with no Paymob number
// arrives with an empty reference; the header, the references and the paid orders show «—» with a
// line saying why (refused before it was sent, or Paymob gave none).
// 006:T021 (B-P4; admin-surface.md `payments.monitor`): what the order pays for, its month (an
// instalment's), whether it is an automatic charge of a saved card, and why an automatic one failed,
// in the panel's own section (`orderTerms`, the list's four columns too); a dash where it has none.
// 003:T135 (FR-358 as amended): the enrollment's package is named by its track, «إجازة برواية …» when
// it names an ijazah of the list (`summary.riwaya`), never by its subject; R3 integration, item 5: the
// naming is the panel's shared `usePackageName` (`_shared/package-name.ts`), which the gender
// correction's lines draw too.
import { piasters } from '@ijazah/money';

import {
  Badge,
  Banner,
  KeyValue,
  Panel,
  Skeleton,
  type StatusTone,
  Timeline,
} from '../../design/components';
import { type MessageKey, useLocale, useT } from '../../i18n';
import { errorMessageKey } from '../../lib/error-message';
import { dayMonth, dayMonthYear, formatMoney, formatPounds, timeOfDay } from '../../lib/format';
import { panelTimeZone } from '../../lib/zone';
import { usePackageName } from '../_shared';
import { countryName } from '../pricing/words';
import { amountOrDash, HOLD_RELEASE_REASONS, orderHistory } from './history';
import { type PaymentDetail, type PaymentStatus, usePayment } from './queries';
import { chargeText, foreignCharge, poundsText, refundedText, shownText } from './received';
import { ReceivedSection } from './ReceivedSection';

/**
 * 006:T021 (the owner's review of B-P4 part (A), 2026-11-25, Reading 1 changed): an order's amount as
 * the gateway reported it, in pounds, for another page's sentence (the programme's assessment fee);
 * L7-5: with whether the read failed and what reads it again, so the page says so; 006:T065: in the student's currency first, where
 * that is another. Read here, through the monitor's audited
 * `payments.get`, because the gateway's amounts are named only in this folder (R-MONEY-6).
 */
export function usePaidAmountText(paymentId: string): {
  readonly text: string | undefined;
  readonly failed: boolean;
  readonly retry: () => void;
} {
  const locale = useLocale();
  const t = useT();
  const read = usePayment(paymentId);
  return {
    text: read.data === undefined ? undefined : chargeText(read.data, locale, t),
    failed: read.isError && !read.isFetching,
    retry: () => void read.refetch(),
  };
}

/** Each status's word and tone, as the table and the panel draw it. */
export const PAYMENT_STATUS: Readonly<
  Record<PaymentStatus, { readonly label: MessageKey; readonly tone: StatusTone }>
> = {
  created: { label: 'admin.status.payment.created', tone: 'neutral' },
  paid: { label: 'admin.status.payment.paid', tone: 'success' },
  failed: { label: 'admin.status.payment.failed', tone: 'danger' },
  expired: { label: 'admin.status.payment.expired', tone: 'warning' },
  refunded: { label: 'admin.status.payment.refunded', tone: 'neutral' },
};

type EnrollmentStatus = NonNullable<PaymentDetail['enrollment']>['status'];

/** 006:T021: an order's four programme terms, as T018 answers them (absent on none). */
interface OrderTermsOf {
  readonly kind?: 'package' | 'assessment' | 'rest_in_full' | 'instalment';
  readonly instalmentMonth?: number;
  readonly automatic?: boolean;
  readonly declineKind?: 'soft' | 'hard';
}

const ORDER_KIND: Readonly<Record<NonNullable<OrderTermsOf['kind']>, MessageKey>> = {
  package: 'admin.payments.terms.kind.package',
  assessment: 'admin.payments.terms.kind.assessment',
  rest_in_full: 'admin.payments.terms.kind.restInFull',
  instalment: 'admin.payments.terms.kind.instalment',
};

/** 006:T021: an order's kind, month, automatic and decline kind in words, a dash for one absent. */
export function orderTerms(
  order: OrderTermsOf,
  t: (key: MessageKey, values?: Record<string, string | number>) => string,
): {
  readonly kind: string;
  readonly month: string;
  readonly automatic: string;
  readonly declineKind: string;
} {
  const dash = t('admin.payments.dash');
  return {
    kind: order.kind === undefined ? dash : t(ORDER_KIND[order.kind]),
    month:
      order.instalmentMonth === undefined
        ? dash
        : t('admin.payments.terms.month', { month: order.instalmentMonth }),
    automatic:
      order.automatic === undefined
        ? dash
        : t(order.automatic ? 'admin.common.yes' : 'admin.common.no'),
    declineKind:
      order.declineKind === undefined
        ? dash
        : t(
            order.declineKind === 'soft'
              ? 'admin.payments.terms.declineSoft'
              : 'admin.payments.terms.declineHard',
          ),
  };
}

/** 006:T018 (option (d)): an order's Paymob number, or «—» and the line saying it has none. */
export function OrderReference({ value }: { readonly value: string }) {
  const t = useT();
  if (value !== '') return <bdi>{value}</bdi>;
  return (
    <span className="stack">
      <span>{t('admin.payments.dash')}</span>
      <span className="text-caption tone-muted">{t('admin.payments.noOrderNo')}</span>
    </span>
  );
}

const ENROLLMENT_STATUS: Readonly<
  Record<EnrollmentStatus, { readonly label: MessageKey; readonly tone: StatusTone }>
> = {
  pending_payment: { label: 'admin.status.enrollment.pendingPayment', tone: 'warning' },
  confirmed: { label: 'admin.status.enrollment.confirmed', tone: 'success' },
  completed: { label: 'admin.status.enrollment.completed', tone: 'neutral' },
  terminated_no_show: { label: 'admin.status.enrollment.terminatedNoShow', tone: 'danger' },
  cancelled: { label: 'admin.status.enrollment.cancelled', tone: 'danger' },
};

export function PaymentPanel({ paymentId }: { readonly paymentId: string }) {
  const t = useT();
  const read = usePayment(paymentId);
  const loadFailure = errorMessageKey(read.error, 'admin.common.loadError.text');
  if (read.data !== undefined) return <PaymentDetailPanel detail={read.data} />;
  if (read.isError) {
    return (
      <Banner icon={{ name: 'alert-circle' }} tone="danger">
        {t(loadFailure.key, loadFailure.values)}
      </Banner>
    );
  }
  return <Skeleton shape="block" />;
}

/**
 * 006:T051 (SRS DEC-145): the automatic renewal's consent as the student gave it, its two ticks, each
 * with its text's version and its full date (it is read long after); on an automatic charge, which
 * records none, the order it was given on.
 */
function ConsentSection({
  consent,
  paymentId,
}: {
  readonly consent: NonNullable<PaymentDetail['consent']>;
  readonly paymentId: string;
}) {
  const t = useT();
  const locale = useLocale();
  const zone = panelTimeZone();
  const tick = ({
    textVersion,
    at,
  }: {
    readonly textVersion?: string | undefined;
    readonly at: string;
  }) => (
    <span className="stack">
      <span>
        {textVersion === undefined
          ? t('admin.payments.detail.consent.noVersion')
          : t('admin.payments.detail.consent.version', { version: textVersion })}
      </span>
      <span className="text-caption tone-muted">
        {t('admin.common.dateTime', {
          date: dayMonthYear(at, locale, zone),
          time: timeOfDay(at, locale, zone),
        })}
      </span>
    </span>
  );
  return (
    <section className="section">
      <h2 className="group-label">{t('admin.payments.detail.consent.title')}</h2>
      {/* The one consent of before named no amount and no second item. */}
      {consent.terms === undefined ? null : (
        <p className="text-caption tone-muted">{t('admin.payments.detail.consent.note')}</p>
      )}
      <KeyValue
        items={[
          {
            label: t('admin.payments.detail.consent.autoRenew'),
            value: tick(consent.autoRenew),
          },
          {
            label: t('admin.payments.detail.consent.terms'),
            value:
              consent.terms === undefined
                ? t('admin.payments.detail.consent.none')
                : tick(consent.terms),
          },
        ]}
      />
      {consent.paymentId === paymentId ? null : (
        <p className="text-callout">
          {t('admin.payments.detail.consent.givenOn', { order: consent.gatewayOrderId })}
        </p>
      )}
    </section>
  );
}

function PaymentDetailPanel({ detail }: { readonly detail: PaymentDetail }) {
  const t = useT();
  const locale = useLocale();
  const zone = panelTimeZone();
  const { enrollment } = detail;
  const nameOf = usePackageName();
  const packageName = enrollment === undefined ? '' : nameOf(enrollment.summary);
  const status = PAYMENT_STATUS[detail.status];
  const terms = orderTerms(detail, t);
  const charged = shownText(detail, locale, t) ?? foreignCharge(detail, locale);
  const { instalmentFee } = detail;
  const at = (value: string) =>
    t('admin.common.dateTime', {
      date: dayMonth(value, locale, zone),
      time: timeOfDay(value, locale, zone),
    });
  return (
    <Panel
      header={
        <span className="stack grow">
          <strong className="text-title-3">
            <OrderReference value={detail.gatewayOrderId} />
          </strong>
          {enrollment === undefined ? (
            <bdi className="text-caption tone-muted">{detail.student.displayName}</bdi>
          ) : (
            <span className="text-caption tone-muted">
              {t('admin.payments.detail.subtitle', {
                student: detail.student.displayName,
                package: packageName,
                sessions: t('admin.common.sessions', { count: enrollment.summary.sessionCount }),
                teacher: enrollment.teacher.displayName,
              })}
            </span>
          )}
          <span className="self-start">
            <Badge label={t(status.label)} tone={status.tone} />
          </span>
        </span>
      }
      note={t('admin.payments.detail.footer')}
    >
      <section className="section">
        <h2 className="group-label">{t('admin.payments.detail.amountsTitle')}</h2>
        <KeyValue
          columns={3}
          items={[
            ...(detail.country === undefined
              ? []
              : [
                  {
                    label: t('admin.payments.detail.country'),
                    value: countryName(detail.country, t),
                  },
                ]),
            ...(charged === undefined
              ? []
              : [{ label: t('admin.payments.detail.charged'), value: charged }]),
            ...(instalmentFee === undefined || instalmentFee.amount_minor === 0
              ? []
              : [
                  {
                    label: t('admin.payments.detail.instalmentFee'),
                    value: formatMoney(instalmentFee, locale),
                  },
                ]),
            {
              label: t('admin.payments.detail.gross'),
              value: poundsText(detail, locale, t),
            },
            {
              label: t('admin.payments.detail.gatewayFee'),
              value: amountOrDash(
                detail.gatewayFee_piasters === undefined
                  ? undefined
                  : piasters(detail.gatewayFee_piasters),
                locale,
                t,
              ),
            },
            {
              label: t('admin.payments.detail.netToTeacher'),
              value: amountOrDash(
                detail.net_piasters === undefined ? undefined : piasters(detail.net_piasters),
                locale,
                t,
              ),
            },
            // 003:T104 (ADR 0025 D1): the teacher's share kept on the order, with its rate; no line
            // for an order created before the commission, which keeps neither.
            ...(detail.teacherShare_piasters === undefined ||
            detail.teacherShareRatePercent === undefined
              ? []
              : [
                  {
                    label: t('admin.payments.detail.teacherShare'),
                    value: t('admin.payments.teacherShare', {
                      amount: formatPounds(piasters(detail.teacherShare_piasters), locale),
                      percent: detail.teacherShareRatePercent,
                    }),
                  },
                ]),
            ...(detail.teacherAddition_piasters === undefined
              ? []
              : [
                  {
                    label: t('admin.payments.detail.addition'),
                    value: formatPounds(piasters(detail.teacherAddition_piasters), locale),
                  },
                ]),
            // 003:T102 (DEC-82): the refunded total; a dash while nothing is refunded.
            {
              label: t('admin.payments.detail.refundedTotal'),
              value: refundedText(detail, locale, t),
            },
          ]}
        />
        {/* 003:T102 (Q-2 (a)'s safety net): a refund the gateway flagged with no amount. */}
        {detail.refundReportedAt === undefined ? null : (
          <Banner icon={{ name: 'info' }} tone="info">
            {t('admin.payments.detail.refundReported')}
          </Banner>
        )}
      </section>
      <ReceivedSection detail={detail} />
      {detail.kind === undefined ? null : (
        <section className="section">
          <h2 className="group-label">{t('admin.payments.detail.termsTitle')}</h2>
          <KeyValue
            items={[
              { label: t('admin.payments.columns.kind'), value: terms.kind },
              { label: t('admin.payments.columns.month'), value: terms.month },
              { label: t('admin.payments.columns.automatic'), value: terms.automatic },
              { label: t('admin.payments.columns.declineKind'), value: terms.declineKind },
            ]}
          />
        </section>
      )}
      {detail.consent === undefined ? null : (
        <ConsentSection consent={detail.consent} paymentId={detail.paymentId} />
      )}
      <section className="section">
        <h2 className="group-label">{t('admin.payments.detail.referencesTitle')}</h2>
        <KeyValue
          items={[
            {
              label: t('admin.payments.detail.orderNo'),
              value: <OrderReference value={detail.gatewayOrderId} />,
            },
            {
              label: t('admin.payments.detail.transactionNo'),
              value:
                detail.gatewayTransactionId === undefined ? (
                  t('admin.payments.dash')
                ) : (
                  <bdi>{detail.gatewayTransactionId}</bdi>
                ),
            },
          ]}
        />
      </section>
      {enrollment === undefined ? null : (
        <section className="section">
          <h2 className="group-label">
            {t('admin.payments.detail.enrollment', {
              package: packageName,
              sessions: t('admin.common.sessions', { count: enrollment.summary.sessionCount }),
            })}
          </h2>
          <span className="row wrap gap-2">
            <Badge
              label={t(ENROLLMENT_STATUS[enrollment.status].label)}
              tone={ENROLLMENT_STATUS[enrollment.status].tone}
            />
            <span className="text-callout">
              {t('admin.common.progress', { done: enrollment.completed, total: enrollment.total })}
            </span>
          </span>
        </section>
      )}
      {enrollment === undefined ? null : (
        <section className="section" aria-label={t('admin.payments.detail.holdsTitle')}>
          <h2 className="group-label">{t('admin.payments.detail.holdsTitle')}</h2>
          {enrollment.holds.length === 0 ? (
            <p className="text-callout tone-muted">{t('admin.payments.detail.holdsEmpty')}</p>
          ) : (
            <ul className="stack gap-2">
              {enrollment.holds.map((hold) => (
                <li key={hold.holdId} className="stack text-callout">
                  <span>
                    {t('admin.payments.detail.holdPlaced', {
                      placed: at(hold.placedAt),
                      expires: at(hold.expiresAt),
                    })}
                  </span>
                  <span className="text-caption tone-muted">
                    {hold.releasedAt === undefined
                      ? t('admin.payments.detail.holdNotReleased')
                      : t('admin.payments.detail.holdReleased', {
                          released: at(hold.releasedAt),
                          reason:
                            hold.releaseReason === undefined
                              ? t('admin.payments.detail.holdReasonNotRecorded')
                              : t(HOLD_RELEASE_REASONS[hold.releaseReason]),
                        })}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      {detail.paidOrders.length > 1 ? (
        <section className="section">
          <h2 className="group-label">{t('admin.payments.detail.paidOrdersTitle')}</h2>
          <p className="text-caption tone-muted">{t('admin.payments.detail.paidOrdersNote')}</p>
          <ul className="stack gap-2">
            {detail.paidOrders.map((order) => (
              <li key={order.paymentId} className="row gap-2 text-callout">
                <OrderReference value={order.gatewayOrderId} />
                <Badge
                  label={t(PAYMENT_STATUS[order.status].label)}
                  tone={PAYMENT_STATUS[order.status].tone}
                />
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <section className="section" aria-label={t('admin.payments.detail.a11yEvents')}>
        <h2 className="group-label">{t('admin.payments.detail.eventsTitle')}</h2>
        <Timeline items={orderHistory(detail, t, locale, zone)} />
      </section>
    </Panel>
  );
}
