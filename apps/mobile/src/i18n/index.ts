// T030: the i18n runtime (ADR 0020 D6). Arabic is the source locale; `ar.json` and `en.json` are
// the catalogue, parity-checked by `pnpm check:i18n`. No literal user-facing string outside these
// files (R-MOBILE-7); no sentence assembled from fragments (R-MOBILE-8): a value with data in it is
// one ICU MessageFormat template, rendered whole by `t(key, values)`.
//
// DECISIONS (B6, 2026-10-19).
// - A key the catalogue does not hold throws `MissingMessageError`. There is no fallback string:
//   a fallback would put a key name or English on an Arabic screen and hide the gap from every
//   test (task T030). The key type is derived from `ar.json`, so the compiler refuses a typo first.
// - Digits are the Western ones the boards draw in both languages (1,007 runs beside Arabic text
//   on the phone boards, none in Arabic-Indic outside the canvas titles), and the calendar is the
//   Gregorian one the boards draw («15 أكتوبر»); `formattingTag` names both, so ICU's `#` and
//   `lib/formatters.ts` agree.
// - T201 (SRS DEC-135; FR-AUTH-5, FR-LOC-3; FR-124, FR-131 as amended): the first locale is the
//   person's choice, kept on the phone: «لغة الجهاز» (the default, also when nothing is kept),
//   «العربية» or «English». «لغة الجهاز» is the phone's first language when it is Arabic or
//   English, and English for any other (`localeFor`), and follows a change of it while the app runs
//   (`useFollowDeviceLanguage`, mounted by design/theme.tsx's DirectionProvider). The native layout
//   direction is no longer read here: `syncNativeDirection` (lib/direction.ts) still writes it, and a
//   change of direction still reloads the app once, as before T201. The choice is kept in the
//   device's store (`expo-secure-store`, the one store the app has), read synchronously at the
//   module's load so the first screen is drawn in it; it is not sensitive.
// - The guarded `@formatjs/intl-pluralrules` load lives in `lib/plural-rules.ts` and runs here
//   before the first message compiles: R-MOBILE-9 keeps every `Intl` reference in `lib/`.
// - T109 (2026-10-28, approved by the owner): Android takes a paragraph's direction from its first
//   strong character, so «{email} مسجّل بحساب Google.» read left to right. Every value a template
//   interpolates, a `#` included, is wrapped in a first-strong isolate (U+2068 … U+2069), which the
//   paragraph's direction skips; a select or plural chooses on the bare value. An Arabic string
//   that opens with a Latin run («PDF فقط.») starts with a right-to-left mark in `ar.json`.
// - T123 (2026-10-29, the owner's decision): with no strong letter outside the isolates Android
//   falls back to left to right, so «{date} · {time}» read in reverse. `translate` starts such an
//   Arabic rendering with a right-to-left mark; English gains none.
// - T265 (2026-12-23, the owner's «تمام موافق»; SRS DEC-173): a line read after sign-in addresses the
//   person by their gender. The root layout names who reads (`useReader`, from `account.me`), and
//   `translate` hands every template the reserved value `you` (`female`, `male`, or `other` while
//   nobody is signed in), unless the caller passes its own: «{you, select, female {اختاري يومًا} other
//   {اختر يومًا}}», the whole sentence in each branch (R-MOBILE-8). Sessions are same-gender only
//   (DEC-39), so a student's teacher is named by `you` too where no `gender` is passed.
import type { Gender } from '@ijazah/contracts';
import { getLocales, useLocales } from 'expo-localization';
import * as SecureStore from 'expo-secure-store';
import { IntlMessageFormat } from 'intl-messageformat';
import { useCallback, useEffect, useLayoutEffect, useRef, useSyncExternalStore } from 'react';

import { ensurePluralRules } from '../lib/plural-rules';
import ar from './ar.json';
import en from './en.json';

export type Locale = 'ar' | 'en';

type Leaves<T, P extends string = ''> = {
  [K in keyof T & string]: T[K] extends string ? `${P}${K}` : Leaves<T[K], `${P}${K}.`>;
}[keyof T & string];

/** Every key of the catalogue, as `area.screen.element`. */
export type MessageKey = Leaves<typeof ar>;

/** The values a template interpolates: `{name}`, `{count, plural, …}`, `{gender, select, …}`. */
export type MessageValues = Readonly<Record<string, string | number>>;

/** A key the catalogue does not hold, or a branch of it rather than a message. */
export class MissingMessageError extends Error {
  constructor(locale: Locale, key: string) {
    super(`i18n: "${key}" is not a message of ${locale}.json`);
    this.name = 'MissingMessageError';
  }
}

const catalogues: Readonly<Record<Locale, unknown>> = { ar, en };

/** The BCP 47 tag every formatter uses: the locale, the Gregorian calendar, the Latin digits. */
export function formattingTag(locale: Locale): string {
  return `${locale}-u-ca-gregory-nu-latn`;
}

