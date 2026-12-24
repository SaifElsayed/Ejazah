// 005:T024 (B49; FR-624; R-410; the note under T024, Q-S1 (a)): what the settings page says of a
// setting, from what `settings.list` answers. A key's label is `admin.settings.keys.<key>` and a
// group's `admin.settings.groups.<group>`, both checked for every registry key and group, in both
// languages, by `tests/admin-i18n/settings-labels.spec.ts`. The groups come in the contract's order
// (`settingGroup`, the registry's `SettingGroup`). A value is drawn with its unit: a list item by item,
// a rate limit as its count and its window, a length of time in days, hours and minutes whatever unit it
// is stored in (002:T291), a key no row holds as not set. A bound as the registry states it (its
// minimum included or not, its maximum where one stands). A change is written in the setting's own
// shape (`draftOf`, `parsedDraft`), and a refused one is said by its code: VALIDATION_FAILED with
// one of `settingUpdateRefusal`'s reasons in its own words, `CONFLICT` as the panel's reused-key
// words, `RATE_LIMITED` with when to try again through T058's `errorMessageKey`, which keeps the
// generic words for any other failure. 006:T002 (B-P1 Q-6, Q-B1 (a); the owner's «تظهر جنيه فقط»):
// an amount of the unit `piasters` is drawn, bounded, opened and typed in pounds only, at most two
// decimals, through `formatPounds` and `packages/money`'s `poundsText` and `piastersOfPoundsText`,
// and sent in whole piasters; no word names a piaster. 006:T054 (DEC-148): an amount of the unit
// `usd_cents` the same in dollars, through `usdText` and `usdCentsOfText`, sent in whole cents.
import {
  type AdminSetting,
  SETTING_PAIR_KEYS,
  settingGroup,
  settingPairRefusal,
  type SettingPairRefusal,
  settingPairWarning,
  type SettingPairWarning,
  settingUpdateRefusal,
} from '@ijazah/contracts/admin';
import {
  isPiasters,
  isUsdCents,
  piasters,
  piastersOfPoundsText,
  poundsText,
  toPlainNumber,
  usdCents,
  usdCentsOfText,
  usdText,
} from '@ijazah/money';

import { formattingTag, type Locale, type MessageKey, type MessageValues } from '../../i18n';
import { errorCodeOf, errorDetailsOf } from '../../lib/client';
import { type ErrorMessage, errorMessageKey } from '../../lib/error-message';
import { formatDollars, formatPounds } from '../../lib/format';
import { APPLIES } from './applies';

type Group = AdminSetting['group'];
type Unit = AdminSetting['unit'];
type Bounds = AdminSetting['bounds'];
type Bound = Extract<Bounds, { shape: 'number' }>['value'];
type SettingValue = AdminSetting['value'];
type Refusal = (typeof settingUpdateRefusal.options)[number];
type Translate = (key: MessageKey, values?: MessageValues) => string;

/** 002:T220: when a change of `key` applies, and what it reaches; null for a key the panel lacks. */
export function appliesWords(
  key: string,
): { readonly when: MessageKey; readonly note?: MessageKey } | null {
  const applies = APPLIES[key];
  if (applies === undefined) return null;
  const when: MessageKey = `admin.settings.applies.${applies.when}`;
  return applies.note === undefined
    ? { when }
    : { when, note: `admin.settings.applies.notes.${applies.note}` };
}

/**
 * 006:T031 (B-FA; the conflict check's §2.5 and §2.8): the settings whose 0 is «no limit», a free
 * assessment's days between two and its daily cap per track; their change dialog draws the 0 as a
 * check beside the number.
 */
export const NO_LIMIT_KEYS: ReadonlySet<string> = new Set([
  'free_assessment_every_days_recitation',
  'free_assessment_every_days_ijazah',
  'free_assessment_daily_cap_recitation',
  'free_assessment_daily_cap_ijazah',
]);

