// 006:T021 (FR-727; SRS DEC-112, DEC-113; admin-surface.md `programmes.*`): what `/programmes` says,
// each by what the server answered. The queue's tabs are the contract's filters but `refusal`, which
// no item uses since SRS DEC-112 (the value stays in the contract, R-API-9). A programme's state, an
// item's kind and status, and each kind's decisions as `programmes.decide` takes them (`ALLOWED`,
// `programme-requests.service.ts`): a `stop` approve or decline; a `no_offer` or `pay_blocked`
// approve or extend; a `charge_unknown` approve or extend only, with no «confirm paid» (a payment is
// confirmed only by the gateway, R-HONEST-1, ADR 0026). Each decision with its effects, one line
// each. A refused decision or reopen by its cause (`CONFLICT` with one of the contract's refusals),
// 006:T079 (SRS DEC-183): a `no_offer` item says who raised it (the student's report, or the days with
// neither), whether the offer may still come, and that closing it gives the paid fee back.
// `NOT_FOUND`, and `RATE_LIMITED` with when to try again through T058's `errorMessageKey`, which
// keeps the generic words for any other failure.
import type {
  FreeOffersAllowanceRefusal,
  ProgrammeRenewalNotOpened,
  ProgrammeRequestItem,
  ProgrammesDecideRefusal,
  ProgrammesDecision,
  ProgrammesNotesHideRefusal,
  ProgrammesQueueFilter,
  ProgrammesReopenRefusal,
} from '@ijazah/contracts/admin';

import type { StatusTone } from '../../design/components';
import { formattingTag, type Locale, type MessageKey, type useT } from '../../i18n';
import { errorCodeOf, errorDetailsOf } from '../../lib/client';
import { type ErrorMessage, errorMessageKey } from '../../lib/error-message';
import type { ProgrammeDetail } from './queries';

type Translate = ReturnType<typeof useT>;
type State = ProgrammeDetail['state'];
type Kind = ProgrammeRequestItem['kind'];
type RequestStatus = ProgrammeRequestItem['status'];
type FreeReturnReason = NonNullable<ProgrammeDetail['freeReturn']>['reason'];

/** The queue's tabs, in the task's order; no `refusal` tab (SRS DEC-112). */
export const QUEUE_TABS: readonly {
  readonly filter: ProgrammesQueueFilter;
  readonly label: MessageKey;
  readonly explain: MessageKey;
}[] = [
  {
    filter: 'paused',
    label: 'admin.programme.tabs.paused',
    explain: 'admin.programme.explain.paused',
  },
  { filter: 'stop', label: 'admin.programme.tabs.stop', explain: 'admin.programme.explain.stop' },
  {
    filter: 'no_offer',
    label: 'admin.programme.tabs.noOffer',
    explain: 'admin.programme.explain.noOffer',
  },
  {
    filter: 'pay_blocked',
    label: 'admin.programme.tabs.payBlocked',
    explain: 'admin.programme.explain.payBlocked',
  },
  {
    filter: 'charge_unknown',
    label: 'admin.programme.tabs.chargeUnknown',
    explain: 'admin.programme.explain.chargeUnknown',
  },
];

export const PROGRAMME_STATE: Readonly<
  Record<State, { readonly label: MessageKey; readonly tone: StatusTone }>
> = {
  awaiting_offer: { label: 'admin.programme.state.awaitingOffer', tone: 'warning' },
  offered: { label: 'admin.programme.state.offered', tone: 'warning' },
  active: { label: 'admin.programme.state.active', tone: 'success' },
  paused: { label: 'admin.programme.state.paused', tone: 'danger' },
  closed: { label: 'admin.programme.state.closed', tone: 'neutral' },
};

export const REQUEST_KIND: Readonly<Record<Kind, MessageKey>> = {
  stop: 'admin.programme.kind.stop',
  refusal: 'admin.programme.kind.refusal',
  no_offer: 'admin.programme.kind.noOffer',
  pay_blocked: 'admin.programme.kind.payBlocked',
  charge_unknown: 'admin.programme.kind.chargeUnknown',
};

export const REQUEST_STATUS: Readonly<
  Record<RequestStatus, { readonly label: MessageKey; readonly tone: StatusTone }>
