// 002:T265 (SRS DEC-173; PR #185 r1, M13): the guard of «every line the app shows after sign-in
// addresses the person by their gender». Every Arabic line the sources use is rendered for a woman,
// each of its branches, and none may hold a command to a man. The lines seen before the gender is
// known are left out by name, each with its reason.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { describe, expect, it } from '@jest/globals';

import { unmarked } from '../design/primitives/__tests__/harness';
import ar from './ar.json';
import en from './en.json';
import { type MessageKey, translate } from './index';

/** The lines that may command a man, and why. */
const NOT_AFTER_SIGN_IN: readonly { readonly at: string; readonly why: string }[] = [
  { at: 'auth.', why: 'the sign-in and sign-up screens' },
  { at: 'onboarding.role.', why: 'the choice of the role, before the gender is asked' },
  { at: 'onboarding.profile.', why: 'the screen that asks the gender' },
  { at: 'onboarding.restart', why: 'an onboarding that could not end' },
  { at: 'session.assessment.end.refundFree', why: 'the student’s own words, said to the platform' },
];

/** Commands to a man, each with the pronouns it takes («حدّثها»), «و» or «ف» before it («وادفع»). */
const COMMANDS =
  'اختر اكتب ادفع أضف ارفع احجز أكمل جرّب حاول اضغط ابحث انتظر راجع تواصل سجّل ثبّت ابدأ استخدم أوقف أرسل افتح اقرأ عد حدّث عدّل صف صوّر اطلب اسحب اسمح أغلق أدخل راسل اقبل بدّل أبقِ رُدّ جدّد تأكد تحقق ألغِ قدّم أنشئ أبلغ اطّلع أعد ارفض وافق اترك'.split(
    ' ',
  );
/** The same commands to a woman (T269): none may reach a man. */
const HER_COMMANDS =
  'اختاري اكتبي ادفعي أضيفي ارفعي احجزي أكملي جرّبي حاولي اضغطي ابحثي انتظري راجعي تواصلي سجّلي ثبّتي ابدئي استخدمي أوقفي أرسلي افتحي اقرئي عودي حدّثي عدّلي صفي صوّري اطلبي اسحبي اسمحي أغلقي أدخلي راسلي اقبلي بدّلي أبقي رُدّي جدّدي تأكدي تحققي ألغي قدّمي أنشئي أبلغي اطّلعي أعيدي ارفضي وافقي اتركي'.split(
    ' ',
  );
/** What a man is told he does, where no third person says the same word in these lines. */
const ADDRESSES = 'أنت تريد تستطيعه تختاره تفضّلها تدرّسها ستستمر تزال تجدها لتحجز'.split(' ');

const LETTER = '[\\u0621-\\u0652]';
const command = new RegExp(
  `(?<!${LETTER})(?:[وف]?(?:${COMMANDS.join('|')})(?:ها|ه|هما)?|[وف]?(?:${ADDRESSES.join('|')}))(?!${LETTER})`,
  'u',
);
const herCommand = new RegExp(
  `(?<!${LETTER})(?:[وف]?(?:${HER_COMMANDS.join('|')})(?:ها|ه|هما)?|أنتِ|[وف]?(?:تريدين|تستطيعين|ستستمرين|تزالين|تجدينها|لتحجزي|لتكملي))(?!${LETTER})`,
  'u',
);
/** Lines that hold one of the words in another sense: a passive or a statement, read by a person. */
const ANOTHER_SENSE: Partial<Record<string, string>> = {
  'money.dues.deductionsLede': 'رُدّ: the amount was refunded',
  'teacher.counter.title': 'اقترح: the student proposed',
};

/** Every value a template may ask for; a selector it names takes each of its branches in turn. */
function renderings(key: MessageKey, reader: 'female' | 'male' = 'female'): string[] {
  const template = templateOf(key);
  const branches = [...template.matchAll(/\{(\w+), select,/gu)].map(([, name]) => name as string);
  const selectors = [...new Set(branches)].filter((name) => name !== 'you' && name !== 'gender');
  const names = [
    ...new Set([...template.matchAll(/(\w+) \{/gu)].map(([, name]) => name as string)),
  ];
  let sets: Record<string, string | number>[] = [0, 1, 2, 3, 11, 100].map((count) => ({ count }));
  for (const selector of selectors) {
    sets = sets.flatMap((set) => names.map((name) => ({ ...set, [selector]: name })));
  }
  return sets.map((set) =>
    unmarked(
      translate(
        'ar',
        key,
        new Proxy(set, {
          has: () => true,
          get: (held, name) =>
            name === 'you' || name === 'gender'
              ? reader
              : (held[String(name)] ?? held['count'] ?? 0),
        }),
      ),
    ),
  );
}

const templateOf = (key: string): string =>
  key
    .split('.')
    .reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], ar) as string;

