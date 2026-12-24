// T030: the i18n runtime (ADR 0020 D6, FR-203, R-MOBILE-7/8). The catalogue is the design's copy;
// these cases hold the runtime to it: ICU plurals with Arabic's five forms and zero where the
// design draws it, the digits the boards draw, a missing key that fails loudly, and a hook that
// follows the active locale.
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, renderHook } from '@testing-library/react-native';

import {
  chooseLanguage,
  formattingTag,
  getLanguageChoice,
  getLocale,
  getReader,
  localeFor,
  type MessageKey,
  MissingMessageError,
  setLocale,
  setReader,
  t,
  translate,
  useFollowDeviceLanguage,
  useLocale,
  useReader,
  useStoreDeviceLanguage,
  useT,
} from './index';
import { unmarked } from '../design/primitives/__tests__/harness';
import { formatEachWeekday } from '../lib/formatters';
import ar from './ar.json';

// T201: the phone's language and the choice kept on it, as each spec sets them.
jest.mock('expo-localization', () => {
  const phone = { language: 'ar' };
  return {
    phone,
    getLocales: () => [{ languageCode: phone.language }],
    useLocales: () => [{ languageCode: phone.language }],
  };
});
jest.mock('expo-secure-store', () => {
  const kept = new Map<string, string>();
  return {
    kept,
    AFTER_FIRST_UNLOCK: 0,
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
  };
});
const phone = jest.requireMock<{ phone: { language: string } }>('expo-localization').phone;
const kept = jest.requireMock<{ kept: Map<string, string> }>('expo-secure-store').kept;

beforeEach(() => {
  setLocale('ar');
  setReader(undefined);
});
afterEach(() => {
  jest.restoreAllMocks();
});

describe('t: plurals', () => {
  it('renders the five Arabic forms and the zero the design draws', () => {
    const forms = [0, 1, 2, 3, 11, 100].map((count) =>
      unmarked(t('common.format.sessions', { count })),
    );
    expect(forms).toEqual(['لا حلقات', 'حلقة واحدة', 'حلقتان', '3 حلقات', '11 حلقة', '100 حلقة']);
  });

  it('renders the English forms, the drawn zero included', () => {
    setLocale('en');
    const forms = [0, 1, 2].map((count) => unmarked(t('common.format.sessions', { count })));
    expect(forms).toEqual(['No sessions', '1 session', '2 sessions']);
  });

  it('falls back to other for zero where the design draws no zero', () => {
    expect(unmarked(t('common.format.packageShort', { subject: 'تجويد', count: 0 }))).toBe(
      'تجويد · 0 حلقة',
    );
  });

  it('interpolates a value inside one sentence', () => {
    expect(unmarked(t('common.format.timeZone', { city: 'القاهرة' }))).toBe('بتوقيت القاهرة');
  });

  it('writes the Western digits the boards draw, in both languages', () => {
    expect(unmarked(t('common.format.progress', { done: 3, total: 12 }))).toBe('3 من 12');
    expect(unmarked(t('common.format.sessions', { count: 1234 }))).toMatch(/^1,234 /);
  });
});

// T109: Android takes a paragraph's direction from its first strong character, so a Latin value at
// the head of an Arabic sentence turned the sentence left-to-right. Every value is isolated
// (U+2068 … U+2069), and an Arabic string that opens with a Latin run starts with a right-to-left
// mark (U+200F). This is the one spec that asserts the marks; the others compare through
// `unmarked` (design/primitives/__tests__/harness.tsx).
describe('t: a Latin value or opening inside Arabic (T109)', () => {
  it('isolates a value, so the sentence keeps its order and its address whole', () => {
    expect(t('auth.otp.lede', { email: 'amal@example.com' })).toBe(
      'أرسلنا رمزًا إلى \u2068amal@example.com\u2069',
    );
    expect(t('teacher.payout.rejected.supportNote', { email: 'support@ijazah.app' })).toBe(
      'إن تكرر الرفض، راسل فريق الدعم: \u2068support@ijazah.app\u2069',
    );
  });

  it('isolates a number and a plural count, and chooses a branch on the bare value', () => {
    expect(t('common.format.progress', { done: 3, total: 12 })).toBe(
      '\u20683\u2069 من \u206812\u2069',
    );
    expect(t('common.format.sessions', { count: 3 })).toBe('\u20683\u2069 حلقات');
    expect(t('common.format.sessions', { count: 1 })).toBe('حلقة واحدة');
    setLocale('en');
    expect(t('common.format.sessions', { count: 2 })).toBe('\u20682\u2069 sessions');
  });

  it('starts every Arabic string whose first strong letter is Latin, or that has none, with a right-to-left mark', () => {
    expect(t('teacher.credentials.add.pdfOnly')).toBe('\u200FPDF فقط.');
    const notRightToLeft = allKeys().filter((key) =>
      renderings('ar', key).some((text) => {
        // A value is isolated, so the paragraph's direction comes from the text around it; with no
        // strong letter there, Android falls back to left to right (T123). A string with no value
        // («، », the chain's separator) is joined into another paragraph, never one of its own.
        const strong = /[\p{L}\u200F]/u.exec(text.replace(/\u2068[^\u2069]*\u2069/g, ''))?.[0];
        if (strong === undefined) return text.includes('\u2068');
        return /\p{Script=Latin}/u.test(strong);
      }),
    );
    expect(notRightToLeft).toEqual([]);
    // English is left-to-right throughout and carries no mark.
    const marked = allKeys().filter((key) =>
      renderings('en', key).some((text) => text.includes('\u200F')),
    );
    expect(marked).toEqual([]);
  });
});

