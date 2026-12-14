// T051 (FR-391, FR-393): `teacher.today` (T049) as «اليوم» calls it: the teacher's local day in the
// teacher's zone now, and its sessions by start, every status. Read again whenever the screen opens,
// which decides only on what it read since (`shared/states/fresh.ts`).
// 003:T139 (FR-391, FR-415): the same read answers «مطلوب منك», the hero and, on a day with no session,
// the next session and the 3 after it; each session's track by its name (`TRACK_LABEL`).
import type { PackageTrack, TeacherTodayOutput } from '@ijazah/contracts';
import { useQuery } from '@tanstack/react-query';

import type { MessageKey } from '../../../i18n';
import { useApi } from '../../../lib/api';

export const TEACHER_TODAY_QUERY_KEY = ['teacher', 'today'] as const;

/** A track's name on the teacher's home (the packages' and Explore's keys). */
export const TRACK_LABEL: Readonly<Record<PackageTrack, MessageKey>> = {
  recitation: 'common.track.recitation',
  ijazah_track: 'common.track.ijazahTrack',
};

export function useTeacherToday() {
  const { client } = useApi();
  return useQuery<TeacherTodayOutput>({
    queryKey: TEACHER_TODAY_QUERY_KEY,
    queryFn: () => client.api.teacher.today.query({}),
    refetchOnMount: 'always',
  });
}
