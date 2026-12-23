// 005:T049 (T044; batch B item 12): the other party's name as the lists draw it. A deleted account
// keeps the role's stand-in, «معلم محذوف» or «طالب محذوف»; a party with no name that is not deleted
// (the name withheld after a gender correction, `displayNameOrNull: null`, `deleted: false`) reads
// «الاسم غير متاح», never «محذوف». A name is drawn as it is.
import { beforeEach, describe, expect, it } from '@jest/globals';
import { renderHook } from '@testing-library/react-native';

import { setLocale, translate } from '../i18n';
import { avatarNameOf, firstNameOf, untitledName, usePartyName, useTitledFor } from './party';

const nameOf = async () => (await renderHook(() => usePartyName())).result.current;

beforeEach(() => setLocale('ar'));

describe('the party’s name (005:T049)', () => {
  it('keeps the role’s stand-in for a deleted account', async () => {
    const name = await nameOf();
    expect(name({ displayNameOrNull: null, deleted: true }, 'teacher')).toBe('معلم محذوف');
    expect(name({ displayNameOrNull: null, deleted: true }, 'student')).toBe('طالب محذوف');
  });

  it('says the name is not available, not deleted, for a party with none that is not deleted', async () => {
    const name = await nameOf();
    for (const role of ['teacher', 'student'] as const) {
      expect(name({ displayNameOrNull: null, deleted: false }, role)).toBe('الاسم غير متاح');
    }
    setLocale('en');
    expect((await nameOf())({ displayNameOrNull: null, deleted: false }, 'teacher')).toBe(
      translate('en', 'common.party.unavailable'),
    );
  });

  it('draws a name as it is, and its letters for the avatar', async () => {
    expect((await nameOf())({ displayNameOrNull: 'أمينة', deleted: false }, 'teacher')).toBe(
      'أمينة',
    );
    expect(avatarNameOf({ displayNameOrNull: 'أمينة', deleted: false })).toBe('أمينة');
    expect(avatarNameOf({ displayNameOrNull: null, deleted: false })).toBe('');
  });
});

// 002:T235 (DC-A's follow-up, taken in DC-B): a name a teacher wrote with its title is not titled
// again, whichever way the title is written.
describe('the title before a teacher’s name (002:T235)', () => {
  const MARKS = /[\u2066-\u2069\u200E\u200F]/g;
  const titled = async (gender: 'female' | 'male', name: string) =>
    (await renderHook(() => useTitledFor(gender))).result.current(name).replace(MARKS, '');

  it.each([
    ['female', 'المعلمة هدى سالم'],
    ['female', 'معلمة هدى سالم'],
    ['female', 'المعلمه هدى سالم'],
    ['female', 'الشيخة هدى سالم'],
    ['female', 'الشيخه هدى سالم'],
    ['female', 'Muallimah Huda Salem'],
    ['female', "Mu'allimah Huda Salem"],
    ['female', 'muallima Huda Salem'],
    ['female', 'Shaykhah Huda Salem'],
    ['female', 'Shaykha Huda Salem'],
    ['female', 'Sheikha Huda Salem'],
    ['male', 'الشيخ أحمد المصري'],
    ['male', 'شيخ أحمد المصري'],
    ['male', 'Shaykh Ahmad'],
    ['male', 'Sheikh Ahmad'],
    ['male', 'Shaikh Ahmad'],
    ['male', 'SHEIKH Ahmad'],
  ] as const)('%s: «%s» stays as it is, in both languages', async (gender, name) => {
    for (const locale of ['ar', 'en'] as const) {
      setLocale(locale);
      expect(await titled(gender, name)).toBe(name);
    }
  });

  it('a first name that only looks like a title is titled', async () => {
    expect(await titled('female', 'شيخة المنصوري')).toBe('المعلمة شيخة المنصوري');
    expect(await titled('male', 'الشيخي أحمد')).toBe('الشيخ الشيخي أحمد');
    setLocale('en');
    expect(await titled('male', 'Sheikhan Ali')).toBe('Shaykh Sheikhan Ali');
    expect(await titled('female', 'هدى')).toBe('Muallimah هدى');
  });
});

// PR #185 r1, M16: the greeting says the title after «يا», so a title written in the name is left out.
describe('a teacher’s name without its written title (002:T265)', () => {
  it('leaves the title out, and any other name as it is', () => {
    expect(untitledName('المعلمة هدى سالم', 'female')).toBe('هدى سالم');
    expect(untitledName('الشيخ أحمد', 'male')).toBe('أحمد');
    expect(untitledName('Shaykh Ahmad', 'male')).toBe('Ahmad');
    expect(untitledName('شيخة سالم', 'female')).toBe('شيخة سالم');
    expect(untitledName('هدى سالم', 'female')).toBe('هدى سالم');
    expect(untitledName('الشيخ', 'male')).toBe('الشيخ');
  });
});

// T272 (the owner, 2026-12-23, on «السلام عليكم يا شيخ أحمد المصري» over two lines).
describe('the first name alone', () => {
  it.each([
    ['أحمد المصري', 'أحمد'],
    ['أحمد محمد علي محمد إبراهيم أحمد المصري', 'أحمد'],
    ['  هدى   سالم ', 'هدى'],
    ['مريم', 'مريم'],
    ['Ahmad El Masry', 'Ahmad'],
    ['', ''],
  ])('takes the first word of «%s»', (name, first) => {
    expect(firstNameOf(name)).toBe(first);
  });

  it.each([
    ['عبد الرحمن محمد علي', 'عبد الرحمن'],
    ['عبدالله سالم', 'عبدالله'],
    ['عبد رب النبي حسن', 'عبد رب النبي'],
    ['أبو بكر الصديق أحمد', 'أبو بكر'],
    ['أم كلثوم إبراهيم', 'أم كلثوم'],
    ['سيف الدين محمد', 'سيف الدين'],
    ['عطا الله', 'عطا الله'],
    ['فاطمة الزهراء علي', 'فاطمة الزهراء'],
    ['Abd El Rahman Ali', 'Abd El Rahman'],
    ['Abdul Rahman Ali', 'Abdul Rahman'],
    ['Abu Bakr Hassan', 'Abu Bakr'],
    ['Nour El-Din Ali', 'Nour El-Din'],
  ])('keeps a first name of more than one word whole: «%s»', (name, first) => {
    expect(firstNameOf(name)).toBe(first);
  });

  it.each([
    ['د. أحمد المصري', 'أحمد'],
    ['د/أحمد المصري', 'أحمد'],
    ['الدكتورة هدى سالم', 'هدى'],
    ['Dr. Ahmad Ali', 'Ahmad'],
    ['د.', 'د.'],
  ])('leaves out what is written before the name: «%s»', (name, first) => {
    expect(firstNameOf(name)).toBe(first);
  });
});
