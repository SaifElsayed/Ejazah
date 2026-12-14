// 003:T137 RED STUB: the home's read.
import type { EnrollmentsHomeOutput } from '@ijazah/contracts';
import { useQuery } from '@tanstack/react-query';

export const STUDENT_HOME_QUERY_KEY = ['student', 'home'] as const;

export function useStudentHome() {
  return useQuery<EnrollmentsHomeOutput>({
    queryKey: STUDENT_HOME_QUERY_KEY,
    queryFn: () => Promise.reject(new Error('stub')),
  });
}