/** The person's choice on «اللغة»: the phone's language, or one of the two. */
export type LanguageChoice = 'device' | Locale;

const LANGUAGE_CHOICES: readonly string[] = ['device', 'ar', 'en'] satisfies LanguageChoice[];
const KEPT_LANGUAGE = 'ijazah.choice.language';
const keptOptions: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
};

/** The locale a choice opens in: the phone's language when it is Arabic or English, else English. */
export function localeFor(choice: LanguageChoice, deviceLanguage: string | null): Locale {
  if (choice !== 'device') return choice;
  return deviceLanguage === 'ar' ? 'ar' : 'en';
}

/** The phone's first language (an ISO 639 code), or null when it reports none. */
function deviceLanguage(): string | null {
  return getLocales()[0]?.languageCode ?? null;
}

/** The kept choice; nothing kept, a value it does not know, or a store it cannot read is the device. */
function keptLanguage(): LanguageChoice {
  try {
    const kept = SecureStore.getItem(KEPT_LANGUAGE, keptOptions) ?? null;
    return kept !== null && LANGUAGE_CHOICES.includes(kept) ? (kept as LanguageChoice) : 'device';
  } catch {
    return 'device';
  }
}

// Before the first template compiles: ICU's plural branches need Arabic's six categories.
ensurePluralRules();

let choice: LanguageChoice = keptLanguage();
let active: Locale = localeFor(choice, deviceLanguage());
const listeners = new Set<() => void>();
const choiceListeners = new Set<() => void>();
let reader: Gender | undefined;
const readerListeners = new Set<() => void>();
const compiled = new Map<string, IntlMessageFormat>();

/** The active locale. */
export function getLocale(): Locale {
  return active;
}

/** Switches the active locale; every `useT` re-renders. */
export function setLocale(locale: Locale): void {
  if (locale === active) return;
  active = locale;
  for (const listener of listeners) listener();
}

/** Subscribes to locale changes; returns the unsubscribe. */
export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The gender of the person who reads the app, or undefined while nobody is signed in (T265). */
export function getReader(): Gender | undefined {
  return reader;
}

/** Names who reads the app; every `useT` re-renders with their gender's lines. */
export function setReader(gender: Gender | undefined): void {
  if (gender === reader) return;
  reader = gender;
  for (const listener of readerListeners) listener();
}

/**
 * Keeps the reader as the root layout knows them. A layout effect: it runs before the guard's own
 * effect lands the session, so no screen of theirs is drawn in the other gender's words first.
 */
export function useReader(gender: Gender | undefined): void {
  useLayoutEffect(() => setReader(gender), [gender]);
}

function subscribeToReader(listener: () => void): () => void {
  readerListeners.add(listener);
  return () => readerListeners.delete(listener);
}

/** The person's choice on «اللغة». */
export function getLanguageChoice(): LanguageChoice {
  return choice;
}

/**
 * Keeps `next` on the phone and switches to the locale it opens in, which it returns. A store that
 * cannot be written still switches the screen; the next launch opens on the phone's language.
 */
export function chooseLanguage(next: LanguageChoice): Locale {
  try {
    SecureStore.setItem(KEPT_LANGUAGE, next, keptOptions);
  } catch {
    console.warn('The language choice could not be kept on the phone.');
  }
  if (next !== choice) {
    choice = next;
    for (const listener of choiceListeners) listener();
  }
  const locale = localeOf(next);
  setLocale(locale);
  return locale;
}

/** The locale `choice` opens in now, with the phone's language as it reports it. */
export function localeOf(choice: LanguageChoice): Locale {
  return localeFor(choice, deviceLanguage());
}

/** Under «لغة الجهاز», switches to the phone's language when it changes. */
function followDeviceLanguage(language: string | null): void {
  if (choice === 'device') setLocale(localeFor('device', language));
}

/** Follows the phone's language while the choice is «لغة الجهاز»; mounted once, at the root. */
export function useFollowDeviceLanguage(): void {
  const language = useLocales()[0]?.languageCode ?? null;
  useEffect(() => followDeviceLanguage(language), [language]);
}

/**
 * R1 T201's follow-up (FR-131 as amended, "stored on the account"): under «لغة الجهاز», writes the
 * language the app opens in to the account (`write`, the root's `account.setLanguage`) when it
 * differs from the account's (`stored`, `account.me`'s; undefined while signed out), at launch and
 * when the phone's language changes. Nothing is sent while `held` (a pending deletion, which the
 * server refuses it for); a refusal is ignored quietly. The write is sent again only when one of its
 * values changes (the account's language, the phone's, the choice, `held`), never by a new render
 * or a new `write` function, so a refusal never loops.
 */
export function useStoreDeviceLanguage(
  stored: Locale | undefined,
  held: boolean,
  write: (locale: Locale) => Promise<unknown>,
): void {
  const locale = useLocale();
  const chosen = useLanguageChoice();
  const writer = useRef(write);
  writer.current = write;
  useEffect(() => {
    if (stored === undefined || held || chosen !== 'device' || locale === stored) return;
    void writer.current(locale).catch(() => undefined);
  }, [stored, held, chosen, locale]);
}

