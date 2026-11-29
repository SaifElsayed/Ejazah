// T043 of specs/004-sessions (FR-463 to FR-466, FR-495; R-MOBILE-12; R-320): what the student's
// remedy panel offers, read from `sessions.get`'s `remedy` and nothing else, so the panel only
// draws. The proposal is accepted while the remedy is open (`awaiting_choice`, `proposed`, or
// `counter_proposed`, which withdraws the pending counter); a counter-proposal is offered while
// none is pending; never a refund (T111 of specs/003-booking, DEC-84: a make-up only, whatever
// `canChooseRefund` says). Every one of them is decided again by the server (`sessions.remedy.*`'s
// refusals), the windows being the server's. A settled or frozen remedy says where it stands; a
// status the parties never see (`lapsed`) draws nothing. The lists' `remedyStatus` is a row's line
// (FR-495).
//
// 003:T133 of specs/003-booking (SRS DEC-111, FR-MAKEUP-3 as amended; B-MK's conflict check §2.5):
// a remedy placed on the teacher's make-up times (`placement = 'makeup_times'`) lists their
// occurrences for the student to book one at once, with no proposal to accept and no counter-proposal
// (the server refuses both, `REMEDY_NOT_OPEN`); a `proposal` remedy is today's. A `held` remedy (T131:
// its make-up withdrawn by the teacher's dispute) says it waits for the ruling. An occurrence the
// student cannot book is faded with why: the student's own time there, with another teacher or not,
// or another make-up's.
//
// PR #164 r1 Minor 3: while the session is `disputed`, the server refuses every pick, accept and
// counter of its open remedy (`REMEDY_NOT_OPEN`), so an open remedy says it waits for the ruling and
// offers nothing; the picker, which reads the options, is not drawn.
import type { ListedSession, MakeupOption, RemedyView, SessionsGetOutput } from '@ijazah/contracts';

import type { BadgeProps } from '../../../design/primitives';
import type { MessageKey } from '../../../i18n';

type Status = RemedyView['status'];
type SessionStatus = SessionsGetOutput['status'];

/** What the panel draws for a remedy the student sees. */
export interface StudentRemedyShown {
  /** What the remedy is waiting for, or where it stands. */
  readonly text: MessageKey;
  /** The proposal, the choice window's close and any pending counter are drawn. */
  readonly open: boolean;
  readonly counterPending: boolean;
  readonly canAccept: boolean;
  readonly canCounter: boolean;
  /** 003:T133: the remedy is placed on the teacher's make-up times, whose occurrences are listed. */
  readonly picksMakeupTime: boolean;
}

const OPEN: ReadonlySet<Status> = new Set(['awaiting_choice', 'proposed', 'counter_proposed']);

/** The words of a remedy that is no longer open. */
const CLOSED: Readonly<Partial<Record<Status, MessageKey>>> = {
  frozen: 'student.remedy.frozen',
  booked: 'student.remedy.booked',
  refund_case: 'student.remedy.refundCase',
  held: 'student.makeupTimes.held',
};

const NOTHING_OFFERED = {
  open: false,
  counterPending: false,
  canAccept: false,
  canCounter: false,
  picksMakeupTime: false,
} as const;

/** The panel for `remedy` on a session in `sessionStatus`, or undefined for a status never seen. */
export function studentRemedyShown(
  remedy: RemedyView,
  sessionStatus: SessionStatus,
): StudentRemedyShown | undefined {
  if (!OPEN.has(remedy.status)) {
    const text = CLOSED[remedy.status];
    return text === undefined ? undefined : { text, ...NOTHING_OFFERED };
  }
  if (sessionStatus === 'disputed') {
    return { text: 'student.makeupTimes.waitingRuling', ...NOTHING_OFFERED };
  }
  if (remedy.placement === 'makeup_times') {
    return {
      text: 'student.makeupTimes.text',
      ...NOTHING_OFFERED,
      open: true,
      picksMakeupTime: true,
    };
  }
  const counterPending = remedy.status === 'counter_proposed' && remedy.counter !== undefined;
  return {
    text: counterPending ? 'student.remedy.text.counter' : 'student.remedy.text.proposed',
    open: true,
    counterPending,
    canAccept: remedy.proposal !== undefined,
    canCounter: remedy.status !== 'counter_proposed' && remedy.counter === undefined,
    picksMakeupTime: false,
  };
}

type ListedRemedyStatus = NonNullable<ListedSession['remedyStatus']>;

interface RowLine {
  readonly key: MessageKey;
  readonly tone: BadgeProps['tone'];
}

/** A session row's remedy line in the student's words: warning while the student is to act. */
const ROW: Readonly<Partial<Record<ListedRemedyStatus, RowLine>>> = {
  awaiting_choice: { key: 'student.remedy.row.awaitingChoice', tone: 'warning' },
  proposed: { key: 'student.remedy.row.proposed', tone: 'warning' },
  counter_proposed: { key: 'student.remedy.row.counterProposed', tone: 'neutral' },
  frozen: { key: 'student.remedy.row.frozen', tone: 'neutral' },
  booked: { key: 'student.remedy.row.booked', tone: 'success' },
  refund_case: { key: 'student.remedy.row.refundCase', tone: 'neutral' },
  held: { key: 'student.remedy.row.held', tone: 'neutral' },
};

/** The row's line for the lists' `remedyStatus`; none without one, nor for a status never shown. */
export function remedyRowKey(status: ListedSession['remedyStatus']): RowLine | undefined {
  return status === undefined ? undefined : ROW[status];
}

/** 003:T133: whether the student may book `option`; a faded one is never pressed nor sent. */
export function isPickable(option: MakeupOption): boolean {
  return option.state === 'free';
}

/** 003:T133: why `option` is faded, or undefined for a free one. */
export function makeupOptionHint(option: MakeupOption): MessageKey | undefined {
  if (option.state === 'free') return undefined;
  if (option.state === 'taken') return 'student.makeupTimes.hint.taken';
  return option.withOtherTeacher === true
    ? 'student.makeupTimes.hint.busyWithOtherTeacher'
    : 'student.makeupTimes.hint.busy';
}
