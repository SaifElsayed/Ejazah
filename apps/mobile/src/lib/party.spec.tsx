// 005:T049 (T044; batch B item 12): the other party's name as the lists draw it. A deleted account
// keeps the role's stand-in, «معلم محذوف» or «طالب محذوف»; a party with no name that is not deleted
// (the name withheld after a gender correction, `displayNameOrNull: null`, `deleted: false`) reads
// «الاسم غير متاح», never «محذوف». A name is drawn as it is.
import { beforeEach, describe, expect, it } from '@jest/globals';
import { renderHook } from '@testing-library/react-native';

import { setLocale, translate } from '../i18n';
import { avatarNameOf, usePartyName } from './party';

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
