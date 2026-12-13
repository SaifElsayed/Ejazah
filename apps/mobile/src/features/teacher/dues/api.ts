// 003:T105 (DEC-89): `teacher.dues.get`, the teacher's own releases and his share of each refund, as
// «مستحقاتي» reads it. One query; nothing here writes. 003:T142: «وصلك» is its own paged read.
import type { TeacherDuesGetOutput, TeacherDuesPaidOutput } from '@ijazah/contracts';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';

import { useApi } from '../../../lib/api';

export const DUES_QUERY_KEY = ['teacher', 'dues'] as const;

export function useTeacherDues() {
  const { client } = useApi();
  return useQuery<TeacherDuesGetOutput>({
    queryKey: DUES_QUERY_KEY,
    queryFn: () => client.api.teacher.dues.get.query({}),
  });
}

/** 003:T142 (the owner's C1 (أ), 2026-12-13): «وصلك», `teacher.dues.paid` a page at a time. */
export function useTeacherDuesPaid() {
  const { client } = useApi();
  return useInfiniteQuery({
    queryKey: [...DUES_QUERY_KEY, 'paid'],
    queryFn: ({ pageParam }): Promise<TeacherDuesPaidOutput> =>
      client.api.teacher.dues.paid.query(pageParam === undefined ? {} : { cursor: pageParam }),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor,
  });
}
