// T045 and T087 of specs/004-sessions (FR-489, as amended on 2026-12-08): what the chat's attach sheet
// hands back. «الملفات» asks the system for one document of any type; «الكاميرا» takes one photo. Each
// is where the file is, the name the chat shows and its size as the file system gives it, never the
// picker's word; a cancel is nothing, and a camera refused says so.
import { beforeEach, describe, expect, it, jest } from '@jest/globals';

import { CameraRefused } from '../../../lib/files';
import { pickChatFile } from './pick';

const mockGetDocument = jest.fn<(options: unknown) => Promise<unknown>>();
jest.mock('expo-document-picker', () => ({
  getDocumentAsync: (options: unknown) => mockGetDocument(options),
}));

const mockLaunchCamera = jest.fn<(options: unknown) => Promise<unknown>>();
jest.mock('expo-image-picker', () => ({
  launchCameraAsync: (options: unknown) => mockLaunchCamera(options),
}));

const mockSizes = new Map<string, number>();
jest.mock('expo-file-system', () => ({
  File: class {
    readonly size: number | null;

    constructor(uri: string) {
      this.size = mockSizes.get(uri) ?? null;
    }
  },
}));

beforeEach(() => {
  mockGetDocument.mockReset();
  mockLaunchCamera.mockReset();
  mockSizes.clear();
});

describe('a file of the device (T087)', () => {
  it('asks for one document of any type and hands back its place, its name and its size', async () => {
    mockGetDocument.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///cache/notes.docx', name: 'ملاحظات.docx', size: 1 }],
    });
    mockSizes.set('file:///cache/notes.docx', 2048);
    await expect(pickChatFile('files')).resolves.toEqual({
      uri: 'file:///cache/notes.docx',
      name: 'ملاحظات.docx',
      sizeBytes: 2048,
    });
    expect(mockGetDocument).toHaveBeenCalledWith({
      type: '*/*',
      copyToCacheDirectory: true,
      multiple: false,
    });
    expect(mockLaunchCamera).not.toHaveBeenCalled();
  });

  it('has no size when the file system gives none', async () => {
    mockGetDocument.mockResolvedValue({
      canceled: false,
      assets: [{ uri: 'file:///cache/a.pdf', name: 'a.pdf' }],
    });
    await expect(pickChatFile('files')).resolves.toMatchObject({ sizeBytes: null });
  });

  it('is nothing when the person cancels', async () => {
    mockGetDocument.mockResolvedValue({ canceled: true, assets: null });
    await expect(pickChatFile('files')).resolves.toBeNull();
  });
});

describe('a photo of the camera (T087)', () => {
  it('takes one photo, re-encoded, and hands it back as photo.jpg with its size', async () => {
    mockLaunchCamera.mockResolvedValue({
      canceled: false,
      // The library reports the source's name, type and size, not those of the file it wrote.
      assets: [
        { uri: 'file:///cache/1.jpeg', fileName: 'x.heic', mimeType: 'image/heic', fileSize: 1 },
      ],
    });
    mockSizes.set('file:///cache/1.jpeg', 900_000);
    await expect(pickChatFile('camera')).resolves.toEqual({
      uri: 'file:///cache/1.jpeg',
      name: 'photo.jpg',
      sizeBytes: 900_000,
    });
    expect(mockLaunchCamera).toHaveBeenCalledWith({ mediaTypes: ['images'], quality: 0.8 });
    expect(mockGetDocument).not.toHaveBeenCalled();
  });

  it('is nothing when the person leaves the camera', async () => {
    mockLaunchCamera.mockResolvedValue({ canceled: true, assets: null });
    await expect(pickChatFile('camera')).resolves.toBeNull();
    expect(mockLaunchCamera).toHaveBeenCalledTimes(1);
  });

  it('says the camera was refused when the person refuses it', async () => {
    mockLaunchCamera.mockRejectedValue(
      Object.assign(new Error('User rejected permissions'), {
        code: 'ERR_USER_REJECTED_PERMISSIONS',
      }),
    );
    await expect(pickChatFile('camera')).rejects.toBeInstanceOf(CameraRefused);
  });

  it('hands on any other failure as it is', async () => {
    const failure = Object.assign(new Error('no camera app'), {
      code: 'ERR_MISSING_ACTIVITY_TO_HANDLE_INTENT',
    });
    mockLaunchCamera.mockRejectedValue(failure);
    await expect(pickChatFile('camera')).rejects.toBe(failure);
  });
});
