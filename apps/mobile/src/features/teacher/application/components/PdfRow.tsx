// 002:T243 (diff D #2, #3, #10; frames te5, te6, te12, `upl`): one PDF of the application as an upload
// row. Empty, «رفع» opens the picker; the PDF is uploaded at once and the row shows its name and
// size, as the picker reported them, with the check, over «استبدال», which picks another. An upload in
// flight shows a spinner; a refused one says so in place, and the person picks again. The name and
// the size stay on the device: the server knows the document by its id (`shared/documents`).
import { useState } from 'react';
import { View } from 'react-native';

import { Banner, Field, List, Spinner, TextLink, UploadRow } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useApi } from '../../../../lib/api';
import type { DocumentKind } from '../../../../lib/client';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { pickPdf } from '../../../../lib/files';
import { type UploadedPdf, useFileSize } from '../../../shared/documents';

/** «{الاسم} · {الحجم}», a picked file's one line. */
export function useFileLine(): (name: string, sizeBytes: number) => string {
  const t = useT();
  const size = useFileSize();
  return (name, sizeBytes) => t('common.file.nameAndSize', { name, size: size(sizeBytes) });
}

export function PdfRow({
  kind,
  file,
  title,
  hint,
  onChange,
}: {
  readonly kind: DocumentKind;
  readonly file: UploadedPdf | undefined;
  readonly title: string;
  readonly hint: string;
  readonly onChange: (file: UploadedPdf) => void;
}) {
  const t = useT();
  const { client } = useApi();
  const fileLine = useFileLine();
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

  const pick = () => void choose();
  return (
    <View style={{ gap: tokens.space['2'] }}>
      {state === 'uploading' ? (
        <View
          accessibilityRole="progressbar"
          accessibilityLabel={title}
          style={{ alignItems: 'center' }}
        >
          <Spinner size="sm" />
        </View>
      ) : (
        <List>
          <UploadRow
            title={title}
            hint={hint}
            {...(file === undefined ? {} : { file: fileLine(file.name, file.sizeBytes) })}
            onUpload={pick}
          />
        </List>
      )}
      {file === undefined || state === 'uploading' ? null : (
        <TextLink label={t('common.action.replace')} onPress={pick} />
      )}
      {typeof state === 'object' ? (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(state.key, state.values)}
        </Banner>
      ) : null}
    </View>
  );
}

/**
 * 002:T209: the identity document, one upload «وثيقة هويتك» with no choice of its type, over the note
 * of what the one PDF holds. Applying it has its heading «إثبات الهوية»; asked again, none.
 */
export function IdentityRow({
  file,
  heading = false,
  onChange,
}: {
  readonly file: UploadedPdf | undefined;
  readonly heading?: boolean;
  readonly onChange: (file: UploadedPdf) => void;
}) {
  const t = useT();
  const row = (
    <PdfRow
      kind="identity"
      file={file}
      title={t('teacher.application.documents.identityUpload')}
      hint={t('teacher.application.documents.identityPdf')}
      onChange={onChange}
    />
  );
  return (
    <View style={{ gap: tokens.space['5'] }}>
      {heading ? (
        <Field label={t('teacher.application.documents.identityTitle')}>{row}</Field>
      ) : (
        row
      )}
      <Banner icon={{ name: 'info' }} tone="info">
        {t('teacher.application.documents.identityNote')}
      </Banner>
    </View>
  );
}
