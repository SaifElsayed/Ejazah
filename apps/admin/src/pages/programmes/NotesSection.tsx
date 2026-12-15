// 006:T049 (R4; SRS DEC-140; FR-795, FR-801; the owner's «أ» of 2026-12-15): the pair's assessment
// notes on the programme panel, as `programmes.get` answers them (`notes`; drawn only where an offer
// wrote them). Apart from the offer's section, which keeps the text sent with that offer. The text
// as it stands, its last edit and whether the student sees it; a hidden one since when and why; every
// edit newest first, with both texts and whether the earlier one stood hidden. One action by the
// state: the hide while shown, the undo while hidden (`programmes.hideNotes` / `.showNotes`, keyed, a
// reason, audited), each naming the edit the administrator read, so a text written since is refused.
import { useState } from 'react';

import { Badge, Button, KeyValue } from '../../design/components';
import { useLocale, useT } from '../../i18n';
import { UserText } from '../../i18n/UserText';
import { dayMonthYear, timeOfDay } from '../../lib/format';
import { panelTimeZone } from '../../lib/zone';
import { DecisionDialog } from '../gender/DecisionDialog';
import { type ProgrammeDetail, useProgrammeActions } from './queries';
import { notesFailure } from './words';

type Edit = NonNullable<ProgrammeDetail['notes']>['edits'][number];

/** The move asked, on the text read when its dialog opened (`textRead`). */
interface Moving {
  readonly move: 'hide' | 'show';
  readonly textRead: string;
}

export function NotesSection({ programme }: { readonly programme: ProgrammeDetail }) {
  const t = useT();
  const locale = useLocale();
  const zone = panelTimeZone();
  const actions = useProgrammeActions();
  const [moving, setMoving] = useState<Moving | null>(null);
  const notes = programme.notes ?? null;
  if (notes === null) return null;
  const at = (value: string) =>
    t('admin.common.dateTime', {
      date: dayMonthYear(value, locale, zone),
      time: timeOfDay(value, locale, zone),
    });
  const move = notes.hidden === null ? 'hide' : 'show';

  return (
    <section className="section" aria-label={t('admin.programme.notes.title')}>
      <h2 className="group-label">{t('admin.programme.notes.title')}</h2>
      <p className="text-caption tone-muted">{t('admin.programme.notes.explain')}</p>
      <span className="row wrap gap-2">
        <Badge
          label={t(
            notes.hidden === null ? 'admin.programme.notes.shown' : 'admin.programme.notes.hidden',
          )}
          tone={notes.hidden === null ? 'success' : 'warning'}
        />
        <span className="text-caption tone-muted">
          {t('admin.programme.notes.editedAt', { date: at(notes.editedAt) })}
        </span>
      </span>
      <KeyValue
        items={[
          {
            label: t('admin.programme.notes.textLabel'),
            value: <UserText>{notes.text}</UserText>,
          },
          ...(notes.hidden === null
            ? []
            : [
                {
                  label: t('admin.programme.notes.hiddenReason'),
                  value: <UserText>{notes.hidden.reason}</UserText>,
                },
              ]),
        ]}
      />
      {notes.hidden === null ? null : (
        <p className="text-caption tone-muted">
          {t('admin.programme.notes.hiddenAt', { date: at(notes.hidden.hiddenAt) })}
        </p>
      )}
      <span className="row wrap gap-2">
        <Button
          label={t(`admin.programme.notes.${move}.action`)}
          icon={{ name: move === 'hide' ? 'eye-off' : 'eye' }}
          variant="secondary"
          onPress={() => setMoving({ move, textRead: notes.text })}
        />
      </span>
      {notes.edits.length === 0 ? null : (
        <>
          <h3 className="group-label">{t('admin.programme.notes.history.title')}</h3>
          <p className="text-caption tone-muted">{t('admin.programme.notes.history.note')}</p>
          <ul className="stack gap-4">
            {notes.edits.map((edit) => (
              <NoteEdit key={`${edit.editedAt} ${edit.newText}`} edit={edit} at={at} />
            ))}
          </ul>
        </>
      )}
      {moving === null ? null : (
        <DecisionDialog
          title={t(`admin.programme.notes.${moving.move}.title`, {
            student: programme.student.displayName,
          })}
          icon={moving.move === 'hide' ? 'eye-off' : 'eye'}
          tone="primary"
          effects={
            moving.move === 'hide'
              ? [
                  t('admin.programme.notes.hide.effects.student'),
                  t('admin.programme.notes.hide.effects.teacher'),
                  t('admin.programme.notes.hide.effects.next'),
                ]
              : [t('admin.programme.notes.show.effects.student')]
          }
          reasonLabel={t(`admin.programme.notes.${moving.move}.reasonLabel`)}
          confirm={t(`admin.programme.notes.${moving.move}.confirm`)}
          run={(reason, _extra, idempotencyKey) =>
            actions.moveNotes(moving.move, {
              enrollmentId: programme.enrollmentId,
              textRead: moving.textRead,
              reason,
              idempotencyKey,
            })
          }
          failureOf={notesFailure}
          onClose={() => setMoving(null)}
        />
      )}
    </section>
  );
}

/** One change of the notes: when, both texts (the first has none before it), and the hide it ended. */
function NoteEdit({ edit, at }: { readonly edit: Edit; readonly at: (value: string) => string }) {
  const t = useT();
  return (
    <li className="stack gap-1">
      <span className="row wrap gap-2">
        <span className="text-caption tone-muted">{at(edit.editedAt)}</span>
        {edit.oldHidden ? (
          <Badge label={t('admin.programme.notes.history.oldHidden')} tone="warning" />
        ) : null}
      </span>
      <KeyValue
        items={
          edit.oldText === null
            ? [
                {
                  label: t('admin.programme.notes.history.first'),
                  value: <UserText>{edit.newText}</UserText>,
                },
              ]
            : [
                {
                  label: t('admin.programme.notes.history.before'),
                  value: <UserText>{edit.oldText}</UserText>,
                },
                {
                  label: t('admin.programme.notes.history.after'),
                  value: <UserText>{edit.newText}</UserText>,
                },
              ]
        }
      />
    </li>
  );
}
