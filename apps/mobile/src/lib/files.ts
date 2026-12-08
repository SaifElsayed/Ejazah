// T058: a PDF the person picks from the device, for an upload (FR-151). The system picker is asked
// for PDFs only; the server decides the type again by the file's content (T020), so the filter is a
// convenience, not the check. The name and the size are the picker's, shown on the file row and
// never sent: the upload names every file `document.pdf` (`filePart` in client.ts), and the server
// stores no name (owner's decisions 2026-10-21, B11 and B11b). T084: the profile photo is picked the
// same way, JPEG or PNG only (the types `POST /uploads/photos` admits, decided again by content), so
// no image library is added, and sent as `photo.jpg` or `photo.png` (`photoPart`). T100: the `uri`
// here is never sent either; the upload reads the file's bytes from it (owner's decision 2026-10-27).
// 004:T087 (the owner's decisions of 2026-12-08): the camera, through expo-image-picker. It asks for
// the camera's permission itself, and a refusal is `CameraRefused`.
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';

import { type LocalFile, type LocalPhoto, UPLOAD_PHOTO_NAMES } from './client';

/** A picked PDF: where it is, its name and its size as the device reports them. */
export interface PickedFile extends LocalFile {
  readonly sizeBytes: number;
}

/** Opens the system picker for one PDF; null when the person cancels. */
export async function pickPdf(): Promise<PickedFile | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: 'application/pdf',
    copyToCacheDirectory: true,
    multiple: false,
  });
  const asset = result.canceled ? undefined : result.assets[0];
  if (asset === undefined) return null;
  return { uri: asset.uri, name: asset.name, sizeBytes: asset.size ?? 0 };
}

/** The image types the photos route admits (public-pages.md "The uploads route"). */
const PHOTO_TYPES = ['image/jpeg', 'image/png'];

/** Opens the system picker for one JPEG or PNG; null when the person cancels. */
export async function pickPhoto(): Promise<LocalPhoto | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: PHOTO_TYPES,
    copyToCacheDirectory: true,
    multiple: false,
  });
  const asset = result.canceled ? undefined : result.assets[0];
  if (asset === undefined) return null;
  return { uri: asset.uri, name: asset.name, mimeType: asset.mimeType ?? 'image/jpeg' };
}

/** The person, or the phone, does not let the app use the camera. */
export class CameraRefused extends Error {
  constructor() {
    super('The camera was refused');
    this.name = 'CameraRefused';
  }
}

/** expo-image-picker's code for a permission refused (its `UserRejectedPermissionsException`). */
const PERMISSION_REFUSED = 'ERR_USER_REJECTED_PERMISSIONS';

/** Below 1 the library re-encodes the photo, which keeps it well under the upload limit. */
const PHOTO_QUALITY = 0.8;

/**
 * Opens the camera for one photo; null when the person leaves it. The library writes a JPEG, so the
 * name and the type are ours: those it answers are the source's, not the written file's.
 */
export async function takePhoto(): Promise<LocalPhoto | null> {
  const result = await ImagePicker.launchCameraAsync({
    mediaTypes: ['images'],
    quality: PHOTO_QUALITY,
  }).catch((error: unknown) => {
    throw error instanceof Error && 'code' in error && error.code === PERMISSION_REFUSED
      ? new CameraRefused()
      : error;
  });
  const asset = result.canceled ? undefined : result.assets[0];
  if (asset === undefined) return null;
  return { uri: asset.uri, name: UPLOAD_PHOTO_NAMES.jpeg, mimeType: 'image/jpeg' };
}