> = {
  open: { label: 'admin.programme.requestStatus.open', tone: 'warning' },
  approved: { label: 'admin.programme.requestStatus.approved', tone: 'success' },
  declined: { label: 'admin.programme.requestStatus.declined', tone: 'neutral' },
  withdrawn: { label: 'admin.programme.requestStatus.withdrawn', tone: 'neutral' },
  extended: { label: 'admin.programme.requestStatus.extended', tone: 'neutral' },
};

const WHY_OPENED: Readonly<Record<Exclude<Kind, 'no_offer'>, readonly MessageKey[]>> = {
  stop: ['admin.programme.why.stop'],
  refusal: [],
  pay_blocked: ['admin.programme.why.payBlocked'],
  charge_unknown: ['admin.programme.why.chargeUnknown'],
};

/** Why an open item opened, in its own words; a `no_offer` one also whether the offer may still come. */
export function whyOpened(request: ProgrammeRequestItem): readonly MessageKey[] {
  if (request.kind !== 'no_offer') return WHY_OPENED[request.kind];
  if (request.assessmentDisputed === true) return ['admin.programme.why.noOfferDisputed'];
  if (request.assessmentUnderReview === true) return ['admin.programme.why.noOfferUnderReview'];
  if (request.assessmentHeld === false) return ['admin.programme.why.noOfferNotHeld'];
  return [
    request.reportedAt === undefined
      ? 'admin.programme.why.noOffer'
      : 'admin.programme.why.noOfferReported',
    ...(request.offerStillOpen === undefined
      ? []
      : [
          request.offerStillOpen
            ? ('admin.programme.why.offerStillOpen' as const)
            : ('admin.programme.why.offerTimeOver' as const),
        ]),
  ];
}

/** The setting whose hours an extension gives (admin-surface.md `programmes.decide`). */
export type ExtendSetting = 'programme_offer_hours' | 'programme_pay_rest_hours';

/** One decision a kind takes: its button, its effects, the extension's setting. */
export interface KindDecision {
  readonly decision: ProgrammesDecision;
  readonly label: MessageKey;
  readonly effects: readonly MessageKey[];
  /** An extension's hours, read from this setting and said in its effect's `{window}`. */
  readonly window?: ExtendSetting;
  /** A line said beside the decision (the owner's, on a `charge_unknown` extension). */
  readonly beside?: MessageKey;
}

/**
 * The decisions each kind takes, as the server's `ALLOWED` holds them; none on `refusal`. What an
 * approval does to the assessment's fee is `decisionsOf`'s (006:T072).
 */
export const KIND_DECISIONS: Readonly<Record<Kind, readonly KindDecision[]>> = {
  stop: [
    {
      decision: 'approve',
      label: 'admin.programme.decision.stop.approve',
      effects: [
        'admin.programme.effects.stop.approve.close',
        'admin.programme.effects.stop.approve.card',
        'admin.programme.effects.stop.approve.share',
      ],
    },
    {
      decision: 'decline',
      label: 'admin.programme.decision.stop.decline',
      effects: ['admin.programme.effects.stop.decline.stays'],
    },
  ],
  refusal: [],
  no_offer: [
    {
      decision: 'approve',
      label: 'admin.programme.decision.noOffer.approve',
      effects: [
        'admin.programme.effects.noOffer.approve.close',
        'admin.programme.effects.noOffer.approve.time',
      ],
    },
    {
      decision: 'extend',
      label: 'admin.programme.decision.noOffer.extend',
      effects: [
        'admin.programme.effects.noOffer.extend.more',
        'admin.programme.effects.noOffer.extend.time',
      ],
      window: 'programme_offer_hours',
    },
  ],
  pay_blocked: [
    {
      decision: 'approve',
      label: 'admin.programme.decision.payBlocked.approve',
      effects: ['admin.programme.effects.payBlocked.approve.lapse'],
    },
    {
      decision: 'extend',
      label: 'admin.programme.decision.payBlocked.extend',
      effects: [
        'admin.programme.effects.payBlocked.extend.more',
        'admin.programme.effects.payBlocked.extend.time',
      ],
      window: 'programme_pay_rest_hours',
    },
  ],
  charge_unknown: [
    {
      decision: 'approve',
      label: 'admin.programme.decision.chargeUnknown.approve',
      effects: [
        'admin.programme.effects.chargeUnknown.approve.expired',
        'admin.programme.effects.chargeUnknown.approve.retries',
      ],
    },
    {
      decision: 'extend',
      label: 'admin.programme.decision.chargeUnknown.extend',
      effects: ['admin.programme.effects.chargeUnknown.extend.asking'],
      beside: 'admin.programme.effects.chargeUnknown.paidInPaymob',
    },
  ],
};