// 006:T033 (B-FA; FR-763) and T034 (FR-764; the owner's redesign of 2026-12-01: «زر بيوقف انشاء
// باقات مسار تسميع جديدة عند فتحه وزر بيوقف انشاء باقات اجازة جديدة عند فتحه»; «لا مينفعش يفتحها»):
// the top switches' words. A switch is on at 1 (its value, or else its default). What each act does,
// one line each, as the server does it: a track's creation switch off refuses a teacher's new package
// in the track and the reactivation of his own stopped one (`package_creation_off`), while the active
// packages stay shown and bookable and running enrollments go on; on lets both again; the turn-on
// retires nothing. bookAgain's turn-off hides the button and refuses (`feature_off`), a booking made
// before staying payable. A switch with no lines here says the generic «applies at once».
export type SwitchAct = 'on' | 'off';

/** Whether a switch is on: 1, its value or else its default. */
export function switchIsOn(setting: Pick<AdminSetting, 'value' | 'default'>): boolean {
  return (setting.value ?? setting.default) === 1;
}

export const SWITCH_EFFECTS: Readonly<
  Record<string, Readonly<Record<SwitchAct, readonly MessageKey[]>>>
> = {
  // 002:T250 (SRS DEC-165): off hides every booking button and refuses a new booking (`feature_off`);
  // what is booked goes on.
  new_bookings_enabled: {
    on: ['admin.settings.switch.effects.newBookingsShow'],
    off: [
      'admin.settings.switch.effects.newBookingsHide',
      'admin.settings.switch.effects.newBookingsKept',
    ],
  },
  // 002:T284 (SRS DEC-188): on, the next sign-in of an account ends its other sessions; nobody is
  // signed out by the switch itself, and off brings back no session it ended. 002:T285 (SRS DEC-190): a
  // device whose app is open is asked first.
  one_device_enabled: {
    on: [
      'admin.settings.switch.effects.oneDeviceStart',
      'admin.settings.switch.effects.oneDeviceAsked',
      'admin.settings.switch.effects.oneDeviceNobodyNow',
    ],
    off: ['admin.settings.switch.effects.oneDeviceStop'],
  },
  programme_enabled: {
    on: ['admin.settings.switch.effects.ijazahOn'],
    off: ['admin.settings.switch.effects.ijazahOff', 'admin.settings.switch.effects.keptActive'],
  },
  recitation_programme_enabled: {
    on: ['admin.settings.switch.effects.recitationOn'],
    off: [
      'admin.settings.switch.effects.recitationOff',
      'admin.settings.switch.effects.keptActive',
    ],
  },
  book_again_enabled: {
    on: ['admin.settings.switch.effects.bookAgainShow'],
    off: [
      'admin.settings.switch.effects.bookAgainHide',
      'admin.settings.switch.effects.bookAgainKept',
    ],
  },
  // 006:T046 (B-MW; FR-793; the owner's A3, §I 50): the ijazah track's own bookAgain switch.
  ijazah_book_again_enabled: {
    on: ['admin.settings.switch.effects.ijazahBookAgainShow'],
    off: [
      'admin.settings.switch.effects.ijazahBookAgainHide',
      'admin.settings.switch.effects.bookAgainKept',
    ],
  },
  // R3 004:T094 (SRS DEC-137; FR-518; Q-E5): off hides «حظر» and refuses a new block
  // (`feature_off`), a standing block kept until lifted; on shows «حظر» again.
  chat_block_enabled: {
    on: ['admin.settings.switch.effects.chatBlockShow'],
    off: [
      'admin.settings.switch.effects.chatBlockHide',
      'admin.settings.switch.effects.chatBlockKept',
    ],
  },
  // 006:T048 (R4; SRS DEC-139; FR-799; the owner's answer of 2026-12-15): off refuses a longer lesson
  // in an offer and a time shorter than the sessions in a change of times; what was sent stays.
  offer_stretch_enabled: {
    on: ['admin.settings.switch.effects.offerStretchStart'],
    off: [
      'admin.settings.switch.effects.offerStretchStop',
      'admin.settings.switch.effects.offerStretchKept',
    ],
  },
  // 005:T029 (SRS DEC-142; FR-632): off hides the bell and the page and refuses their reads
  // (`feature_off`), notifications still recorded and sent to the phone; on shows both again.
  notification_centre_enabled: {
    on: ['admin.settings.switch.effects.notificationCentreShow'],
    off: [
      'admin.settings.switch.effects.notificationCentreHide',
      'admin.settings.switch.effects.notificationCentreKept',
    ],
  },
};

