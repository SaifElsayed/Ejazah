// T058, T059 (FR-151, FR-150, FR-153): one PDF of an application or a credential. Empty, it is the
// upload target; tapped, the system picker opens for a PDF, the file is uploaded at once
// (`POST /uploads/documents`) and the row shows its name and size, as the picker reported them,
// with an action to remove it, or to replace it where a document is required. An upload in flight
// shows a spinner; a refused one says so in place, and the person picks again. The name and the
// size stay on the device: the server knows the document by its id.
// Deep review 3, L7-1 (as the chat's files, 004:T086, T087): a file over `uploadMaxBytes` is refused
// before it is read, the hint names that limit, and what the server refuses is said in its own words.
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { View } from 'react-native';

import { Banner, List, Spinner, UploadRow } from '../../../design/primitives';
import { tokens } from '../../../design/tokens';
import { useT } from '../../../i18n';
import { useApi } from '../../../lib/api';
import { type DocumentKind, errorCodeOf } from '../../../lib/client';
import { type ErrorMessage, genericErrorKey } from '../../../lib/error-message';
import { type PickedFile, pickPdf } from '../../../lib/files';
import { useFormatters } from '../../../lib/formatters';
import { FileTooLarge } from '../chat/errors';

/** A PDF the person picked and uploaded: the server's id, and what the row shows. */
export interface UploadedPdf {
  readonly documentId: string;
  readonly name: string;
  readonly sizeBytes: number;
}

const BYTES_PER_KILOBYTE = 1024;
const BYTES_PER_MEGABYTE = BYTES_PER_KILOBYTE * BYTES_PER_KILOBYTE;
/** One decimal of a megabyte, as the boards draw it («2.4 م.ب»). */
const TENTHS = 10;

/** A file's size in the page's language: kilobytes under one megabyte, megabytes from there. */
export function useFileSize(): (sizeBytes: number) => string {
  const t = useT();
  const format = useFormatters();
  return (sizeBytes) =>
    sizeBytes < BYTES_PER_MEGABYTE
      ? t('common.unit.kilobytes', {
          size: format.number(Math.max(1, Math.round(sizeBytes / BYTES_PER_KILOBYTE))),
        })
      : t('common.file.sizeMb', {
          size: format.number(Math.round((sizeBytes / BYTES_PER_MEGABYTE) * TENTHS) / TENTHS),
        });
}

/** One document's upload: what its row says before a file, and the file sent within the limit. */
export function useDocumentUpload(kind: DocumentKind, plainHint: string) {
  const t = useT();
  const { client } = useApi();
  const size = useFileSize();
  const config = useQuery({
    queryKey: ['platform', 'publicConfig'],
    queryFn: () => client.publicConfig(),
  });
  const limit = config.data?.uploadMaxBytes;
  return {
    /** «PDF فقط، حتى {size}»; the row's own hint while the limit is not known. */
    hint: limit === undefined ? plainHint : t('common.file.pdfUpTo', { size: size(limit) }),
    /** The uploaded document's id. */
    async send(picked: PickedFile): Promise<string> {
      // Before the upload reads the file: one over the limit could take the phone's whole memory.
      const { uploadMaxBytes } = await client.publicConfig();
      if (uploadMaxBytes !== undefined && picked.sizeBytes > uploadMaxBytes) {
        throw new FileTooLarge();
      }
      return client.uploadDocument(kind, picked);
    },
  };
}

/** The words of a failed document: over the limit, not a PDF by its content, or any other failure. */
export function documentErrorMessage(error: unknown): ErrorMessage {
  const code = errorCodeOf(error);
  if (error instanceof FileTooLarge || code === 'PAYLOAD_TOO_LARGE') {
    return { key: 'chat.thread.tooLarge' };
  }
  if (code === 'VALIDATION_FAILED') return { key: 'common.file.notPdf' };
  return genericErrorKey(error, 'common.state.actionError');
}

export function PdfField({
  kind,
  file,
  label,
  hint,
  onChange,
}: {
  readonly kind: DocumentKind;
  readonly file: UploadedPdf | undefined;
  /** What the document is; T260: the upload row's title, before a file and after it. */
  readonly label: string;
  /** What it may be («ملف PDF»), until a file is picked. */
  readonly hint: string;
  readonly onChange: (file: UploadedPdf | undefined) => void;
}) {
  const t = useT();
  const upload = useDocumentUpload(kind, hint);
  const size = useFileSize();
  const [state, setState] = useState<'idle' | 'uploading' | ErrorMessage>('idle');

  async function choose(): Promise<void> {
    const picked = await pickPdf();
    if (picked === null) return;
    setState('uploading');
    try {
      const documentId = await upload.send(picked);
      setState('idle');
      onChange({ documentId, name: picked.name, sizeBytes: picked.sizeBytes });
    } catch (caught: unknown) {
      setState(documentErrorMessage(caught));
    }
  }

  return (
    <View style={{ gap: tokens.space['2'] }}>
      {state === 'uploading' ? (
        <View
          accessibilityRole="progressbar"
          accessibilityLabel={label}
          style={{ alignItems: 'center' }}
        >
          <Spinner size="sm" />
        </View>
      ) : (
        <List>
          <UploadRow
            title={label}
            hint={upload.hint}
            {...(file === undefined
              ? {}
              : {
                  file: t('common.file.nameAndSize', {
                    name: file.name,
                    size: size(file.sizeBytes),
                  }),
                  onRemove: () => onChange(undefined),
                })}
            onUpload={() => void choose()}
          />
        </List>
      )}
      {typeof state === 'object' ? (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(state.key, state.values)}
        </Banner>
      ) : null}
    </View>
  );
}
