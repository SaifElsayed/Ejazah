// T084 (FR-AUTH-8, FR-PROFILE-1, R-GENDER-6): the student's profile editor against
// StudentProfileEditor, in both languages. The name is edited and saved through
// `account.updateProfile`; the photo is picked from the gallery or the camera (T193) and uploaded at
// once through `POST /uploads/photos`, the avatar showing the link the upload answers; the date of birth and the
// gender are shown locked, with the support hint, and no input of either is ever sent.
// R2 T210 (SRS DEC-134; frame «الملف الشخصي»): the editor holds the photo and the name, with
// «يراه معلموك.» under it; the date of birth and the gender moved to «إعدادات الحساب».
import type { MeOutput } from '@ijazah/contracts';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, screen, waitFor } from '@testing-library/react-native';

import { inBothDirections, nodesOf, renderIn } from '../../../design/primitives/__tests__/harness';
import { type MessageKey, translate } from '../../../i18n';
import { ME_QUERY_KEY } from '../../../lib/account';
import { CameraRefused } from '../../../lib/files';
import { setSession } from '../../../lib/session';
import { apiError, fakeApi, tokens } from '../../shared/__tests__/api-double';
import { StudentProfileEditor } from './index';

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
// The account's entry carries the deletion, whose proof loads the providers' native modules.
jest.mock('../../shared/auth/providers', () => ({ nativeIdentity: jest.fn() }));

const me: MeOutput = {
  userId: '0193a6f0-0000-7000-8000-000000000001',
  role: 'student',
  displayName: 'أمل حسن',
  email: 'amal@example.com',
  gender: 'female',
  dateOfBirth: '2004-03-12',
  preferredLanguage: 'ar',
  timezone: 'Africa/Cairo',
  signInMethod: 'google',
  memberSince: '2026-02-02T09:00:00Z',
  accountStatus: 'active',
  landing: 'student_home',
};

const PICKED = { uri: 'file:///cache/me.jpg', name: 'IMG_0001.jpg', mimeType: 'image/jpeg' };
const NEW_PHOTO = 'https://files.ijazah.test/photos/new.jpg?signature=1';

const said = (direction: 'rtl' | 'ltr', key: MessageKey) =>
  translate(direction === 'rtl' ? 'ar' : 'en', key);
const ar = (key: MessageKey) => translate('ar', key);

let queries: QueryClient;
function withAccount(account: MeOutput = me) {
  queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  queries.setQueryData(ME_QUERY_KEY, account);
  mockApi.api.account.me.query.mockResolvedValue(account);
  return () => (
    <QueryClientProvider client={queries}>
      <StudentProfileEditor />
    </QueryClientProvider>
  );
}

const save = () => screen.getByRole('button', { name: ar('student.profile.save') });

beforeEach(async () => {
  mockApi = fakeApi();
  await mockApi.sessions.store.write(tokens);
  mockNavigate.mockReset();
  mockPick.mockReset();
  mockPick.mockResolvedValue(PICKED);
  setSession({ kind: 'signed-in', landing: 'student_home' });
});

