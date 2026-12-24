// 006:T074 (the owner's «Settings», 2026-12-16; batch B item 11): a number an Administrator sets is
// never written into an app text; the text takes it from the server. The settings and their
// defaults are the server's registry (`apps/api/src/platform/settings/registry.ts`), read here as the
// server reads it, so a new setting is covered the day it is added.
//
// The rule, kept narrow so an ordinary number is not caught. Only the words a person reads count:
// each message is parsed as ICU, so its placeholders, its plural and select keys and `#` are not
// words. A text fails when such words hold a number (Latin or Arabic-Indic digits) equal to a
// setting's default AND one of the two words after it is that setting's unit: minutes, hours, days,
// weeks, seconds or a percent, in Arabic and English; for a count, the thing it counts, from the
// table below (the counts a person reads; the panel's own counts have no words in the app). «آخر 7
// أيام» and «كل 4 أسابيع» are constants (the notification centre's group, the programme's month),
// allowed by name.
import { describe, expect, it, jest } from '@jest/globals';
import { IntlMessageFormat } from 'intl-messageformat';

import ar from './ar.json';
import en from './en.json';

// The registry imports four server modules only to store their schemas and one bound; none is read
// here, and the server's packages (Nest) are not the app's.
jest.mock(
  '../../../api/src/platform/guards/rate-limit.guard.js',
  () => ({ rateLimitSetting: {} }),
  {
    virtual: true,
  },
);
jest.mock('../../../api/src/platform/guards/upload.middleware.js', () => ({ uploadMaxBytes: {} }), {
  virtual: true,
});
jest.mock(
  '../../../api/src/platform/ports/storage/storage.port.js',
  () => ({ MAX_LINK_SECONDS: 0 }),
  {
    virtual: true,
  },
);
jest.mock(
  '../../../api/src/platform/settings/keys.js',
  () => ({ documentLinkTtl: {}, liveMaxConnections: {}, minAppBuild: {} }),
  { virtual: true },
);

const { SETTINGS_REGISTRY } = jest.requireActual<
  typeof import('../../../api/src/platform/settings/registry')
>('../../../api/src/platform/settings/registry');

/** The words of each unit, the start of a word, in both languages. */
const UNIT_WORDS: Readonly<Record<string, RegExp>> = {
  minutes: /^(دقيق|دقائق|دقيقت|minute)/,
  hours: /^(ساع|hour)/,
  days: /^(يوم|أيام|ايام|day)/,
  weeks: /^(أسبوع|أسابيع|اسبوع|اسابيع|week)/,
  seconds: /^(ثاني|ثوان|second)/,
  percent: /^(%|٪|بالمئة|بالمائة|percent)/,
};

/** A count's words: the thing it counts, for the counts a person reads in the app. */
const COUNT_WORDS: Readonly<Record<string, RegExp>> = {
  price_average_min_teachers: /^(شيخ|شيوخ|معلم|teacher)/,
  otp_max_attempts: /^(محاول|attempt|tries)/,
  teacher_ijazahs_max: /^(إجاز|اجاز|ijazah)/,
  makeup_times_minimum: /^(موعد|مواعيد|وقت|أوقات|time)/,
  weekly_times_cap_recitation: /^(موعد|مواعيد|time)/,
  weekly_times_cap_ijazah: /^(موعد|مواعيد|time)/,
  time_request_count: /^(طلب|request)/,
  free_assessment_count_recitation: /^(تقييم|حلق|assessment|session)/,
  free_assessment_count_ijazah: /^(تقييم|حلق|assessment|session)/,
  live_channel_max_connections_per_user: /^(اتصال|جهاز|أجهزة|connection|device)/,
};

/** Constants, not settings, whose number and unit match one by chance: the key and the number. */
const ALLOWED: ReadonlySet<string> = new Set([
  // The notification centre's group «the last 7 days» (002, the centre's list).
  'notifications.groups.last7Days 7',
  // The programme's month is four weeks (006, FR-725), not `postponement_interval_weeks`.
  'programme.student.autoRenewConsent 4',
  // A session's three lengths, 30, 45 and 60 minutes, are the packages' own (002:T290).
  'web.site.tracks.text 60',
]);

type Element = ReturnType<IntlMessageFormat['getAst']>[number];

