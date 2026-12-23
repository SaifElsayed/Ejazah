// T158 (FR-PROFILE-1, FR-310): the teacher's public profile against ProfileEditor, in both
// languages: the display name, reached from the account tab's «الملف العام», is edited and saved
// through `account.updateProfile`, refused here as the contract refuses it; an unchanged name saves
// nothing.
//
// T023 (FR-310, FR-PROFILE-1, FR-PROFILE-7, R-GENDER-6): the profile `teacher.profile.get` answers.
// The bio and the qualification are saved through `teacher.profile.update`, and only they; a bio
// longer than BIO_MAX_LENGTH or an empty qualification cannot be sent. The photo is picked from the
// gallery or the camera (T193) and uploaded at once through `POST /uploads/photos`. The gender is shown with the
// support hint and no input of it is editable or ever sent. The board's subjects are not drawn.
// 002:T248 (frame te69; the owner's round 1, 19): «سنوات التدريس», a whole number from 0 to 60,
// optional: sent only when it changed, cleared when emptied, refused beyond its bounds.
import {
  BIO_MAX_LENGTH,
  QUALIFICATION_MAX_LENGTH,
  type TeacherProfileGetOutput,
  YEARS_TEACHING_MAX,
} from '@ijazah/contracts';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, screen, waitFor } from '@testing-library/react-native';

import { inBothDirections, nodesOf, renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, translate } from '../../../i18n';
import { CameraRefused } from '../../../lib/files';
import { setSession } from '../../../lib/session';
import { apiError, fakeApi, tokens } from '../../shared/__tests__/api-double';
import { ProfileEditor } from './index';

let mockApi = fakeApi();
jest.mock('../../../lib/api', () => ({ useApi: () => mockApi.value }));

const mockNavigate = jest.fn();
jest.mock('expo-router', () => ({
  router: {
    push: (route: unknown) => mockNavigate(route),
    replace: (route: unknown) => mockNavigate(route),
    back: () => mockNavigate('back'),
    canGoBack: () => true,
  },
}));

const mockPick = jest.fn<(source: string) => Promise<unknown>>();
jest.mock('../../../lib/files', () => ({
  ...jest.requireActual<typeof import('../../../lib/files')>('../../../lib/files'),
  pickGalleryPhoto: () => mockPick('gallery'),
  takePhoto: () => mockPick('camera'),
}));

const PHOTO = 'https://files.ijazah.test/photos/old.jpg?signature=0';
const NEW_PHOTO = 'https://files.ijazah.test/photos/new.jpg?signature=1';
const PICKED = { uri: 'file:///cache/me.jpg', name: 'IMG_0001.jpg', mimeType: 'image/jpeg' };

const profile: TeacherProfileGetOutput = {
  displayName: 'أحمد سالم',
  photoUrl: PHOTO,
  bio: 'أُدرّس القرآن منذ عشرين عامًا.',
  qualificationSummary: 'إجازة في رواية حفص عن عاصم',
  gender: 'male',
  published: true,
};

const said = (direction: 'rtl' | 'ltr', key: MessageKey) =>
  translate(direction === 'rtl' ? 'ar' : 'en', key);
const ar = (key: MessageKey) => translate('ar', key);

function withProfile(answer: TeacherProfileGetOutput = profile) {
  mockApi.api.teacher.profile.get.query.mockResolvedValue(answer);
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return () => (
    <QueryClientProvider client={queries}>
      <ProfileEditor />
    </QueryClientProvider>
  );
}

const save = () => screen.getByRole('button', { name: ar('common.action.save') });
const field = (key: MessageKey) => screen.getByLabelText(ar(key));
const loaded = () => screen.findByLabelText(ar('teacher.profile.displayName'));

beforeEach(async () => {
  mockApi = fakeApi();
  await mockApi.sessions.store.write(tokens);
  mockNavigate.mockReset();
  mockPick.mockReset();
  mockPick.mockResolvedValue(PICKED);
  setSession({ kind: 'signed-in', landing: 'teacher_home' });
});