/** The person's choice on «اللغة», re-rendering on a change. */
export function useLanguageChoice(): LanguageChoice {
  return useSyncExternalStore(subscribeToChoice, getLanguageChoice, getLanguageChoice);
}

function subscribeToChoice(listener: () => void): () => void {
  choiceListeners.add(listener);
  return () => choiceListeners.delete(listener);
}

/** The message `key` in the active locale, with `values` interpolated. */
export function t(key: MessageKey, values?: MessageValues): string {
  return translate(active, key, values);
}

/** The message `key` in `locale`. */
export function translate(locale: Locale, key: MessageKey, values?: MessageValues): string {
  const cacheKey = `${locale}:${key}`;
  let format = compiled.get(cacheKey);
  if (format === undefined) {
    const parsed = new IntlMessageFormat(messageOf(locale, key), formattingTag(locale));
    format = new IntlMessageFormat(isolated(parsed.getAst()), formattingTag(locale));
    compiled.set(cacheKey, format);
  }
  const text = format.format(addressed(values));
  // The catalogue holds no rich-text tag, so a template always formats to a string.
  if (typeof text !== 'string') throw new TypeError(`i18n: "${key}" did not format to text`);
  return locale === 'ar' && onlyValues(text) ? `${RIGHT_TO_LEFT_MARK}${text}` : text;
}

/** `values` with the reserved `you`, the reader's gender; a caller's own `you` wins (T265). */
function addressed(values: MessageValues | undefined): MessageValues {
  if (values !== undefined && 'you' in values) return values;
  return { ...values, you: reader ?? 'other' };
}

type Element = ReturnType<IntlMessageFormat['getAst']>[number];

/**
 * The parser's element kinds (`TYPE` of `@formatjs/icu-messageformat-parser`, which
 * `intl-messageformat` does not re-export): a literal, and the values a template interpolates.
 */
const LITERAL = 0;
const VALUES: ReadonlySet<number> = new Set([
  1, // argument, `{name}`
  2, // number
  3, // date
  4, // time
  7, // pound, a plural's `#`
]);
const FIRST_STRONG_ISOLATE = '\u2068';
const POP_DIRECTIONAL_ISOLATE = '\u2069';

const RIGHT_TO_LEFT_MARK = '\u200F';
const ISOLATED_RUNS = /\u2068[^\u2069]*\u2069/g;
const STRONG = /[\p{L}\u200F]/u;

/**
 * Whether `text` holds a value and no strong letter outside the isolates: Android would lay that
 * paragraph out left to right (T123). A string with no value, a separator such as «، », is joined
 * into another paragraph and is never one of its own.
 */
function onlyValues(text: string): boolean {
  const outside = text.replace(ISOLATED_RUNS, '');
  return outside !== text && !STRONG.test(outside);
}

/** `value` between the isolates `translate` puts around every interpolated value (T109). */
export function isolate(value: string): string {
  return `${FIRST_STRONG_ISOLATE}${value}${POP_DIRECTIONAL_ISOLATE}`;
}

/** The template with every value between isolates, through the branches of a select or plural. */
function isolated(elements: readonly Element[]): Element[] {
  return elements.flatMap((element): Element[] => {
    if (VALUES.has(element.type)) {
      return [literal(FIRST_STRONG_ISOLATE), element, literal(POP_DIRECTIONAL_ISOLATE)];
    }
    if (!('options' in element)) return [element];
    const options = Object.fromEntries(
      Object.entries(element.options).map(([name, option]) => [
        name,
        { ...option, value: isolated(option.value) },
      ]),
    );
    return [{ ...element, options } as Element];
  });
}

function literal(value: string): Element {
  return { type: LITERAL, value } as Element;
}

function messageOf(locale: Locale, key: string): string {
  let node: unknown = catalogues[locale];
  for (const part of key.split('.')) {
    if (typeof node !== 'object' || node === null || !Object.hasOwn(node, part)) {
      throw new MissingMessageError(locale, key);
    }
    node = (node as Record<string, unknown>)[part];
  }
  if (typeof node !== 'string') throw new MissingMessageError(locale, key);
  return node;
}

/** The active locale, re-rendering on a change. */
export function useLocale(): Locale {
  return useSyncExternalStore(subscribe, getLocale, getLocale);
}

/** `t` bound to the active locale and the reader's gender, re-rendering on a change of either. */
export function useT(): (key: MessageKey, values?: MessageValues) => string {
  const locale = useLocale();
  const person = useSyncExternalStore(subscribeToReader, getReader, getReader);
  // A new function when the reader changes: a memoised child given the old one would keep its lines.
  return useCallback(
    (key: MessageKey, values?: MessageValues) => translate(locale, key, values),
    [locale, person],
  );
}