// T123: Android falls back to left to right when a paragraph has no strong letter outside its
// isolates, so an Arabic template made only of values («{date} · {time}») read in reverse. Its
// Arabic rendering starts with a right-to-left mark; its English one gains none.
describe('t: an Arabic template made only of values (T123)', () => {
  // The 37 keys of `ar.json` on 2026-10-29 (tasks.md T123).
  const valuesOnly: readonly MessageKey[] = [
    'common.format.dateTime',
    'common.package.withTeacher',
    'common.time.dateTime',
    'common.time.inZone',
    'common.time.range',
    'notifications.items.enrollmentTerminated.body',
    'notifications.items.reminderTomorrow.body',
    'notifications.teacher.ijazahApproved.meta',
    'notifications.teacher.sessionSoon.meta',
    'session.ended.timeValue',
    'session.pre.teacher.timeRange',
    'session.room.timer',
    'student.cancelPicker.option',
    'student.cancelRequest.sessionValue',
    'student.cancelRespond.quote',
    'student.checkout.slotWithCity',
    'student.checkoutConfirmed.sessionDate',
    'student.checkoutProcessing.summary',
    'student.credentials.teacherIssued',
    'student.discovery.card.meta',
    'student.discovery.card.ratingCount',
    'student.dispute.sessionMeta',
    'student.enrollmentDetail.session.row',
    'student.enrollments.reviewPrompt.subtitle',
    'student.home.package',
    'student.home.sessionTitle',
    'student.makeupProposal.slot',
    'student.teacherProfile.genderSubject',
    'student.teacherProfile.isnad.meta',
    'student.teacherProfile.isnad.more',
    'student.teacherProfile.reviewLine',
    'student.teacherReviews.reviewMeta',
    'teacher.cancel.picker.option',
    'teacher.enrollment.sessions.row',
    'teacher.profile.subjectWithRiwaya',
    'web.verify.issuedValue',
  ];

  it('starts with one right-to-left mark in Arabic', () => {
    expect(t('common.time.range', { start: '9:00', end: '10:00' })).toBe(
      '\u200F\u20689:00\u2069 – \u206810:00\u2069',
    );
    const unmarkedKeys = valuesOnly.filter((key) =>
      renderings('ar', key).some((text) => !/^\u200F(?!\u200F)/u.test(text)),
    );
    expect(unmarkedKeys).toEqual([]);
  });

  it('gains no mark in English', () => {
    setLocale('en');
    expect(t('common.time.range', { start: '9:00', end: '10:00' })).toBe(
      '\u20689:00\u2069 – \u206810:00\u2069',
    );
    const markedKeys = valuesOnly.filter((key) =>
      renderings('en', key).some((text) => text.includes('\u200F')),
    );
    expect(markedKeys).toEqual([]);
  });
});

describe('t: the catalogue is the only source', () => {
  it('throws for a key that is not in the catalogue, never a fallback string', () => {
    expect(() => t('common.action.nope' as MessageKey)).toThrow(MissingMessageError);
    expect(() => t('common' as MessageKey)).toThrow(MissingMessageError);
  });

  it('every key of the Arabic catalogue renders in both languages', () => {
    // Values for every placeholder the catalogue uses, so a template never fails for want of one.
    const values = new Proxy({} as Record<string, string | number>, {
      get: (_target, name) => (name === 'gender' || name === 'you' ? 'female' : 1),
      has: () => true,
    });
    for (const locale of ['ar', 'en'] as const) {
      setLocale(locale);
      for (const key of allKeys()) expect(typeof t(key, values)).toBe('string');
    }
  });
});