/** 006:T072 (V14): what became of the assessment's fee; `none` where no assessment was taken. */
export type AssessmentFee = 'paid' | 'free' | 'refunded' | 'none';

export function feeOf({
  assessmentKind,
  orders,
}: Pick<ProgrammeDetail, 'assessmentKind' | 'orders'>): AssessmentFee {
  if (assessmentKind === 'free' || assessmentKind === 'none') return assessmentKind;
  return orders.some(({ kind, status }) => kind === 'assessment' && status === 'refunded')
    ? 'refunded'
    : 'paid';
}

const FEE_ON_CLOSE: Readonly<Record<NonNullable<ProgrammeRequestItem['feeOnClose']>, MessageKey>> =
  {
    returns: 'admin.programme.effects.fee.returns',
    asked_back: 'admin.programme.effects.fee.askedBack',
    kept: 'admin.programme.effects.fee.missed',
    awaits_ruling: 'admin.programme.effects.fee.awaitsRuling',
  };

/** What approving a refusal or a lapsed offer does to the assessment's fee; nothing without one. */
function feeEffect(
  programme: ProgrammeDetail,
  request: ProgrammeRequestItem,
): readonly MessageKey[] {
  switch (feeOf(programme)) {
    case 'free':
      return ['admin.programme.effects.fee.free'];
    case 'refunded':
      return ['admin.programme.effects.fee.refunded'];
    // 006:T080 (SRS DEC-186): booked again, it may carry an earlier assessment's fee, which stays.
    case 'none':
      return request.kind === 'no_offer' && programme.feeFromEnrollmentId !== undefined
        ? ['admin.programme.effects.fee.carried']
        : [];
    // A `pay_blocked` item's offer was sent after the assessment: the fee is the teacher's part.
    case 'paid':
      if (request.kind === 'pay_blocked') return ['admin.programme.effects.fee.held'];
      return request.feeOnClose === undefined ? [] : [FEE_ON_CLOSE[request.feeOnClose]];
  }
}

/** The decisions one open item takes, each with its effects, the fee's after what is closed. */
export function decisionsOf(
  programme: ProgrammeDetail,
  request: ProgrammeRequestItem,
): readonly KindDecision[] {
  const decisions = KIND_DECISIONS[request.kind];
  if (request.kind !== 'no_offer' && request.kind !== 'pay_blocked') return decisions;
  return decisions.map((choice) => {
    const [closes, ...rest] = choice.effects;
    return choice.decision !== 'approve' || closes === undefined
      ? choice
      : { ...choice, effects: [closes, ...feeEffect(programme, request), ...rest] };
  });
}

const DECIDE_REFUSED: Readonly<Record<ProgrammesDecideRefusal, MessageKey>> = {
  not_open: 'admin.programme.decide.refused.notOpen',
  decision_not_allowed: 'admin.programme.decide.refused.decisionNotAllowed',
  not_offered: 'admin.programme.decide.refused.notOffered',
  offer_sent: 'admin.programme.decide.refused.offerSent',
  reason_required: 'admin.programme.decide.refused.reasonRequired',
  makeup_pending: 'admin.programme.decide.refused.makeupPending',
  dispute_open: 'admin.programme.decide.refused.disputeOpen',
  sessions_pending: 'admin.programme.decide.refused.sessionsPending',
  charge_answered: 'admin.programme.decide.refused.chargeAnswered',
};