/** The groups in the page's order: the contract's. */
export const GROUP_ORDER: readonly Group[] = settingGroup.options;

export const GROUP_LABEL: Readonly<Record<Group, MessageKey>> = {
  booking: 'admin.settings.groups.booking',
  sessions: 'admin.settings.groups.sessions',
  notifications: 'admin.settings.groups.notifications',
  general: 'admin.settings.groups.general',
  accounts: 'admin.settings.groups.accounts',
  admin: 'admin.settings.groups.admin',
  rateLimits: 'admin.settings.groups.rateLimits',
};

/** A key's label: every registry key has one (the labels spec). */
export function labelKey(key: string): MessageKey {
  return `admin.settings.keys.${key}` as MessageKey;
}

/** A number in its unit; a rate limit's and a version's are drawn whole elsewhere. */
const UNIT: Readonly<Record<Exclude<Unit, 'rate_limit' | 'version'>, MessageKey>> = {
  percent: 'admin.settings.units.percent',
  seconds: 'admin.settings.units.seconds',
  minutes: 'admin.settings.units.minutes',
  hours: 'admin.settings.units.hours',
  days: 'admin.settings.units.days',
  weeks: 'admin.settings.units.weeks',
  count: 'admin.settings.units.count',
  bytes: 'admin.settings.units.bytes',
  piasters: 'admin.settings.units.piasters',
  usd_cents: 'admin.settings.units.usdCents',
};

/** The parts a length of time is read in, the longest first. */
const TIME_PARTS = ['days', 'hours', 'minutes', 'seconds'] as const;
type TimePart = (typeof TIME_PARTS)[number];
const SECONDS_IN: Readonly<Record<TimePart, number>> = {
  days: 86_400,
  hours: 3_600,
  minutes: 60,
  seconds: 1,
};

function isTimePart(unit: Unit): unit is TimePart {
  return (TIME_PARTS as readonly Unit[]).includes(unit);
}

/**
 * A length of time as a person says it, whatever unit the setting is stored in (002:T291): 1,440
 * minutes are a day, 120 two hours, 65 an hour and 5 minutes. Weeks stay weeks.
 */
function timeText(t: Translate, locale: Locale, unit: TimePart, value: number): string {
  let left_seconds = value * SECONDS_IN[unit];
  const said: string[] = [];
  for (const part of TIME_PARTS) {
    const whole = Math.floor(left_seconds / SECONDS_IN[part]);
    if (whole > 0) said.push(t(UNIT[part], { value: whole }));
    left_seconds -= whole * SECONDS_IN[part];
  }
  if (said.length === 0) return t(UNIT[unit], { value });
  return new Intl.ListFormat(formattingTag(locale), { type: 'conjunction' }).format(said);
}

interface RateLimit {
  readonly limit: number;
  readonly window_seconds: number;
}

function isRateLimit(value: SettingValue): value is RateLimit & SettingValue {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    typeof value['limit'] === 'number' &&
    typeof value['window_seconds'] === 'number'
  );
}

/**
 * An amount as the page draws it, or undefined where the value is none: piasters in pounds
 * (006:T002), US cents in dollars with their unit (006:T054).
 */
function amountText(t: Translate, locale: Locale, unit: Unit, value: unknown): string | undefined {
  if (typeof value !== 'number') return undefined;
  if (unit === 'piasters' && isPiasters(value)) return formatPounds(piasters(value), locale);
  if (unit === 'usd_cents' && isUsdCents(value)) {
    return formatDollars(usdCents(value), locale);
  }
  return undefined;
}

function amount(t: Translate, locale: Locale, unit: Unit, value: SettingValue): string {
  const drawn = amountText(t, locale, unit, value);
  if (drawn !== undefined) {
    return unit === 'piasters' ? t(UNIT.piasters, { value: drawn }) : drawn;
  }
  if (typeof value === 'number' && unit !== 'rate_limit' && unit !== 'version') {
    return isTimePart(unit) ? timeText(t, locale, unit, value) : t(UNIT[unit], { value });
  }
  return typeof value === 'string' ? value : JSON.stringify(value);
}