describe('StudentProfileEditor', () => {
  it('draws the photo and the name to edit, and neither the birth date nor the gender (R2 T210)', async () => {
    await inBothDirections(withAccount(), (_rendered, direction) => {
      expect(screen.getByText(said(direction, 'student.profile.title'))).toBeTruthy();
      expect(
        screen.getByRole('link', { name: said(direction, 'student.profile.changePhoto') }),
      ).toBeTruthy();
      const name = screen.getByLabelText(said(direction, 'student.profile.name'));
      expect(name.props.value).toBe('أمل حسن');
      expect(name.props.editable).not.toBe(false);
      expect(screen.getByText(said(direction, 'student.profile.nameSeen'))).toBeTruthy();
      expect(screen.queryByLabelText(said(direction, 'student.profile.birthDate'))).toBeNull();
      expect(screen.queryByLabelText(said(direction, 'account.gender'))).toBeNull();
      expect(screen.queryByText(said(direction, 'student.profile.lockedHint'))).toBeNull();
      // The certificate name is entered at the first ijazah request, a later phase (R-HONEST).
      expect(screen.queryByText(said(direction, 'student.profile.nameHint'))).toBeNull();
    });
  });

  it('saves the name through account.updateProfile, reads the account again, and goes back', async () => {
    await renderIn('rtl', withAccount()());
    await fireEvent.changeText(screen.getByLabelText(ar('student.profile.name')), '  أمل حسن علي ');
    await fireEvent.press(save());
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('back'));
    expect(mockApi.api.account.updateProfile.mutate).toHaveBeenCalledWith({
      displayName: 'أمل حسن علي',
    });
    expect(mockApi.api.account.me.query).toHaveBeenCalled();
  });

  it('keeps «حفظ» disabled for a name the contract refuses', async () => {
    await renderIn('rtl', withAccount()());
    await fireEvent.changeText(screen.getByLabelText(ar('student.profile.name')), ' أ ');
    expect(save().props.accessibilityState).toMatchObject({ disabled: true });
  });

  it('goes back without a call when nothing changed', async () => {
    await renderIn('rtl', withAccount()());
    await fireEvent.press(save());
    await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith('back'));
    expect(mockApi.api.account.updateProfile.mutate).not.toHaveBeenCalled();
  });

  it('says a refused save in place and stays', async () => {
    mockApi.api.account.updateProfile.mutate.mockRejectedValueOnce(apiError('INTERNAL'));
    await renderIn('rtl', withAccount()());
    await fireEvent.changeText(screen.getByLabelText(ar('student.profile.name')), 'أمل علي');
    await fireEvent.press(save());
    expect(await screen.findByText(ar('common.state.actionError'))).toBeTruthy();
    expect(mockNavigate).not.toHaveBeenCalled();
  });

  // T193: «تغيير الصورة» opens a sheet, «معرض الصور» and «التقاط صورة».
  const choose = async (source: 'gallery' | 'camera') => {
    await fireEvent.press(screen.getByRole('link', { name: ar('student.profile.changePhoto') }));
    await fireEvent.press(screen.getByRole('button', { name: ar(`account.photo.${source}`) }));
  };

  it('opens the sheet, the gallery and the camera, and picks nothing until one is chosen', async () => {
    await inBothDirections(withAccount(), async (_rendered, direction) => {
      expect(screen.queryByText(said(direction, 'account.photo.gallery'))).toBeNull();
      await fireEvent.press(
        screen.getByRole('link', { name: said(direction, 'student.profile.changePhoto') }),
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
      const rendered = await renderIn('rtl', withAccount()());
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
      expect(mockApi.api.account.me.query).toHaveBeenCalled();
      expect(mockApi.api.account.updateProfile.mutate).not.toHaveBeenCalled();
    },
  );

  it('holds «حفظ» while the photo goes up', async () => {
    let finish: (photoUrl: string) => void = () => undefined;
    mockApi.value.client.uploadPhoto.mockReturnValueOnce(
      new Promise((resolve) => {
        finish = resolve;
      }),
    );
    await renderIn('rtl', withAccount()());
    await choose('gallery');
    await waitFor(() => expect(save().props.accessibilityState).toMatchObject({ disabled: true }));
    finish(NEW_PHOTO);
    await waitFor(() => expect(save().props.accessibilityState).toMatchObject({ disabled: false }));
  });

  it('uploads nothing when the picker is closed', async () => {
    mockPick.mockResolvedValue(null);
    await renderIn('rtl', withAccount()());
    await choose('gallery');
    await waitFor(() => expect(mockPick).toHaveBeenCalled());
    expect(mockApi.value.client.uploadPhoto).not.toHaveBeenCalled();
  });

  it('says a refused photo in place', async () => {
    mockApi.value.client.uploadPhoto.mockRejectedValueOnce(apiError('VALIDATION_FAILED'));
    await renderIn('rtl', withAccount()());
    await choose('gallery');
    expect(await screen.findByText(ar('common.state.actionError'))).toBeTruthy();
  });

  it.each([
    ['a refused camera', new CameraRefused(), 'common.state.cameraRefused'],
    ['a camera that does not open', new Error('no camera app'), 'common.state.actionError'],
  ] as const)('says %s in place', async (_name, error, key) => {
    mockPick.mockRejectedValueOnce(error);
    await renderIn('rtl', withAccount()());
    await choose('camera');
    expect(await screen.findByText(ar(key))).toBeTruthy();
    expect(mockApi.value.client.uploadPhoto).not.toHaveBeenCalled();
  });

  // 002:T263 (SRS DEC-172): the photo taken off the account, and opened over the whole screen.
  describe('a photo already set (T263)', () => {
    const PHOTO = 'https://files.ijazah.test/photos/mine.jpg?signature=1';
    const withPhoto = () => withAccount({ ...me, photoUrl: PHOTO })();
    const button = (key: MessageKey) => screen.getByRole('button', { name: ar(key) });
    const photosOf = (rendered: Awaited<ReturnType<typeof renderIn>>) =>
      nodesOf(rendered)
        .filter((node) => node.type === 'Image')
        .map((node) => (node.props['source'] as { uri?: string }).uri);
    const askToRemove = async () => {
      await fireEvent.press(screen.getByRole('link', { name: ar('student.profile.changePhoto') }));
      await fireEvent.press(button('account.photo.remove'));
    };

    it('takes it off the account once «حذف» is pressed, and draws the initials', async () => {
      const rendered = await renderIn('rtl', withPhoto());
      expect(photosOf(rendered)).toEqual([PHOTO]);
      await askToRemove();
      expect(mockApi.api.account.removePhoto.mutate).not.toHaveBeenCalled();
      expect(screen.getByText(ar('account.photo.removeTitle'))).toBeTruthy();
      await fireEvent.press(button('common.action.delete'));
      await waitFor(() => expect(photosOf(rendered)).toEqual([]));
      expect(mockApi.api.account.removePhoto.mutate).toHaveBeenCalledTimes(1);
      expect(mockApi.api.account.me.query).toHaveBeenCalled();
      expect(screen.queryByText(ar('account.photo.removeTitle'))).toBeNull();
      expect(screen.queryByRole('button', { name: ar('account.photo.view') })).toBeNull();
    });

    it('«إلغاء» leaves it', async () => {
      const rendered = await renderIn('rtl', withPhoto());
      await askToRemove();
      await fireEvent.press(button('common.action.cancel'));
      expect(screen.queryByText(ar('account.photo.removeTitle'))).toBeNull();
      expect(photosOf(rendered)).toEqual([PHOTO]);
      expect(mockApi.api.account.removePhoto.mutate).not.toHaveBeenCalled();
    });

    it('says a refused removal in place and keeps the photo', async () => {
      mockApi.api.account.removePhoto.mutate.mockRejectedValueOnce(apiError('INTERNAL'));
      const rendered = await renderIn('rtl', withPhoto());
      await askToRemove();
      await fireEvent.press(button('common.action.delete'));
      expect(await screen.findByText(ar('common.state.actionError'))).toBeTruthy();
      expect(photosOf(rendered)).toEqual([PHOTO]);
      expect(save().props.accessibilityState).toMatchObject({ disabled: false });
    });

    it('opens it over the whole screen in both directions; the arrow closes it', async () => {
      await inBothDirections(withPhoto, async (rendered, direction) => {
        await fireEvent.press(
          screen.getByRole('button', { name: said(direction, 'account.photo.view') }),
        );
        expect(
          screen.getByRole('image', { name: said(direction, 'account.photo.yours') }).props[
            'source'
          ],
        ).toEqual({ uri: PHOTO });
        const backs = screen.getAllByRole('button', { name: said(direction, 'common.a11y.back') });
        await fireEvent.press(backs[backs.length - 1]!);
        expect(photosOf(rendered)).toEqual([PHOTO]);
        expect(mockNavigate).not.toHaveBeenCalled();
      });
    });

    it('one that cannot be read says so; the retry reads its link again (T269)', async () => {
      await inBothDirections(withPhoto, async (_rendered, direction) => {
        await fireEvent.press(
          screen.getByRole('button', { name: said(direction, 'account.photo.view') }),
        );
        const photo = () =>
          screen.queryByRole('image', { name: said(direction, 'account.photo.yours') });
        await fireEvent(photo()!, 'error');
        expect(photo()).toBeNull();
        expect(screen.getByText(said(direction, 'account.photo.failed'))).toBeTruthy();
        mockApi.api.account.me.query.mockClear();
        await fireEvent.press(
          screen.getByRole('button', { name: said(direction, 'common.action.retry') }),
        );
        expect(photo()).not.toBeNull();
        expect(mockApi.api.account.me.query).toHaveBeenCalled();
      });
    });

    it('its pencil opens the same sheet', async () => {
      await renderIn('rtl', withPhoto());
      await fireEvent.press(button('account.photo.view'));
      await fireEvent.press(button('student.profile.changePhoto'));
      expect(screen.queryByRole('image', { name: ar('account.photo.yours') })).toBeNull();
      expect(button('account.photo.gallery')).toBeTruthy();
    });
  });

  it('with no photo there is nothing to open and nothing to remove (T263)', async () => {
    await renderIn('rtl', withAccount()());
    expect(screen.queryByRole('button', { name: ar('account.photo.view') })).toBeNull();
    await fireEvent.press(screen.getByRole('link', { name: ar('student.profile.changePhoto') }));
    expect(screen.queryByRole('button', { name: ar('account.photo.remove') })).toBeNull();
  });
});