const REOPEN_REFUSED: Readonly<Record<ProgrammesReopenRefusal, MessageKey>> = {
  slot_taken: 'admin.programme.reopen.refused.slotTaken',
  party_restricted: 'admin.programme.reopen.refused.partyRestricted',
  gender_mismatch: 'admin.programme.reopen.refused.genderMismatch',
  not_stopped: 'admin.programme.reopen.refused.notStopped',
  slot_inactive: 'admin.programme.reopen.refused.slotInactive',
  time_taken: 'admin.programme.reopen.refused.timeTaken',
};

function failureBy(
  refused: Readonly<Record<string, MessageKey>>,
  notFound: MessageKey,
): (error: unknown) => ErrorMessage {
  return (error) => {
    switch (errorCodeOf(error)) {
      case 'NOT_FOUND':
        return { key: notFound };
      case 'CONFLICT': {
        const known = errorDetailsOf(error).find(({ code }) => Object.hasOwn(refused, code));
        return {
          key: known === undefined ? 'admin.shared.keyReused' : (refused[known.code] as MessageKey),
        };
      }
      default:
        return errorMessageKey(error, 'admin.dialogs.submitError');
    }
  };
}

/** The words of a refused decision. */
export const decideFailure = failureBy(DECIDE_REFUSED, 'admin.programme.decide.refused.notFound');

const reopenFailure = failureBy(REOPEN_REFUSED, 'admin.programme.reopen.refused.notFound');

// 006:T040 (owner-decisions §H 59 group 1 (a)): a weekly time the reopen refuses, named by the day
// and start its refusal carries beside the slot id; a removed time carries no row, so its line is
// said without a time.
const REOPEN_REFUSED_AT: Readonly<Partial<Record<ProgrammesReopenRefusal, MessageKey>>> = {
  slot_taken: 'admin.programme.reopen.refused.slotTakenAt',
  slot_inactive: 'admin.programme.reopen.refused.slotInactiveAt',
};

/**
 * One calendar day of each weekday, Sunday (0) to Saturday (6), at noon UTC: only its weekday's
 * name is printed, so no instant is computed (R-TIME-1).
 */
const WEEKDAYS = [
  '2026-01-04T12:00:00Z',
  '2026-01-05T12:00:00Z',
  '2026-01-06T12:00:00Z',
  '2026-01-07T12:00:00Z',
  '2026-01-08T12:00:00Z',
  '2026-01-09T12:00:00Z',
  '2026-01-10T12:00:00Z',
] as const;
/** A slot's stored local start, `HH:MM` or `HH:MM:SS`. */
const LOCAL_TIME = /^(\d{2}:\d{2})(?::\d{2})?$/;

/**
 * «الأحد 09:00», "Sunday 09:00": a weekly time's day in `locale` and its stored local start, the
 * wall clock the teacher set, printed as stored; null for a detail the panel cannot read.
 */
function weeklyTimeName(dayOfWeek: string, startTimeLocal: string, locale: Locale): string | null {
  const weekday = WEEKDAYS[Number(dayOfWeek)];
  const start = LOCAL_TIME.exec(startTimeLocal)?.[1];
  if (!/^\d$/.test(dayOfWeek) || weekday === undefined || start === undefined) return null;
  const tag = locale === 'en' ? 'en-GB-u-ca-gregory-nu-latn' : formattingTag(locale);
  const name = new Intl.DateTimeFormat(tag, { weekday: 'long', timeZone: 'UTC' }).format(
    new Date(weekday),
  );
  return `${name} ${start}`;
}

type OfferedTime = NonNullable<NonNullable<ProgrammeDetail['offer']>['times']>[number];

/**
 * 006:T048 (SRS DEC-139): one weekly time of the sent offer: «الأربعاء 16:00 · بدلًا من الثلاثاء
 * 16:00 · امتدّ 30 دقيقة», the swap and the stretch only where the offer made them.
 */
export function offerTimeText(time: OfferedTime, t: Translate, locale: Locale): string {
  const name = ({ dayOfWeek, startTimeLocal }: Pick<OfferedTime, 'dayOfWeek' | 'startTimeLocal'>) =>
    weeklyTimeName(String(dayOfWeek), startTimeLocal, locale) ?? startTimeLocal;
  return [
    name(time),
    ...(time.swappedFrom === null
      ? []
      : [t('admin.programme.detail.offerTimeSwapped', { old: name(time.swappedFrom) })]),
    ...(time.stretchedMinutes === null
      ? []
      : [
          t('admin.programme.detail.offerTimeStretched', {
            minutes: t('admin.common.minutes', { count: time.stretchedMinutes }),
          }),
        ]),
  ].join(' · ');
}

