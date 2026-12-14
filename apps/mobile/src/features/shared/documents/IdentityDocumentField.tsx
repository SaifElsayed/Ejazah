// 002:T209 (FR-VERIFY-1 as amended, SRS DEC-131; the design notes' 46): the identity document is one
// upload, «وثيقة هويتك», with no choice of its type, and under it the note saying what the one PDF
// holds (both faces of the national ID, or the passport's data page). The teacher's application and
// «تأكيد الهوية» draw it the same way; each screen gives its own words.
import { View } from 'react-native';

import { Banner, Field } from '../../../design/primitives';
import { tokens } from '../../../design/tokens';
import { PdfField, type UploadedPdf } from './PdfField';

export function IdentityDocumentField({
  file,
  title,
  label,
  hint,
  note,
  onChange,
}: {
  readonly file: UploadedPdf | undefined;
  /** The field's heading («إثبات الهوية»), when the screen draws one. */
  readonly title?: string;
  /** The upload's label, «وثيقة هويتك». */
  readonly label: string;
  /** «ملف PDF». */
  readonly hint: string;
  /** What the one PDF holds. */
  readonly note: string;
  readonly onChange: (file: UploadedPdf | undefined) => void;
}) {
  const upload = (
    <PdfField kind="identity" file={file} label={label} hint={hint} onChange={onChange} />
  );
  return (
    <View style={{ gap: tokens.space['4'] }}>
      {title === undefined ? upload : <Field label={title}>{upload}</Field>}
      <Banner icon={{ name: 'info' }} tone="info">
        {note}
      </Banner>
    </View>
  );
}
