// T058, T059 (FR-151, FR-150, FR-153): one PDF of an application or a credential. Empty, it is the
// upload target; tapped, the system picker opens for a PDF, the file is uploaded at once
// (`POST /uploads/documents`) and the row shows its name and size, as the picker reported them,
// with an action to remove it, or to replace it where a document is required. An upload in flight
// shows a spinner; a refused one says so in place, and the person picks again. The name and the
// size stay on the device: the server knows the document by its id.
import { useState } from 'react';
import { View } from 'react-native';

import { Banner, List, Spinner, UploadRow } from '../../../design/primitives';
import { tokens } from '../../../design/tokens';
import { useT } from '../../../i18n';
import { useApi } from '../../../lib/api';
import type { DocumentKind } from '../../../lib/client';
import { type ErrorMessage, genericErrorKey } from '../../../lib/error-message';
import { pickPdf } from '../../../lib/files';
import { useFormatters } from '../../../lib/formatters';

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
  const { client } = useApi();
  const size = useFileSize();
  const [state, setState] = useState<'idle' | 'uploading' | ErrorMessage>('idle');

  async function choose(): Promise<void> {
    const picked = await pickPdf();
    if (picked === null) return;
    setState('uploading');
    try {
      const documentId = await client.uploadDocument(kind, picked);
      setState('idle');
      onChange({ documentId, name: picked.name, sizeBytes: picked.sizeBytes });
    } catch (caught: unknown) {
      setState(genericErrorKey(caught, 'common.state.actionError'));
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
            hint={hint}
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