const leaves = (node: unknown, at: string): string[] =>
  typeof node === 'string'
    ? [at]
    : Object.entries(node as Record<string, unknown>).flatMap(([key, value]) =>
        leaves(value, at === '' ? key : `${at}.${key}`),
      );

/** The keys the sources name, whole or by the group a key is chosen from (`x.y.${state}`). */
function usedKeys(): MessageKey[] {
  const src = join(__dirname, '..');
  const text = readdirSync(src, { recursive: true, encoding: 'utf8' })
    .filter((file) => /\.tsx?$/u.test(file) && !/\.spec\.|__tests__/u.test(file))
    .map((file) => readFileSync(join(src, file), 'utf8'))
    .join('\n');
  const whole = new Set([...text.matchAll(/['"`](\w+(?:\.\w+)+)['"`]/gu)].map(([, key]) => key));
  const groups = [...new Set([...text.matchAll(/['"`]([\w.]+\.)\$\{/gu)].map(([, at]) => at))];
  return leaves(ar, '').filter(
    (key) => whole.has(key) || groups.some((at) => key.startsWith(at as string)),
  ) as MessageKey[];
}

describe('a woman is never addressed as a man (002:T265)', () => {
  const used = usedKeys();

  it('reads the keys the app uses', () => {
    expect(used.length).toBeGreaterThan(1500);
    expect(used).toContain('student.booking.pickDay');
  });

  it('in any line used after sign-in, in any of its branches', () => {
    const wrong = used
      .filter((key) => !NOT_AFTER_SIGN_IN.some(({ at }) => key.startsWith(at)))
      .filter((key) => ANOTHER_SENSE[key] === undefined)
      .flatMap((key) =>
        [...new Set(renderings(key))]
          .filter((line) => command.test(line))
          .map((line) => `${key}: ${line}`),
      );
    expect(wrong).toEqual([]);
  });

  it('knows a command when it reads one, and a woman’s when it reads hers', () => {
    for (const line of ['اختر يومًا', 'راجع الملخص وادفع', 'حدّثها الآن', 'أنت تشارك']) {
      expect(command.test(line)).toBe(true);
    }
    for (const line of ['اختاري يومًا', 'راجعي الملخص وادفعي', 'أنتِ تشاركين', 'تراجع الإدارة']) {
      expect(command.test(line)).toBe(false);
    }
    for (const line of ['اختاري يومًا', 'راجعي الملخص وادفعي', 'أنتِ تشاركين', 'حدّثيها الآن']) {
      expect(herCommand.test(line)).toBe(true);
    }
    for (const line of ['اختر يومًا', 'راجع الملخص وادفع', 'أنت تشارك', 'أُلغي الموعد']) {
      expect(herCommand.test(line)).toBe(false);
    }
  });
});

describe('a man is never addressed as a woman (002:T269)', () => {
  it('in any line the app uses, in any of its branches', () => {
    const wrong = usedKeys().flatMap((key) =>
      [...new Set(renderings(key, 'male'))]
        .filter((line) => herCommand.test(line))
        .map((line) => `${key}: ${line}`),
    );
    expect(wrong).toEqual([]);
  });
});

// The server writes a push with no gender (`deliver-notification.ts`, a plain `{name}` only).
describe('a push and a web page are told to anyone (002:T265)', () => {
  it.each([ar, en])('no template asks who reads', (catalogue) => {
    expect(JSON.stringify([catalogue.notifications.push, catalogue.web])).not.toContain('{you');
  });

  it('commands nobody in a push', () => {
    const commanding = leaves(ar.notifications.push, 'notifications.push').filter((key) =>
      command.test(templateOf(key)),
    );
    expect(commanding).toEqual([]);
  });

  it('says a session is moved, never cancelled by agreement', () => {
    const { push } = ar.notifications;
    for (const kind of [
      push.cancellation_requested,
      push.cancellation_request_accepted,
      push.cancellation_request_declined,
    ]) {
      expect(`${kind.title} ${kind.body}`).not.toMatch(/إلغاء|أُلغيت/u);
    }
    expect(ar.status.session.cancelledByAgreement).toBe('نُقلت إلى موعد آخر');
  });
});