/** The words of a refused reopen in `locale`, a refused weekly time named when it can be. */
export function reopenFailureIn(locale: Locale): (error: unknown) => ErrorMessage {
  return (error) => {
    const failure = reopenFailure(error);
    if (errorCodeOf(error) !== 'CONFLICT') return failure;
    const details = errorDetailsOf(error);
    const codeAt = (path: string) => details.find((detail) => detail.path === path)?.code;
    const cause = codeAt('cause');
    const key =
      cause !== undefined && Object.hasOwn(REOPEN_REFUSED_AT, cause)
        ? REOPEN_REFUSED_AT[cause as ProgrammesReopenRefusal]
        : undefined;
    const day = codeAt('dayOfWeek');
    const start = codeAt('startTimeLocal');
    if (key === undefined || day === undefined || start === undefined) return failure;
    const time = weeklyTimeName(day, start, locale);
    return time === null ? failure : { key, values: { time } };
  };
}

// 006:T031 (Q-a1): a programme's assessment by its kind, a free one's return by its reason, and a
// refused correction («إعادة الفرصة المجانية», «احتسابها مجددًا») by its cause.
export const ASSESSMENT_KIND: Readonly<
  Record<NonNullable<ProgrammeDetail['assessmentKind']>, MessageKey>
> = {
  paid: 'admin.programme.assessment.kind.paid',
  free: 'admin.programme.assessment.kind.free',
  none: 'admin.programme.assessment.kind.none',
};

export const FREE_RETURN_REASON: Readonly<Record<FreeReturnReason, MessageKey>> = {
  teacher_cancelled: 'admin.programme.assessment.returnReason.teacherCancelled',
  admin_cancelled: 'admin.programme.assessment.returnReason.adminCancelled',
  teacher_absent: 'admin.programme.assessment.returnReason.teacherAbsent',
  teacher_postponed_no_time: 'admin.programme.assessment.returnReason.teacherPostponedNoTime',
  admin_returned: 'admin.programme.assessment.returnReason.adminReturned',
};

/** 003:T145 (L6-10): why an ended month's renewal has not opened. */
export const RENEWAL_NOT_OPENED: Readonly<Record<ProgrammeRenewalNotOpened, MessageKey>> = {
  switch_off: 'admin.programme.detail.renewalNotOpened.switchOff',
  late_open_passed: 'admin.programme.detail.renewalNotOpened.lateOpenPassed',
  package_inactive: 'admin.programme.detail.renewalNotOpened.packageInactive',
  payee_unverified: 'admin.programme.detail.renewalNotOpened.payeeUnverified',
  party_suspended: 'admin.programme.detail.renewalNotOpened.partySuspended',
  gender_mismatch: 'admin.programme.detail.renewalNotOpened.genderMismatch',
  time_taken: 'admin.programme.detail.renewalNotOpened.timeTaken',
};

const ALLOWANCE_REFUSED: Readonly<Record<FreeOffersAllowanceRefusal, MessageKey>> = {
  already_returned: 'admin.programme.assessment.refused.alreadyReturned',
  not_returned: 'admin.programme.assessment.refused.notReturned',
};

/** The words of a refused return or re-count. */
export const allowanceFailure = failureBy(
  ALLOWANCE_REFUSED,
  'admin.programme.assessment.refused.notFound',
);

// 006:T049 (the owner's «أ» of 2026-12-15): a refused hide of the pair's notes, or its undo.
const NOTES_REFUSED: Readonly<Record<ProgrammesNotesHideRefusal, MessageKey>> = {
  notes_changed: 'admin.programme.notes.refused.notesChanged',
  already_hidden: 'admin.programme.notes.refused.alreadyHidden',
  not_hidden: 'admin.programme.notes.refused.notHidden',
};

/** The words of a refused hide of the notes, or of a refused undo. */
export const notesFailure = failureBy(NOTES_REFUSED, 'admin.programme.notes.refused.notFound');