describe('t: a weekly time in Arabic (B31; 002:T288, the owner’s word of 2026-12-24)', () => {
  it('says «كل يوم أربعاء», the day without its article', () => {
    // `format.weekday` answers «الأربعاء», `format.eachWeekday` «أربعاء», which every such line takes.
    const bare = allKeys().filter((key) => /كل \{(weekday|day)\}/u.test(translateRaw(key)));
    expect(bare).toEqual([]);
    expect(
      t('student.enrollmentDetail.weekly', {
        weekday: formatEachWeekday(3, 'ar'),
        time: '9:00',
        city: 'القاهرة',
      }),
    ).toContain('كل يوم ⁨أربعاء⁩');
  });
});

// 002:T200 (SRS DEC-130; DEC-80 as amended): the words of the new look. A session is «حلقة» in every
// form, the recitation track is «مسار الحفظ», and no user text names the payment gateway.
describe('the words of the new look (T200)', () => {
  const holding = (word: RegExp) => allKeys().filter((key) => word.test(translateRaw(key)));

  it('says «حلقة», never «جلسة» in any form (جلسة، الجلسات، جلستان، جلساتك…)', () => {
    expect(holding(/جلس[ةتا]/u)).toEqual([]);
  });

  it('names the recitation track «مسار الحفظ», never «مسار التسميع»', () => {
    expect(holding(/مسار التسميع/u)).toEqual([]);
  });

  it('never names «بوابة الدفع»', () => {
    expect(holding(/بوابة الدفع/u)).toEqual([]);
  });
});

/** The Arabic template of `key` as the catalogue holds it. */
function translateRaw(key: MessageKey): string {
  return key
    .split('.')
    .reduce<unknown>((node, part) => (node as Record<string, unknown>)[part], ar) as string;
}

describe('the active locale', () => {
  it('names the Gregorian calendar and the Latin digits for formatting', () => {
    expect(formattingTag('ar')).toBe('ar-u-ca-gregory-nu-latn');
    expect(formattingTag('en')).toBe('en-u-ca-gregory-nu-latn');
  });

  it('re-renders a component using useT when the locale changes', async () => {
    const { result } = await renderHook(() => ({ t: useT(), locale: useLocale() }));
    expect(result.current.t('common.action.save')).toBe('حفظ');
    await act(async () => setLocale('en'));
    expect(result.current.locale).toBe('en');
    expect(result.current.t('common.action.save')).toBe('Save');
    expect(getLocale()).toBe('en');
  });
});

// 002:T265 (SRS DEC-173, 2026-12-23): a line read after sign-in addresses the person by their gender,
// through the reserved value `you` that every template is handed.
describe('the reader’s gender (T265)', () => {
  const PICK = 'student.booking.pickDay';

  it('addresses a woman, a man, and nobody yet in the words of a man', () => {
    setReader('female');
    expect(t(PICK)).toBe('اختاري يومًا لتظهر مواعيده.');
    setReader('male');
    expect(t(PICK)).toBe('اختر يومًا لتظهر مواعيده.');
    setReader(undefined);
    expect(t(PICK)).toBe('اختر يومًا لتظهر مواعيده.');
  });

  it('names a teacher nobody’s gender tells «المعلم», never by a title', () => {
    expect(t('status.session.teacherNoShow')).toBe('غياب المعلم');
    setReader('male');
    expect(t('status.session.teacherNoShow')).toBe('غياب الشيخ');
    setLocale('en');
    expect(t('status.session.teacherNoShow')).toBe('Shaykh absent');
    setReader(undefined);
    expect(t('status.session.teacherNoShow')).toBe('Teacher absent');
  });

  it('stands beside the values of the line', () => {
    setReader('female');
    expect(unmarked(t('student.home.required.due.answer', { when: 'غد' }))).toBe('رُدّي قبل غد');
  });

  it('gives way to a `you` the caller passes', () => {
    setReader('male');
    expect(t(PICK, { you: 'female' })).toBe('اختاري يومًا لتظهر مواعيده.');
  });

  it('gives every `useT` a new function when it changes, so a memoised line is drawn again', async () => {
    const { result } = await renderHook(() => useT());
    const before = result.current;
    await act(async () => setReader('female'));
    expect(result.current).not.toBe(before);
    expect(result.current(PICK)).toBe('اختاري يومًا لتظهر مواعيده.');
    const held = result.current;
    await act(async () => setReader('female'));
    expect(result.current).toBe(held);
  });

  it('is the one `useReader` was given last, and is taken away with it', async () => {
    const { rerender } = await renderHook(
      ({ gender }: { gender: 'female' | 'male' | undefined }) => useReader(gender),
      { initialProps: { gender: 'female' as 'female' | 'male' | undefined } },
    );
    expect(getReader()).toBe('female');
    await rerender({ gender: 'male' });
    expect(getReader()).toBe('male');
    await rerender({ gender: undefined });
    expect(getReader()).toBeUndefined();
  });
});

