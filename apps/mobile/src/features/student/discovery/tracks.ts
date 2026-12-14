// T029: a track's name on the cards, the filter and its chip (FR-334, FR-335).
// 003:T135 (SRS DEC-131): the tabs' and the cards' names, «مسار الإجازة» and «مسار الحفظ».
import type { PackageTrack } from '@ijazah/contracts';

import type { MessageKey } from '../../../i18n';

export const TRACKS: readonly PackageTrack[] = ['recitation', 'ijazah_track'];

export const TRACK_LABEL: Readonly<Record<PackageTrack, MessageKey>> = {
  recitation: 'common.track.recitation',
  ijazah_track: 'common.track.ijazahTrack',
};

/** 003:T135: a track's name on Explore's tabs and cards. */
export const TAB_LABEL: Readonly<Record<PackageTrack, MessageKey>> = {
  recitation: 'student.discovery.tabs.recitation',
  ijazah_track: 'student.discovery.tabs.ijazahTrack',
};