/** The value as the page draws it, with its unit. */
export function valueText(
  t: Translate,
  locale: Locale,
  { value, unit }: Pick<AdminSetting, 'value' | 'unit'>,
): string {
  if (value === null) return t('admin.settings.value.missing');
  if (isRateLimit(value)) {
    return t('admin.settings.value.rateLimit', {
      limit: value.limit,
      window: timeText(t, locale, 'seconds', value.window_seconds),
    });
  }
  if (Array.isArray(value)) {
    return new Intl.ListFormat(formattingTag(locale), { type: 'unit', style: 'short' }).format(
      value.map((each) => amount(t, locale, unit, each)),
    );
  }
  return amount(t, locale, unit, value);
}

/** A bound's number as the page writes it: an amount in its currency, a length of time in words. */
type BoundNumber = (value: number) => string | number;

/** The bound both of whose ends are numbers, or, for lengths of time, words («يومان», not «يومين»). */
type BetweenKey = 'admin.settings.bounds.between' | 'admin.settings.bounds.betweenTimes';

function boundText(
  t: Translate,
  { min, minExclusive, max }: Bound,
  written: BoundNumber,
  between: BetweenKey = 'admin.settings.bounds.between',
): string {
  if (max === null) {
    return t(minExclusive ? 'admin.settings.bounds.above' : 'admin.settings.bounds.atLeast', {
      min: written(min),
    });
  }
  return t(minExclusive ? 'admin.settings.bounds.aboveUpTo' : between, {
    min: written(min),
    max: written(max),
  });
}

/**
 * The bounds as the registry states them; an amount in its currency (006:T002, 006:T054), a length
 * of time as its value is said.
 */
export function boundsText(
  t: Translate,
  locale: Locale,
  setting: Pick<AdminSetting, 'bounds' | 'unit'>,
): string {
  const { unit } = setting;
  if (isTimePart(unit)) {
    const inWords: BoundNumber = (value) => timeText(t, locale, unit, value);
    return boundsWritten(t, setting, inWords, 'admin.settings.bounds.betweenTimes');
  }
  return boundsWritten(t, setting, (value) => amountText(t, locale, unit, value) ?? value);
}

/** What a field takes, under it: a length of time is typed as a number of the setting's own unit. */
export function typedHint(
  t: Translate,
  locale: Locale,
  setting: Pick<AdminSetting, 'bounds' | 'unit'>,
): string {
  const { unit } = setting;
  if (!isTimePart(unit)) return boundsText(t, locale, setting);
  const bounds = boundsWritten(t, setting, (value) => value);
  return `${t(`admin.dialogs.confirm.changeSetting.typedIn.${unit}`)} · ${bounds}`;
}

function boundsWritten(
  t: Translate,
  { bounds }: Pick<AdminSetting, 'bounds'>,
  written: BoundNumber,
  between?: BetweenKey,
): string {
  switch (bounds.shape) {
    case 'number':
      return boundText(t, bounds.value, written, between);
    case 'list':
      return t('admin.settings.bounds.each', {
        bound: boundText(t, bounds.each, written, between),
      });
    case 'rate_limit':
      return t('admin.settings.bounds.rateLimit', {
        limit: boundText(t, bounds.limit, written),
        window: boundText(t, bounds.windowSeconds, written),
      });
    case 'text':
      return t('admin.settings.bounds.none');
  }
}

/** What the change dialog's fields hold: one text, or a rate limit's two. */
export interface Draft {
  readonly first: string;
  readonly second: string;
}

/** The fields opened on the value now; an amount in pounds (006:T002) or in dollars (006:T054). */
export function draftOf({ value, unit }: Pick<AdminSetting, 'value' | 'unit'>): Draft {
  if (value === null) return { first: '', second: '' };
  if (typeof value === 'number') {
    if (unit === 'piasters' && isPiasters(value)) {
      return { first: poundsText(piasters(value)), second: '' };
    }
    if (unit === 'usd_cents' && isUsdCents(value)) {
      return { first: usdText(usdCents(value)), second: '' };
    }
  }
  if (isRateLimit(value)) {
    return { first: String(value.limit), second: String(value.window_seconds) };
  }
  if (Array.isArray(value)) return { first: value.map(String).join(', '), second: '' };
  return { first: String(value), second: '' };
}

