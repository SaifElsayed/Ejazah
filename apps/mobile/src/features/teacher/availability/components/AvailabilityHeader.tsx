// T022 (screens.md §13): the availability's header, «مواعيدي».
// 002:T245 (diff E G1; the owner's round 1, 20): «تتكرر كل أسبوع» under it once the slots are read, no
// city on the teacher's own times, and no button: «موعد» floats (`Fab`).
import { AppHeader } from '../../../../design/primitives';
import { useT } from '../../../../i18n';

export function AvailabilityHeader({ read = true }: { readonly read?: boolean }) {
  const t = useT();
  return (
    <AppHeader
      title={t('teacher.availability.title')}
      {...(read ? { subtitle: t('teacher.availability.subtitle') } : {})}
    />
  );
}
