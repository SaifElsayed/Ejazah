// 002:T260: the track's badge beside a package's name, unless that name is the track's own already.
import type { PackageTrack } from '@ijazah/contracts';

import { Badge } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { TRACK_LABEL } from '../tracks';

export function TrackTag({
  track,
  beside,
}: {
  readonly track: PackageTrack;
  /** The name it stands beside. */
  readonly beside: string;
}) {
  const t = useT();
  const label = t(TRACK_LABEL[track]);
  return label === beside ? null : (
    <Badge label={label} tone={track === 'ijazah_track' ? 'accent' : 'neutral'} />
  );
}
