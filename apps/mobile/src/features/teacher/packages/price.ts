// T021 (FR-311, R-MONEY-1): the package editor's two typed numbers. The price is typed in pounds,
// with at most two decimals, and sent in whole piasters (the price's only conversion, done on the
// typed digits so no float ever holds an amount); the count is a whole number of one to 52. The
// digits and decimal mark an Arabic keyboard types are read as the Western ones. 006:T002 (B-P1
// Q-B1 (a)): the pounds' reading and writing are `packages/money`'s (`piastersOfPoundsText`,
// `poundsText`), shared with the panel; the price's «above zero» stays here. 006:T058 (FR-804, ADR
// 0031): a programme package's price is typed in dollars and sent in whole US cents, the same way, and
// what it brings the teacher in pounds is computed by `packages/money` at the rates served.
import {
  MAX_PACKAGE_PRICE_USD_CENTS,
  MAX_PROGRAMME_SESSION_COUNT,
  MAX_SESSION_COUNT,
} from '@ijazah/contracts';
import {
  discounted,
  listPrice,
  type Piasters,
  piasters,
  piastersOfPoundsText,
  poundsText,
  type RateE8,
  teacherShare,
  toPlainNumber,
  type UsdCents,
  usdCentsOfText,
  usdText,
} from '@ijazah/money';

const WHOLE = /^\d+$/;

/** `text` with Arabic-Indic and Persian digits as Western ones and «٫» as the decimal point. */
function western(text: string): string {
  return text
    .trim()
    .replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (digit) => String(digit.charCodeAt(0) - 0x06f0))
    .replace('٫', '.');
}

/** The price typed in pounds as piasters, or null while it is not a price above zero. */
export function piastersOfPounds(text: string): Piasters | null {
  const amount_piasters = piastersOfPoundsText(text);
  return amount_piasters !== null && toPlainNumber(amount_piasters) > 0 ? amount_piasters : null;
}

/** A price as the editor shows it to be edited: «1200», «1200.50», no grouping. */
export function poundsOf(amount_piasters: Piasters): string {
  return poundsText(amount_piasters);
}

/**
 * 006:T058: the price typed in dollars as US cents, or null while it is not a price above zero, or is
 * past the most a session may cost.
 */
export function usdCentsOfDollars(text: string): UsdCents | null {
  const amount_usd_cents = usdCentsOfText(text);
  return amount_usd_cents !== null && amount_usd_cents > 0 && !isPastMostDollars(text)
    ? amount_usd_cents
    : null;
}

/** Whether the price typed in dollars is past the most a session may cost (PR #176 r1 Minor 6). */
export function isPastMostDollars(text: string): boolean {
  return (usdCentsOfText(text) ?? 0) > MAX_PACKAGE_PRICE_USD_CENTS;
}

/** A price in dollars as the editor shows it to be edited, and a card: «5», «5.50». */
export function dollarsOf(amount_usd_cents: UsdCents): string {
  return usdText(amount_usd_cents);
}

/**
 * 006:T058 (FR-804): what a session at this price brings the teacher in pounds, about: his share of
 * what a student in Egypt, or one in a country of `discountPercent`, pays at the pound's rate.
 */
export function expectedShare(
  price_usd_cents: UsdCents,
  terms: {
    readonly egpRate: RateE8;
    readonly sharePercent: number;
    readonly discountPercent?: number;
  },
): Piasters {
  const paid = discounted(
    listPrice(price_usd_cents, 'EGP', terms.egpRate),
    terms.discountPercent ?? 0,
  );
  return teacherShare(piasters(paid.amount_minor), terms.sharePercent);
}

/** The whole number typed, or null while it is not one of one to `max`. */
function wholeCountOf(text: string, max: number): number | null {
  const typed = western(text);
  if (!WHOLE.test(typed)) return null;
  const count = Number(typed);
  return count >= 1 && count <= max ? count : null;
}

/** The count typed, or null while it is not a whole number of one to 52 (FR-311). */
export function sessionCountOf(text: string): number | null {
  return wholeCountOf(text, MAX_SESSION_COUNT);
}

/**
 * 006:T020 (FR-705, R-506): the offer's count typed, or null while it is not a whole number of one to
 * `MAX_PROGRAMME_SESSION_COUNT` (200).
 */
export function offerCountOf(text: string): number | null {
  return wholeCountOf(text, MAX_PROGRAMME_SESSION_COUNT);
}