/** The words a person reads: the literal parts, every branch of a plural or a select included. */
function literals(elements: readonly Element[]): string[] {
  return elements.flatMap((element) => {
    if ('options' in element) {
      return Object.values(element.options).flatMap((option) => literals(option.value));
    }
    if ('children' in element) return literals(element.children);
    return element.type === 0 ? [element.value] : [];
  });
}

const ARABIC_DIGITS = /[٠-٩]/g;
const latin = (text: string) =>
  text.replace(ARABIC_DIGITS, (digit) => String(digit.charCodeAt(0) - 0x0660));

/** Each number in `text` with the two words after it. */
function numbersWithWords(text: string): { readonly value: number; readonly next: string[] }[] {
  const found: { value: number; next: string[] }[] = [];
  for (const match of latin(text).matchAll(/(\d+)(%?)/g)) {
    const after = latin(text).slice((match.index ?? 0) + match[1]!.length);
    const words = after
      .split(/[\s ⁨⁩‏]+/)
      .filter(Boolean)
      .slice(0, 2);
    found.push({ value: Number(match[1]), next: words });
  }
  return found;
}

interface Setting {
  readonly key: string;
  readonly value: number;
  readonly words: RegExp;
}

/** Every setting's default number with the words that name its unit; a list's each, a limit's two. */
function settingNumbers(): Setting[] {
  const numbers: Setting[] = [];
  for (const [key, entry] of Object.entries(SETTINGS_REGISTRY)) {
    const words = entry.unit === 'count' ? COUNT_WORDS[key] : UNIT_WORDS[entry.unit];
    if (words === undefined) continue;
    const values = Array.isArray(entry.default) ? entry.default : [entry.default];
    for (const value of values) {
      if (typeof value === 'number') numbers.push({ key, value, words });
    }
  }
  return numbers;
}

type Catalogue = { readonly [key: string]: string | Catalogue };

function messages(catalogue: Catalogue, prefix = ''): [string, string][] {
  return Object.entries(catalogue).flatMap(([key, value]) => {
    const path = prefix === '' ? key : `${prefix}.${key}`;
    return typeof value === 'string' ? [[path, value] as [string, string]] : messages(value, path);
  });
}

/** The texts of `catalogue` that write a setting's number, as «key: number (setting)». */
function settingNumbersIn(catalogue: Catalogue, locale: string): string[] {
  const settings = settingNumbers();
  const found: string[] = [];
  for (const [key, message] of messages(catalogue)) {
    const words = literals(new IntlMessageFormat(message, locale).getAst()).join('');
    for (const { value, next } of numbersWithWords(words)) {
      if (ALLOWED.has(`${key} ${value}`)) continue;
      for (const setting of settings.filter((s) => s.value === value)) {
        if (next.some((word) => setting.words.test(word))) {
          found.push(`${key}: ${value} (${setting.key})`);
        }
      }
    }
  }
  return found;
}

describe('no setting’s number in an app text (006:T074)', () => {
  it('reads the settings from the server’s registry', () => {
    expect(SETTINGS_REGISTRY['price_average_min_teachers']?.default).toBe(3);
    expect(settingNumbers().length).toBeGreaterThan(50);
  });

  it.each([
    ['ar', ar],
    ['en', en],
  ] as const)('holds none in %s', (locale, catalogue) => {
    expect(settingNumbersIn(catalogue, locale)).toEqual([]);
  });

  it('catches a setting’s number followed by its unit', () => {
    expect(
      settingNumbersIn(
        {
          a: 'يُرد خلال 72 ساعة.',
          b: 'Answer within 48 hours.',
          c: 'تظهر بعد ٣ شيوخ.',
        },
        'ar',
      ),
    ).toEqual(
      expect.arrayContaining([
        'a: 72 (dispute_window_hours)',
        'b: 48 (time_request_answer_hours)',
        'c: 3 (price_average_min_teachers)',
      ]),
    );
  });

  it('leaves an ordinary number alone: a scale, a placeholder, a code’s length', () => {
    expect(
      settingNumbersIn(
        {
          d: 'التقييم من 1 إلى 5 نجوم',
          e: '{count, plural, one {# ساعة} other {# ساعات}}',
          f: 'رمز من 6 أرقام',
          g: '{rating} من 5 · {label}',
        },
        'ar',
      ),
    ).toEqual([]);
  });
});