/** Every leaf key of the Arabic catalogue. */
function allKeys(): MessageKey[] {
  const walk = (node: unknown, prefix: string): string[] =>
    typeof node === 'string'
      ? [prefix]
      : Object.entries(node as Record<string, unknown>).flatMap(([key, value]) =>
          walk(value, prefix === '' ? key : `${prefix}.${key}`),
        );
  return walk(ar, '') as MessageKey[];
}

/** Every branch `key` renders in `locale`: each plural form and both genders. */
function renderings(locale: 'ar' | 'en', key: MessageKey): string[] {
  return [0, 1, 2, 3, 11, 100].flatMap((count) =>
    (['female', 'male'] as const).map((gender) => {
      const values = new Proxy({} as Record<string, string | number>, {
        get: (_target, name) => (name === 'gender' || name === 'you' ? gender : count),
        has: () => true,
      });
      return translate(locale, key, values);
    }),
  );
}

// T201 (SRS DEC-135; FR-AUTH-5, FR-LOC-3; FR-124, FR-131 as amended): the app opens in the phone's
// language when it is Arabic or English, and in English for any other; «اللغة» offers «لغة الجهاز»
// (the default), «العربية» and «English», and the choice is kept on the phone.
type I18n = typeof import('./index');

/** The module as a launch loads it: the phone's language, the kept choice, the native direction. */
function launch(language: string, choice: string | null, nativeIsRTL: boolean): I18n {
  let loaded: I18n | undefined;
  jest.isolateModules(() => {
    // A launch has its own registry, so its mocks hold their own phone and store.
    jest.requireMock<{ phone: { language: string } }>('expo-localization').phone.language =
      language;
    const store = jest.requireMock<{ kept: Map<string, string> }>('expo-secure-store').kept;
    if (choice !== null) store.set('ijazah.choice.language', choice);
    jest.doMock('react-native/Libraries/ReactNative/I18nManager', () => ({
      __esModule: true,
      default: {
        isRTL: nativeIsRTL,
        doLeftAndRightSwapInRTL: true,
        getConstants: () => ({ isRTL: nativeIsRTL, doLeftAndRightSwapInRTL: true }),
        allowRTL: () => undefined,
        forceRTL: () => undefined,
        swapLeftAndRightInRTL: () => undefined,
      },
    }));
    loaded = jest.requireActual<I18n>('./index');
  });
  if (loaded === undefined) throw new Error('the module did not load');
  return loaded;
}

describe('the language at launch (T201)', () => {
  it("opens in the phone's language, whatever direction the layout last held", () => {
    expect(launch('ar', null, false).getLocale()).toBe('ar');
    expect(launch('en', null, true).getLocale()).toBe('en');
  });

  it('opens a phone in French in English, and one in Urdu too', () => {
    expect(launch('fr', null, true).getLocale()).toBe('en');
    expect(launch('ur', null, true).getLocale()).toBe('en');
  });

  it('opens in the choice kept on the phone; a kept value it does not know is the device', () => {
    const chosen = launch('fr', 'ar', false);
    expect(chosen.getLocale()).toBe('ar');
    expect(chosen.getLanguageChoice()).toBe('ar');
    const unknown = launch('ar', 'fr', false);
    expect(unknown.getLanguageChoice()).toBe('device');
    expect(unknown.getLocale()).toBe('ar');
  });

  it('chooses the language for its locale', () => {
    expect(localeFor('device', 'ar')).toBe('ar');
    expect(localeFor('device', 'en')).toBe('en');
    expect(localeFor('device', 'fr')).toBe('en');
    expect(localeFor('device', null)).toBe('en');
    expect(localeFor('ar', 'en')).toBe('ar');
    expect(localeFor('en', 'ar')).toBe('en');
  });
});

