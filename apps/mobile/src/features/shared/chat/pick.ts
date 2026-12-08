// T045 and T087 of specs/004-sessions (FR-489, as amended on 2026-12-08; ADR 0029): a file the person
// picks for the chat, of any type, from the phone's camera or its files; the server decides its type
// by content. The name is the one the chat shows (`POST /uploads/chat`'s `filename`); the file itself
// goes under a fixed name (`chatPart`, lib/client.ts). The size is the file system's, for the check
// against `uploadMaxBytes` before the file is read into memory (`useChatAttach`).
import * as DocumentPicker from 'expo-document-picker';
import { File } from 'expo-file-system';

import type { LocalChatFile } from '../../../lib/client';
import { takePhoto } from '../../../lib/files';

/** Where the attach sheet takes a file from. */
export type ChatFileSource = 'camera' | 'files';

/** A picked file: where it is, its name and its size, null when the file system gives none. */
export interface PickedChatFile extends LocalChatFile {
  readonly name: string;
  readonly sizeBytes: number | null;
}

/** Opens the camera, or the system picker for one file; null when the person cancels. */
export async function pickChatFile(source: ChatFileSource): Promise<PickedChatFile | null> {
  const picked = source === 'camera' ? await takePhoto() : await pickDocument();
  if (picked === null) return null;
  return { uri: picked.uri, name: picked.name, sizeBytes: new File(picked.uri).size };
}

async function pickDocument(): Promise<{ readonly uri: string; readonly name: string } | null> {
  const result = await DocumentPicker.getDocumentAsync({
    type: '*/*',
    copyToCacheDirectory: true,
    multiple: false,
  });
  return result.canceled ? null : (result.assets[0] ?? null);
}
