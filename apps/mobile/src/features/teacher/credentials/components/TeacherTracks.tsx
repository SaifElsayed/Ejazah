// 002:T209 (the owner's «Approve all six», 1, 2026-12-14; frame «إجازاتي»): «مساراتك» beside the
// ijazahs, the tracks `teacher.profile.get` answers the teacher is shown on (the server decides:
// مسار الحفظ when chosen, مسار الإجازة only with an approved ijazah). Drawn in the frame's order,
// مسار الإجازة then مسار الحفظ. With no track, or an older server that sends none, nothing is drawn,
// the heading included: an empty heading says nothing the teacher can act on. No «مُجاز» (v1.1).
// 002:T246 (frame te69): «الملف العام» draws it too, with what each track is beside its name.
import type { PackageTrack } from '@ijazah/contracts';

import { List, ListRow, Section } from '../../../../design/primitives';
import { type MessageKey, useT } from '../../../../i18n';

const ORDER: readonly { readonly track: PackageTrack; readonly name: MessageKey }[] = [
  { track: 'ijazah_track', name: 'teacher.application.tracks.ijazahTrack' },
  { track: 'recitation', name: 'teacher.application.tracks.recitation' },
];

export function TeacherTracks({
  tracks,
  values = {},
}: {
  readonly tracks: readonly PackageTrack[] | undefined;
  /** What each track says at its row's end; a track without one says nothing. */
  readonly values?: Readonly<Partial<Record<PackageTrack, string>>>;
}) {
  const t = useT();
  const shown = ORDER.filter(({ track }) => tracks?.includes(track) === true);
  if (shown.length === 0) return null;
  return (
    <Section title={t('teacher.credentials.tracksTitle')}>
      <List>
        {shown.map(({ track, name }) => {
          const value = values[track];
          return (
            <ListRow key={track} label={t(name)} {...(value === undefined ? {} : { value })} />
          );
        })}
      </List>
    </Section>
  );
}
