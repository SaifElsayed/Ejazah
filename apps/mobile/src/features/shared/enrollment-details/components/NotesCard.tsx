// 002:T260 (FR-218; frame `NOTE`, app.js:329): «ملاحظات التقييم» as both roles read them: the text in a
// card, when it was last written, the teacher's edit inside it, and under the card who reads them.
import { useT } from '../../../../i18n';
import { Button, Card, Note, Section, Text } from '../../../../design/primitives';

export function NotesCard({
  title,
  text,
  edited,
  onEdit,
  note,
  warning,
}: {
  readonly title: string;
  readonly text: string;
  /** «آخر تعديل …». */
  readonly edited?: string;
  /** The teacher's own notes, while they may still be edited. */
  readonly onEdit?: (() => void) | undefined;
  /** Who reads them, or who writes them. */
  readonly note?: string;
  /** Said in place of `note`: the administration hid them. */
  readonly warning?: string | undefined;
}) {
  const t = useT();
  return (
    <Section title={title}>
      <Card>
        <Text variant="callout">{text}</Text>
        {edited === undefined ? null : (
          <Text variant="caption" tone="muted">
            {edited}
          </Text>
        )}
        {onEdit === undefined ? null : (
          <Button
            label={t('programme.notes.edit')}
            icon={{ name: 'pencil', size: 'sm' }}
            variant="secondary"
            size="md"
            layout="block"
            onPress={onEdit}
          />
        )}
      </Card>
      {warning === undefined ? (
        note === undefined ? null : (
          <Note>{note}</Note>
        )
      ) : (
        <Text variant="caption" tone="warning">
          {warning}
        </Text>
      )}
    </Section>
  );
}