describe('«لغة الجهاز» (T201)', () => {
  afterEach(() => {
    phone.language = 'ar';
    chooseLanguage('device');
    kept.clear();
  });

  it('keeps a choice on the phone and switches to it', async () => {
    phone.language = 'ar';
    const { result } = await renderHook(() => useLocale());
    await act(async () => chooseLanguage('en'));
    expect(result.current).toBe('en');
    expect(getLanguageChoice()).toBe('en');
    expect(kept.get('ijazah.choice.language')).toBe('en');
    await act(async () => chooseLanguage('device'));
    expect(result.current).toBe('ar');
    expect(kept.get('ijazah.choice.language')).toBe('device');
  });

  it("follows a change of the phone's language", async () => {
    phone.language = 'ar';
    chooseLanguage('device');
    const { result, rerender } = await renderHook(() => {
      useFollowDeviceLanguage();
      return useLocale();
    });
    expect(result.current).toBe('ar');
    phone.language = 'en';
    await rerender({});
    expect(result.current).toBe('en');
    expect(getLocale()).toBe('en');
    phone.language = 'de';
    await rerender({});
    expect(result.current).toBe('en');
    phone.language = 'ar';
    await rerender({});
    expect(result.current).toBe('ar');
  });

  it('keeps «العربية» or «English» when the phone changes', async () => {
    phone.language = 'ar';
    chooseLanguage('ar');
    const { result, rerender } = await renderHook(() => {
      useFollowDeviceLanguage();
      return useLocale();
    });
    phone.language = 'en';
    await rerender({});
    expect(result.current).toBe('ar');
  });
});

// R1 T201's follow-up (FR-131 as amended, "stored on the account"; lane A4's Q2, settled by the
// integration): under «لغة الجهاز», the language the app opens in is written to the account when it
// differs from the account's, at launch or when the phone's language changes. A refusal is ignored
// quietly and the same write is never sent again by itself (while a deletion is pending the server
// refuses it, `held`, and nothing is sent until it is settled), so it never loops.
describe('useStoreDeviceLanguage: the device language on the account (R1 T201)', () => {
  type Props = { stored: 'ar' | 'en' | undefined; held: boolean };

  async function mount(initialProps: Props, write = jest.fn(async (_locale: string) => undefined)) {
    const hook = await renderHook(
      ({ stored, held }: Props) => {
        useFollowDeviceLanguage();
        useStoreDeviceLanguage(stored, held, (locale) => write(locale));
      },
      { initialProps },
    );
    return { hook, write };
  }

  beforeEach(() => {
    phone.language = 'en';
    chooseLanguage('device');
  });

  it("writes the phone's language at launch when the account holds another", async () => {
    const { write } = await mount({ stored: 'ar', held: false });
    await act(async () => undefined);
    expect(write.mock.calls).toEqual([['en']]);
  });

  it('writes nothing when the account already holds it, nor while signed out', async () => {
    const { write, hook } = await mount({ stored: 'en', held: false });
    await act(async () => undefined);
    await hook.rerender({ stored: undefined, held: false });
    expect(write).not.toHaveBeenCalled();
  });

  it('writes nothing under «العربية» or «English», which the choice itself stored', async () => {
    chooseLanguage('ar');
    const { write } = await mount({ stored: 'en', held: false });
    await act(async () => undefined);
    expect(write).not.toHaveBeenCalled();
  });

  it("writes the phone's new language when it changes", async () => {
    const { write, hook } = await mount({ stored: 'en', held: false });
    await act(async () => undefined);
    expect(write).not.toHaveBeenCalled();
    phone.language = 'ar';
    await hook.rerender({ stored: 'en', held: false });
    await act(async () => undefined);
    expect(write.mock.calls).toEqual([['ar']]);
  });

  it('sends nothing while held, and writes once it is settled', async () => {
    const { write, hook } = await mount({ stored: 'ar', held: true });
    await act(async () => undefined);
    expect(write).not.toHaveBeenCalled();
    await hook.rerender({ stored: 'ar', held: false });
    await act(async () => undefined);
    expect(write.mock.calls).toEqual([['en']]);
  });

  it('ignores a refusal quietly and never sends the same write again by itself', async () => {
    const write = jest.fn(async (_locale: string): Promise<undefined> => {
      throw new Error('ACCOUNT_RESTRICTED');
    });
    const { hook } = await mount({ stored: 'ar', held: false }, write);
    await act(async () => undefined);
    for (let again = 0; again < 5; again += 1) {
      await hook.rerender({ stored: 'ar', held: false });
      await act(async () => undefined);
    }
    expect(write).toHaveBeenCalledTimes(1);
  });
});
