// 002:T235 (the owner's yes, round 1, 6; SRS §3.7.1, DEC-39): «الشيخ» before a male teacher's name
// and «المعلمة» before a female teacher's. Sessions are same-gender only, so the teacher's gender is
// the signed-in account's own (`account.me`). A name already starting with its title is not
// doubled; a deleted party keeps «معلم محذوف» and a withheld name «الاسم غير متاح», untitled.
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { renderHook } from '@testing-library/react-native';

import { setLocale } from '../i18n';
import { useTeacherName, useTeacherTitle } from './party';

let mockGender: 'male' | 'female' | undefined = 'male';
jest.mock('./account', () => ({
  useMe: () => ({ data: mockGender === undefined ? undefined : { gender: mockGender } }),
}));

/** Without the direction marks the translations isolate values with (T109). */
const plain = (text: string) => text.replace(/[\u2066-\u2069\u200E\u200F]/g, '');

const titleOf = async () => (await renderHook(() => useTeacherTitle())).result.current;
const nameOf = async () => (await renderHook(() => useTeacherName())).result.current;

beforeEach(() => {
  setLocale('ar');
  mockGender = 'male';
});

describe('the teacher’s title (002:T235)', () => {
  it('puts «الشيخ» before a male teacher’s name, by the viewer’s own gender', async () => {
    expect(plain((await titleOf())('أحمد المصري'))).toBe('الشيخ أحمد المصري');
    expect(plain((await nameOf())({ displayNameOrNull: 'أحمد المصري', deleted: false }))).toBe(
      'الشيخ أحمد المصري',
    );
  });

  it('puts «المعلمة» before a female teacher’s name', async () => {
    mockGender = 'female';
    expect(plain((await titleOf())('أمينة سالم'))).toBe('المعلمة أمينة سالم');
    expect(plain((await nameOf())({ displayNameOrNull: 'أمينة سالم', deleted: false }))).toBe(
      'المعلمة أمينة سالم',
    );
  });

  it('titles in English as well', async () => {
    setLocale('en');
    expect(plain((await titleOf())('Ahmad'))).toBe('Shaykh Ahmad');
    mockGender = 'female';
    expect(plain((await titleOf())('Amina'))).toBe('Muallimah Amina');
  });

  it('does not double a name already starting with its title, in either language', async () => {
    const title = await titleOf();
    expect(plain(title('الشيخ أحمد المصري'))).toBe('الشيخ أحمد المصري');
    expect(plain(title('Shaykh Ahmad'))).toBe('Shaykh Ahmad');
    mockGender = 'female';
    expect(plain((await titleOf())('المعلمة أمينة'))).toBe('المعلمة أمينة');
    // A name that only begins with the title's letters is still titled.
    mockGender = 'male';
    expect(plain((await titleOf())('الشيخوني'))).toBe('الشيخ الشيخوني');
  });

  it('keeps the stand-ins of a deleted party and a withheld name, untitled', async () => {
    const name = await nameOf();
    expect(name({ displayNameOrNull: null, deleted: true })).toBe('معلم محذوف');
    expect(name({ displayNameOrNull: null, deleted: false })).toBe('الاسم غير متاح');
  });

  it('draws the name as it is while the account is not read yet', async () => {
    mockGender = undefined;
    expect(plain((await titleOf())('أحمد'))).toBe('أحمد');
  });
});
