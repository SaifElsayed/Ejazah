// 006:T065 (FR-810, FR-814; R-TIME-6): a discount as its form holds it, and the terms the server takes
// of it, or nothing while a field is missing or refused. An end is a local day and time in the form's
// zone, sent as they are typed: no instant is computed here. A replacement opens on the discount it
// replaces, its start only while it has not started (else the new one starts when it is confirmed) and
// its end only while that is still to come, so a dated discount never becomes permanent unseen.
import {
  type DiscountBearer,
  DISCOUNT_ADDITION_MAX_PIASTERS,
  DISCOUNT_SUBSCRIPTIONS_MAX,
  type DiscountItem,
  type DiscountTerms,
} from '@ijazah/contracts/admin';
import { piasters, piastersOfPoundsText, poundsText, toPlainNumber } from '@ijazah/money';

import { calendarDateOfDayField, dayFieldOf } from '../../lib/day-field';
import { todayIn } from '../../lib/zone';
import { wallClockOf } from '../outages/wall-clock';

/** The longest explanation the contract takes, in each language. */
export const EXPLANATION_MAX_LENGTH = 300;
const PERCENT_MAX = 100;

export interface DiscountDraft {
  readonly percent: string;
  readonly bearer: DiscountBearer;
  readonly maxSubscriptions: string;
  /** In pounds, as it is typed. */
  readonly maxAddition: string;
  readonly startsLater: boolean;
  readonly startDay: string;
  readonly startTime: string;
  readonly ends: boolean;
  readonly endDay: string;
  readonly endTime: string;
  readonly explained: boolean;
  readonly explanationAr: string;
  readonly explanationEn: string;
  readonly enabled: boolean;
}

export const NEW_DISCOUNT: DiscountDraft = {
  percent: '',
  bearer: 'teacher_and_platform',
  maxSubscriptions: '',
  maxAddition: '',
  startsLater: false,
  startDay: '',
  startTime: '',
  ends: false,
  endDay: '',
  endTime: '',
  explained: false,
  explanationAr: '',
  explanationEn: '',
  enabled: false,
};

/** An instant as the form's day and time fields hold it in `zone`. */
function wallClockFields(instant: Date, zone: string): { day: string; time: string } {
  return {
    day: dayFieldOf(todayIn(zone, instant)),
    time: new Intl.DateTimeFormat('en-GB-u-nu-latn', {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone: zone,
    }).format(instant),
  };
}

/** The form opened on the discount it replaces. */
export function draftOfDiscount(item: DiscountItem, zone: string, now: Date): DiscountDraft {
  const starts = new Date(item.startsAt);
  const ends = item.endsAt === null ? null : new Date(item.endsAt);
  const start = starts > now ? wallClockFields(starts, zone) : undefined;
  const end = ends !== null && ends > now ? wallClockFields(ends, zone) : undefined;
  return {
    percent: String(item.percent),
    bearer: item.bearer,
    maxSubscriptions: item.limits === null ? '' : String(item.limits.maxSubscriptions),
    maxAddition: item.limits === null ? '' : poundsText(piasters(item.limits.maxAddition_piasters)),
    startsLater: start !== undefined,
    startDay: start?.day ?? '',
    startTime: start?.time ?? '',
    ends: end !== undefined,
    endDay: end?.day ?? '',
    endTime: end?.time ?? '',
    explained: item.explanation !== null,
    explanationAr: item.explanation?.ar ?? '',
    explanationEn: item.explanation?.en ?? '',
    enabled: item.enabled,
  };
}

/** A whole number from 1 to `max`, or undefined. */
function wholeTo(typed: string, max: number): number | undefined {
  const text = typed.trim();
  if (!/^\d+$/.test(text)) return undefined;
  const value = Number(text);
  return value >= 1 && value <= max ? value : undefined;
}

export const percentOf = (draft: DiscountDraft) => wholeTo(draft.percent, PERCENT_MAX);

export const subscriptionsOf = (draft: DiscountDraft) =>
  wholeTo(draft.maxSubscriptions, DISCOUNT_SUBSCRIPTIONS_MAX);

/** The most for one subscription, in whole piasters, above zero and within the contract's most. */
export function additionOf(draft: DiscountDraft): number | undefined {
  const typed_piasters = piastersOfPoundsText(draft.maxAddition.trim());
  if (typed_piasters === null) return undefined;
  const value = toPlainNumber(typed_piasters);
  return value >= 1 && value <= DISCOUNT_ADDITION_MAX_PIASTERS ? value : undefined;
}

/** An explanation as the contract takes it, or undefined while it is missing or too long. */
function explanationOf(typed: string): string | undefined {
  const text = typed.trim();
  return text === '' || text.length > EXPLANATION_MAX_LENGTH ? undefined : text;
}

function wallClock(day: string, time: string) {
  const localDate = calendarDateOfDayField(day);
  const localTime = wallClockOf(time);
  return localDate === undefined || localTime === undefined ? undefined : { localDate, localTime };
}

/** The terms the form says, without the product the server asks back; undefined while not whole. */
export function termsOf(draft: DiscountDraft, timezone: string): DiscountTerms | undefined {
  const percent = percentOf(draft);
  const start = wallClock(draft.startDay, draft.startTime);
  const end = wallClock(draft.endDay, draft.endTime);
  const ar = explanationOf(draft.explanationAr);
  const en = explanationOf(draft.explanationEn);
  if (
    percent === undefined ||
    (draft.startsLater && start === undefined) ||
    (draft.ends && end === undefined) ||
    (draft.explained && (ar === undefined || en === undefined))
  ) {
    return undefined;
  }
  const every = {
    percent,
    timezone,
    enabled: draft.enabled,
    ...(draft.startsLater && start !== undefined ? { start } : {}),
    ...(draft.ends && end !== undefined ? { end } : {}),
    ...(draft.explained && ar !== undefined && en !== undefined ? { explanation: { ar, en } } : {}),
  };
  if (draft.bearer === 'teacher_and_platform') return { bearer: draft.bearer, ...every };
  const maxSubscriptions = subscriptionsOf(draft);
  const maxAddition_piasters = additionOf(draft);
  return maxSubscriptions === undefined || maxAddition_piasters === undefined
    ? undefined
    : { bearer: draft.bearer, ...every, maxSubscriptions, maxAddition_piasters };
}
