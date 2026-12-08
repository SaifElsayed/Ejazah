// T193: the profile photo's two sources, through expo-image-picker. Each photo is re-encoded, so one
// in a type the photos route refuses (HEIC, WebP) is sent as a JPEG; the type is read off the file the
// library wrote, since the one it answers is the source's. (The camera's refusal: the chat's pick.spec.)
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { pickGalleryPhoto, takePhoto } from './files';

const mockLaunch = jest.fn<(from: string, options: unknown) => Promise<unknown>>();
jest.mock('expo-image-picker', () => ({
  launchCameraAsync: (options: unknown) => mockLaunch('camera', options),
  launchImageLibraryAsync: (options: unknown) => mockLaunch('gallery', options),
}));

beforeEach(() => {
  mockLaunch.mockReset();
});

const answering = (uri: string, mimeType: string) =>
  mockLaunch.mockResolvedValue({ canceled: false, assets: [{ uri, mimeType, fileName: 'own' }] });

describe('a photo of the gallery (T193)', () => {
  it.each([
    ['a JPEG', 'file:///cache/1.jpeg', 'image/jpeg', 'photo.jpg', 'image/jpeg'],
    ['a HEIC', 'file:///cache/1.heic', 'image/heic', 'photo.jpg', 'image/jpeg'],
    ['a WebP', 'file:///cache/1.webp', 'image/webp', 'photo.jpg', 'image/jpeg'],
    ['a PNG', 'file:///cache/1.png', 'image/png', 'photo.png', 'image/png'],
    ['a PNG by its answer alone', 'file:///cache/1.jpeg', 'image/png', 'photo.jpg', 'image/jpeg'],
  ])(
    'asks for one image, re-encoded, and hands back %s',
    async (_name, uri, own, name, mimeType) => {
      answering(uri, own);
      await expect(pickGalleryPhoto()).resolves.toEqual({ uri, name, mimeType });
      expect(mockLaunch.mock.calls).toEqual([
        ['gallery', { mediaTypes: ['images'], quality: 0.8 }],
      ]);
    },
  );

  it('is nothing when the person closes it', async () => {
    mockLaunch.mockResolvedValue({ canceled: true, assets: null });
    await expect(pickGalleryPhoto()).resolves.toBeNull();
    expect(mockLaunch).toHaveBeenCalledTimes(1);
  });
});

describe('a photo of the camera (T193)', () => {
  it('takes one, re-encoded, and hands it back as a JPEG', async () => {
    answering('file:///cache/2.jpeg', 'image/heic');
    await expect(takePhoto()).resolves.toEqual({
      uri: 'file:///cache/2.jpeg',
      name: 'photo.jpg',
      mimeType: 'image/jpeg',
    });
    expect(mockLaunch.mock.calls).toEqual([['camera', { mediaTypes: ['images'], quality: 0.8 }]]);
  });
});