const NUMBER = /^-?\d+(?:\.\d+)?$/;

function numberOf(text: string): number | undefined {
  const trimmed = text.trim();
  return NUMBER.test(trimmed) ? Number(trimmed) : undefined;
}

/** An amount typed in pounds, at most two decimals, as whole piasters; undefined otherwise. */
function piastersTyped(text: string): number | undefined {
  const typed_piasters = piastersOfPoundsText(text);
  return typed_piasters === null ? undefined : toPlainNumber(typed_piasters);
}

/** An amount typed in dollars, at most two decimals, as whole US cents; undefined otherwise. */
function centsTyped(text: string): number | undefined {
  const typed_usd_cents = usdCentsOfText(text);
  return typed_usd_cents === null ? undefined : Number(typed_usd_cents);
}

/**
 * The value the fields say, in the setting's shape, or undefined while they say none. Whether it
 * is whole and inside its bounds is the server's to judge (`settingRefusal`); an amount of
 * piasters is typed in pounds and sent in piasters (006:T002), one of US cents in dollars (006:T054).
 */
export function parsedDraft(
  { bounds, unit }: Pick<AdminSetting, 'bounds' | 'unit'>,
  { first, second }: Draft,
): SettingValue | undefined {
  switch (bounds.shape) {
    case 'number':
      if (unit === 'piasters') return piastersTyped(first);
      return unit === 'usd_cents' ? centsTyped(first) : numberOf(first);
    case 'list': {
      const each = first.split(/[,،]/).map(numberOf);
      return each.some((part) => part === undefined) ? undefined : (each as number[]);
    }
    case 'rate_limit': {
      const limit = numberOf(first);
      const windowSeconds = numberOf(second);
      return limit === undefined || windowSeconds === undefined
        ? undefined
        : { limit, window_seconds: windowSeconds };
    }
    case 'text': {
      const trimmed = first.trim();
      return trimmed === '' ? undefined : trimmed;
    }
  }
}

/** Each reason of a refused change (`settingUpdateRefusal`), in its own words. */
const REFUSED: Readonly<Record<Refusal, MessageKey>> = {
  unknown: 'admin.settings.refused.unknown',
  invalid: 'admin.settings.refused.invalid',
  out_of_bounds: 'admin.settings.refused.outOfBounds',
};

function isRefusal(code: string): code is Refusal {
  return Object.hasOwn(REFUSED, code);
}

/** 006:T033: a top switch's refused change; a wrong or missing word (`confirmation_word`) in words. */
export function switchFailure(error: unknown): ErrorMessage {
  if (
    errorCodeOf(error) === 'VALIDATION_FAILED' &&
    errorDetailsOf(error).some(({ code }) => code === 'confirmation_word')
  ) {
    return { key: 'admin.settings.refused.confirmationWord' };
  }
  return changeFailure(error, '');
}

/** 006:T038 (SRS DEC-124, FR-789): the cross-setting rule's CONFLICT detail, on `value`. */
const NEXT_MONTH_CUTOFF_REFUSAL = 'next_month_cutoff_outside_window';

/** 002:T220: what the words of two settings that contradict each other need besides the code. */
export interface Neighbours {
  /** The setting changed. */
  readonly key: string;
  /** The list as answered: the other setting's value now. */
  readonly settings: readonly Pick<AdminSetting, 'key' | 'value' | 'unit'>[];
  readonly t: Translate;
  readonly locale: Locale;
}

/** The three that ask about one setting, whatever its neighbours: their own words, not a rule's. */
type Confirmation = 'min_app_build_raise' | 'deletion_grace_policy' | 'chat_retention_policy';
type NextMonthRule = typeof NEXT_MONTH_CUTOFF_REFUSAL;

/** A rule's words: why, and the other setting with its value now, where the rule binds two. */
function pairWords(
  code: Exclude<SettingPairRefusal, NextMonthRule> | Exclude<SettingPairWarning, Confirmation>,
  words: { readonly pair: MessageKey; readonly single: MessageKey },
  { key, settings, t, locale }: Neighbours,
): ErrorMessage {
  const why = t(`admin.settings.pairs.${code}`);
  const other = settings.find(
    (setting) => setting.key !== key && SETTING_PAIR_KEYS[code].includes(setting.key),
  );
  if (other === undefined) return { key: words.single, values: { why } };
  return {
    key: words.pair,
    values: { why, other: t(labelKey(other.key)), value: valueText(t, locale, other) },
  };
}