describe('ProfileEditor', () => {
  it('draws the photo, the name, the bio and the qualification to edit, and the gender shown', async () => {
    await inBothDirections(withProfile(), async (rendered, direction) => {
      const name = await screen.findByLabelText(said(direction, 'teacher.profile.displayName'));
      expect(screen.getByText(said(direction, 'teacher.profile.title'))).toBeTruthy();
      expect(name.props.value).toBe('أحمد سالم');
      expect(name.props.editable).not.toBe(false);
      const bio = screen.getByLabelText(said(direction, 'teacher.profile.bio'));
      expect(bio.props.value).toBe(profile.bio);
      expect(bio.props.editable).not.toBe(false);
      const qualification = screen.getByLabelText(
        said(direction, 'teacher.profile.qualificationType'),
      );
      expect(qualification.props.value).toBe(profile.qualificationSummary);
      expect(qualification.props.editable).not.toBe(false);
      expect(
        screen.getByRole('link', { name: said(direction, 'teacher.profile.changePhoto') }),
      ).toBeTruthy();
      expect(
        nodesOf(rendered).some(
          (node) =>
            node.type === 'Image' && (node.props['source'] as { uri?: string }).uri === PHOTO,
        ),
      ).toBe(true);
      // Not in the contract (the owner's rule).
      expect(screen.queryByText(said(direction, 'teacher.profile.subjects'))).toBeNull();
      // 002:T248: empty while none is stored.
      const years = screen.getByLabelText(said(direction, 'teacher.profile.yearsTeaching'));
      expect(years.props.value).toBe('');
      expect(years.props.editable).not.toBe(false);
    });
  });

  // 002:T248 (te69; the owner's round 1, 19).
  describe('«سنوات التدريس» (002:T248)', () => {
    const YEARS = 'teacher.profile.yearsTeaching';
    const kept = { bio: profile.bio, qualificationSummary: profile.qualificationSummary };
    const saved = async (typed: string, answer: TeacherProfileGetOutput = profile) => {
      await renderIn('rtl', withProfile(answer)());
      await loaded();
      await fireEvent.changeText(field(YEARS), typed);
      await fireEvent.press(save());
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('back'));
      return mockApi.api.teacher.profile.update.mutate.mock.calls;
    };

    it('shows the stored years, and saves the new ones', async () => {
      await renderIn('rtl', withProfile({ ...profile, yearsTeaching: 12 })());
      await loaded();
      expect(field(YEARS).props.value).toBe('12');
      await fireEvent.changeText(field(YEARS), '13');
      await fireEvent.press(save());
      await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('back'));
      expect(mockApi.api.teacher.profile.update.mutate).toHaveBeenCalledWith({
        ...kept,
        yearsTeaching: 13,
      });
    });

    it.each([
      ['0', 0],
      [String(YEARS_TEACHING_MAX), YEARS_TEACHING_MAX],
      ['١٢', 12],
      [' 7 ', 7],
    ])('takes «%s»', async (typed, years) => {
      expect(await saved(typed)).toEqual([[{ ...kept, yearsTeaching: years }]]);
    });

    it('an emptied field clears them; one left empty sends nothing', async () => {
      expect(await saved('', { ...profile, yearsTeaching: 12 })).toEqual([
        [{ ...kept, yearsTeaching: null }],
      ]);
      mockApi.api.teacher.profile.update.mutate.mockClear();
      await cleanup();
      expect(await saved('')).toEqual([]);
    });

    it.each([String(YEARS_TEACHING_MAX + 1), '-1', '3.5', 'عشر', '1e1'])(
      'refuses «%s» and says the bounds',
      async (typed) => {
        await renderIn('rtl', withProfile()());
        await loaded();
        await fireEvent.changeText(field(YEARS), typed);
        expect(save().props.accessibilityState).toMatchObject({ disabled: true });
        expect(
          screen.getByText(
            translate('ar', 'teacher.profile.yearsTeachingRange', {
              min: 0,
              max: YEARS_TEACHING_MAX,
            }),
          ),
        ).toBeTruthy();
      },
    );
  });

  // 002:T246 (diff E G9; frame te69): «مساراتك», the ijazah track beside its approved riwayat.
  it('«مساراتك»: مسار الإجازة with the riwaya of each approved ijazah, then مسار الحفظ', async () => {
    const riwaya = (id: string, nameAr: string) => ({ id, nameAr, nameEn: id });
    const ijazah = (id: string, status: string, nameAr: string) => ({
      credentialId: id,
      subject: { id: 's', nameAr: 'حفظ القرآن', nameEn: 'Quran' },
      status,
      submittedAt: '2026-10-21T09:00:00.000Z',
      document: {},
      listedRiwaya: riwaya(id, nameAr),
    });
    mockApi.api.teacher.credentials.list.query.mockResolvedValue([
      ijazah('1', 'approved', 'حفص عن عاصم'),
      ijazah('2', 'pending', 'ورش عن نافع'),
      ijazah('3', 'approved', 'شعبة عن عاصم'),
    ]);
    await renderIn('rtl', withProfile({ ...profile, tracks: ['recitation', 'ijazah_track'] })());
    await loaded();
    expect(screen.getByText('مساراتك')).toBeTruthy();
    expect(screen.getByText('مسار الإجازة')).toBeTruthy();
    expect(await screen.findByText('حفص عن عاصم، شعبة عن عاصم')).toBeTruthy();
    expect(screen.getByText('مسار الحفظ')).toBeTruthy();
  });

  it('no «مساراتك» where the server answers no track', async () => {
    await renderIn('rtl', withProfile()());
    await loaded();
    expect(screen.queryByText('مساراتك')).toBeNull();
  });

  it.each([
    ['male', 'account.genders.male'],
    ['female', 'account.genders.female'],
  ] as const)(
    'shows the %s gender with the support hint and no way to edit it',
    async (gender, label) => {
      await inBothDirections(withProfile({ ...profile, gender }), async (_rendered, direction) => {
        const shown = await screen.findByLabelText(said(direction, 'teacher.profile.gender'));
        expect(shown.props.value).toBe(said(direction, label));
        expect(shown.props.editable).toBe(false);
        expect(screen.getByText(said(direction, 'teacher.profile.genderHint'))).toBeTruthy();
      });
    },
  );

  it('saves the name through account.updateProfile alone, reads the profile again, and goes back', async () => {
    await renderIn('rtl', withProfile()());
    await fireEvent.changeText(await loaded(), '  أحمد سالم علي ');
    await fireEvent.press(save());
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('back'));
    expect(mockApi.api.account.updateProfile.mutate).toHaveBeenCalledWith({
      displayName: 'أحمد سالم علي',
    });
    expect(mockApi.api.teacher.profile.update.mutate).not.toHaveBeenCalled();
    expect(mockApi.api.teacher.profile.get.query).toHaveBeenCalledTimes(2);
  });

  it('saves the bio and the qualification through teacher.profile.update alone, never a gender', async () => {
    await renderIn('rtl', withProfile()());
    await loaded();
    await fireEvent.changeText(field('teacher.profile.bio'), '  نبذة جديدة ');
    await fireEvent.changeText(field('teacher.profile.qualificationType'), ' إجازة في القراءات ');
    await fireEvent.press(save());
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('back'));
    expect(mockApi.api.teacher.profile.update.mutate).toHaveBeenCalledTimes(1);
    expect(mockApi.api.teacher.profile.update.mutate).toHaveBeenCalledWith({
      bio: 'نبذة جديدة',
      qualificationSummary: 'إجازة في القراءات',
    });
    expect(mockApi.api.account.updateProfile.mutate).not.toHaveBeenCalled();
  });

  it('saves the name and the bio, each through its own procedure', async () => {
    await renderIn('rtl', withProfile()());
    await fireEvent.changeText(await loaded(), 'أحمد علي');
    await fireEvent.changeText(field('teacher.profile.bio'), '');
    await fireEvent.press(save());
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('back'));
    expect(mockApi.api.account.updateProfile.mutate).toHaveBeenCalledWith({
      displayName: 'أحمد علي',
    });
    expect(mockApi.api.teacher.profile.update.mutate).toHaveBeenCalledWith({
      bio: '',
      qualificationSummary: profile.qualificationSummary,
    });
  });

  it(`cannot send a bio of ${BIO_MAX_LENGTH + 1} characters, and says why`, async () => {
    await renderIn('rtl', withProfile()());
    await loaded();
    await fireEvent.changeText(field('teacher.profile.bio'), 'ب'.repeat(BIO_MAX_LENGTH + 1));
    expect(save().props.accessibilityState).toMatchObject({ disabled: true });
    expect(
      screen.getByText(translate('ar', 'teacher.profile.bioTooLong', { max: BIO_MAX_LENGTH })),
    ).toBeTruthy();
    await fireEvent.press(save());
    expect(mockApi.api.teacher.profile.update.mutate).not.toHaveBeenCalled();
    await fireEvent.changeText(field('teacher.profile.bio'), 'ب'.repeat(BIO_MAX_LENGTH));
    expect(save().props.accessibilityState).toMatchObject({ disabled: false });
  });

  it('keeps «حفظ» disabled for an empty qualification or a name the contract refuses', async () => {
    await renderIn('rtl', withProfile()());
    await loaded();
    await fireEvent.changeText(field('teacher.profile.qualificationType'), '   ');
    expect(save().props.accessibilityState).toMatchObject({ disabled: true });
    await fireEvent.changeText(field('teacher.profile.qualificationType'), 'إجازة');
    await fireEvent.changeText(field('teacher.profile.displayName'), ' أ ');
    expect(save().props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('goes back without a call when nothing changed', async () => {
    await renderIn('rtl', withProfile()());
    await loaded();
    await fireEvent.press(save());
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('back'));
    expect(mockApi.api.account.updateProfile.mutate).not.toHaveBeenCalled();
    expect(mockApi.api.teacher.profile.update.mutate).not.toHaveBeenCalled();
  });

  it.each([
    ['the name', 'teacher.profile.displayName', 'أحمد علي'],
    ['the bio', 'teacher.profile.bio', 'نبذة أخرى'],
  ] as const)('says a refused save of %s in place and stays', async (_what, key, value) => {
    mockApi.api.account.updateProfile.mutate.mockRejectedValueOnce(apiError('INTERNAL'));
    mockApi.api.teacher.profile.update.mutate.mockRejectedValueOnce(apiError('INTERNAL'));
    await renderIn('rtl', withProfile()());
    await loaded();
    await fireEvent.changeText(field(key), value);
    await fireEvent.press(save());
    expect(await screen.findByText(ar('common.state.actionError'))).toBeTruthy();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  it('says the profile did not load, with a retry', async () => {
    mockApi.api.teacher.profile.get.query.mockRejectedValue(apiError('INTERNAL'));
    const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await renderIn(
      'rtl',
      <QueryClientProvider client={queries}>
        <ProfileEditor />
      </QueryClientProvider>,
    );
    expect(await screen.findByText(ar('common.state.loadError'))).toBeTruthy();
    expect(save().props.accessibilityState).toMatchObject({ disabled: true });
    mockApi.api.teacher.profile.get.query.mockResolvedValue(profile);
    await fireEvent.press(screen.getByRole('button', { name: ar('common.action.retry') }));
    expect(await loaded()).toBeTruthy();
  });

  it('takes the photo off the account, and reads the profile again (002:T263)', async () => {
    mockApi.api.teacher.profile.get.query.mockResolvedValue({
      ...profile,
      photoUrl: 'https://files.ijazah.test/photos/mine.jpg?signature=1',
    });
    const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await renderIn(
      'rtl',
      <QueryClientProvider client={queries}>
        <ProfileEditor />
      </QueryClientProvider>,
    );
    await loaded();
    const before = mockApi.api.teacher.profile.get.query.mock.calls.length;
    await fireEvent.press(screen.getByRole('link', { name: ar('teacher.profile.changePhoto') }));
    await fireEvent.press(screen.getByRole('button', { name: ar('account.photo.remove') }));
    await fireEvent.press(screen.getByRole('button', { name: ar('common.action.delete') }));
    await waitFor(() =>
      expect(mockApi.api.teacher.profile.get.query.mock.calls.length).toBeGreaterThan(before),
    );
    expect(mockApi.api.account.removePhoto.mutate).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: ar('account.photo.view') })).toBeNull();
  });

  // Deep review 3, L7-11.
  it('says the qualification’s limit under it once it is passed', async () => {
    const limit = translate('ar', 'teacher.profile.qualificationTooLong', {
      max: QUALIFICATION_MAX_LENGTH,
    });
    await renderIn('rtl', withProfile()());
    await loaded();
    const typed = async (length: number) =>
      fireEvent.changeText(field('teacher.profile.qualificationType'), 'أ'.repeat(length));
    await typed(QUALIFICATION_MAX_LENGTH);
    expect(screen.queryByText(limit)).toBeNull();
    await typed(QUALIFICATION_MAX_LENGTH + 1);
    expect(screen.getByText(limit)).toBeTruthy();
    expect(save().props.accessibilityState).toMatchObject({ disabled: true });
  });

  // PR #185 r3: a signed link ends with time, the one an upload answered too.
  const viewed = () => screen.queryByRole('image', { name: ar('account.photo.yours') });
  const failAndRetry = async () => {
    await fireEvent(viewed()!, 'error');
    await fireEvent.press(screen.getByRole('button', { name: ar('common.action.retry') }));
  };

  it('a photo that cannot be read: the retry reads the profile again and shows its new link', async () => {
    await renderIn('rtl', withProfile()());
    await loaded();
    await fireEvent.press(screen.getByRole('button', { name: ar('account.photo.view') }));
    const before = mockApi.api.teacher.profile.get.query.mock.calls.length;
    mockApi.api.teacher.profile.get.query.mockResolvedValue({ ...profile, photoUrl: NEW_PHOTO });
    await failAndRetry();
    expect(mockApi.api.teacher.profile.get.query.mock.calls.length).toBe(before + 1);
    await waitFor(() => expect(viewed()?.props['source']).toEqual({ uri: NEW_PHOTO }));
  });

  it('after an upload on the same visit, the retry leaves the upload’s dead link', async () => {
    const fresh = 'https://files.ijazah.test/photos/new.jpg?signature=2';
    await renderIn('rtl', withProfile()());
    await loaded();
    await choose('gallery');
    await waitFor(() => expect(save().props.accessibilityState).toMatchObject({ disabled: false }));
    await fireEvent.press(screen.getByRole('button', { name: ar('account.photo.view') }));
    expect(viewed()?.props['source']).toEqual({ uri: NEW_PHOTO });
    mockApi.api.teacher.profile.get.query.mockResolvedValue({ ...profile, photoUrl: fresh });
    await failAndRetry();
    await waitFor(() => expect(viewed()?.props['source']).toEqual({ uri: fresh }));
  });

  // T193: «تغيير الصورة» opens a sheet, «معرض الصور» and «التقاط صورة».
  const choose = async (source: 'gallery' | 'camera') => {
    await fireEvent.press(screen.getByRole('link', { name: ar('teacher.profile.changePhoto') }));
    await fireEvent.press(screen.getByRole('button', { name: ar(`account.photo.${source}`) }));
  };

  it('opens the sheet, the gallery and the camera, and picks nothing until one is chosen', async () => {
    await inBothDirections(withProfile(), async (_rendered, direction) => {
      await screen.findByLabelText(said(direction, 'teacher.profile.displayName'));
      expect(screen.queryByText(said(direction, 'account.photo.gallery'))).toBeNull();
      await fireEvent.press(
        screen.getByRole('link', { name: said(direction, 'teacher.profile.changePhoto') }),
      );
      for (const source of ['gallery', 'camera'] as const) {
        expect(
          screen.getByRole('button', { name: said(direction, `account.photo.${source}`) }),
        ).toBeTruthy();
      }
      expect(mockPick).not.toHaveBeenCalled();
    });
  });

  it.each(['gallery', 'camera'] as const)(
    'uploads a photo of the %s at once and shows it',
    async (source) => {
      const rendered = await renderIn('rtl', withProfile()());
      await loaded();
      await choose(source);
      await waitFor(() => expect(mockApi.value.client.uploadPhoto).toHaveBeenCalledWith(PICKED));
      expect(mockPick.mock.calls).toEqual([[source]]);
      await waitFor(() =>
        expect(
          nodesOf(rendered).some(
            (node) =>
              node.type === 'Image' && (node.props['source'] as { uri?: string }).uri === NEW_PHOTO,
          ),
        ).toBe(true),
      );
      expect(screen.queryByText(ar('account.photo.gallery'))).toBeNull();
      expect(mockApi.api.account.updateProfile.mutate).not.toHaveBeenCalled();
      expect(mockApi.api.teacher.profile.update.mutate).not.toHaveBeenCalled();
    },
  );

  it('holds «حفظ» while the photo goes up', async () => {
    let finish: (photoUrl: string) => void = () => undefined;
    mockApi.value.client.uploadPhoto.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await renderIn('rtl', withProfile()());
    await loaded();
    await choose('gallery');
    await waitFor(() => expect(save().props.accessibilityState).toMatchObject({ disabled: true }));
    finish(NEW_PHOTO);
    await waitFor(() => expect(save().props.accessibilityState).toMatchObject({ disabled: false }));
  });

  it('uploads nothing when the picker is closed', async () => {
    mockPick.mockResolvedValue(null);
    await renderIn('rtl', withProfile()());
    await loaded();
    await choose('gallery');
    await waitFor(() => expect(mockPick).toHaveBeenCalled());
    expect(mockApi.value.client.uploadPhoto).not.toHaveBeenCalled();
  });

  it('says a refused photo in place', async () => {
    mockApi.value.client.uploadPhoto.mockRejectedValueOnce(apiError('VALIDATION_FAILED'));
    await renderIn('rtl', withProfile()());
    await loaded();
    await choose('gallery');
    expect(await screen.findByText(ar('common.state.actionError'))).toBeTruthy();
  });

  it.each([
    ['a refused camera', new CameraRefused(), 'common.state.cameraRefused'],
    ['a camera that does not open', new Error('no camera app'), 'common.state.actionError'],
  ] as const)('says %s in place', async (_name, error, key) => {
    mockPick.mockRejectedValueOnce(error);
    await renderIn('rtl', withProfile()());
    await loaded();
    await choose('camera');
    expect(await screen.findByText(ar(key))).toBeTruthy();
    expect(mockApi.value.client.uploadPhoto).not.toHaveBeenCalled();
  });
});