/** 002:T220: the warnings a refused change waits on (CONFLICT on `acceptedWarnings`). */
export function warningsOf(error: unknown): SettingPairWarning[] {
  if (errorCodeOf(error) !== 'CONFLICT') return [];
  return errorDetailsOf(error).flatMap(({ path, code }) => {
    const warning = settingPairWarning.safeParse(code);
    return path === 'acceptedWarnings' && warning.success ? [warning.data] : [];
  });
}

/**
 * 002:T220: the confirmations a change of `setting` to `value` is known to ask, before it is sent: a
 * build floor raised, a term the privacy policy states changed. The server judges them all the same.
 */
export function confirmationsOf(
  setting: Pick<AdminSetting, 'key' | 'value'>,
  value: SettingValue,
): SettingPairWarning[] {
  switch (setting.key) {
    case 'min_app_build':
      return Number(value) > Number(setting.value ?? 0) ? ['min_app_build_raise'] : [];
    case 'account_deletion_grace_days':
      return value === setting.value ? [] : ['deletion_grace_policy'];
    case 'chat_retention_days':
      return value === setting.value ? [] : ['chat_retention_policy'];
    default:
      return [];
  }
}

/** 002:T220: a warning's words, and the check's that accepts it; `value` is the one asked. */
export function warningWords(
  code: SettingPairWarning,
  value: SettingValue,
  neighbours: Neighbours,
): { readonly text: ErrorMessage; readonly accept: ErrorMessage } {
  switch (code) {
    case 'min_app_build_raise': {
      const values = { build: String(value) };
      return {
        text: { key: 'admin.settings.warning.minAppBuild', values },
        accept: { key: 'admin.settings.warning.minAppBuildAccept', values },
      };
    }
    case 'deletion_grace_policy':
      return {
        text: { key: 'admin.settings.warning.deletionGrace' },
        accept: { key: 'admin.settings.warning.deletionGraceAccept' },
      };
    case 'chat_retention_policy':
      return {
        text: { key: 'admin.settings.warning.chatRetention' },
        accept: { key: 'admin.settings.warning.chatRetentionAccept' },
      };
    default:
      return {
        text: pairWords(
          code,
          { pair: 'admin.settings.warning.pair', single: 'admin.settings.warning.single' },
          neighbours,
        ),
        accept: { key: 'admin.settings.warning.accept' },
      };
  }
}

/**
 * The words of a refused change; `bounds` is the setting's, said with an out-of-bounds value, and
 * `neighbours` what a contradiction names (002:T220; a top switch's change has none).
 */
export function changeFailure(
  error: unknown,
  bounds: string,
  neighbours?: Neighbours,
): ErrorMessage {
  switch (errorCodeOf(error)) {
    case 'VALIDATION_FAILED': {
      const refusal = errorDetailsOf(error)
        .map(({ code }) => code)
        .find(isRefusal);
      if (refusal === undefined) break;
      return refusal === 'out_of_bounds'
        ? { key: REFUSED[refusal], values: { bounds } }
        : { key: REFUSED[refusal] };
    }
    case 'CONFLICT': {
      const rule = errorDetailsOf(error)
        .map(({ code }) => settingPairRefusal.safeParse(code))
        .find(({ success }) => success)?.data;
      if (rule === undefined) return { key: 'admin.shared.keyReused' };
      // 006:T038 (FR-789; the owner's «موافق ب»): the next-month cut-off kept below the section.
      if (rule === NEXT_MONTH_CUTOFF_REFUSAL) {
        return { key: 'admin.settings.refused.nextMonthCutoff' };
      }
      if (neighbours === undefined) break;
      return pairWords(
        rule,
        { pair: 'admin.settings.refused.pair', single: 'admin.settings.refused.single' },
        neighbours,
      );
    }
  }
  return errorMessageKey(error, 'admin.dialogs.submitError');
}
