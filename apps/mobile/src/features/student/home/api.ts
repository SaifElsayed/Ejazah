// 003:T137 (FR-390, FR-415, FR-416): the student's home, one read (`enrollments.home`), the
// first-time home's «معلمون متاحون هذا الأسبوع» (`discovery.available`), and the routes its rows and
// cards open.
import type { DiscoveryAvailableOutput, EnrollmentsHomeOutput } from '@ijazah/contracts';
import { useQuery } from '@tanstack/react-query';

import { useApi } from '../../../lib/api';

export const STUDENT_HOME_QUERY_KEY = ['student', 'home'] as const;
export const AVAILABLE_TEACHERS_QUERY_KEY = ['student', 'home', 'available'] as const;

/** Explore, and a teacher's page from it. */
export const DISCOVERY_ROUTE = '/(student)/(tabs)/discovery';
export const TEACHER_PAGE_ROUTE = '/(student)/discovery/[teacherId]';

/** `enrollments.home`, read again each time the home opens. */
export function useStudentHome() {
  const { client } = useApi();
  return useQuery<EnrollmentsHomeOutput>({
    queryKey: STUDENT_HOME_QUERY_KEY,
    queryFn: () => client.api.enrollments.home.query({}),
    refetchOnMount: 'always',
  });
}

/**
 * `discovery.available`: the teachers free this week for the first-time home, read only while
 * `wanted` (the home answered no enrollment), again each time that home opens.
 */
export function useAvailableTeachers(wanted: boolean) {
  const { client } = useApi();
  return useQuery<DiscoveryAvailableOutput>({
    queryKey: AVAILABLE_TEACHERS_QUERY_KEY,
    queryFn: () => client.api.discovery.available.query({}),
    enabled: wanted,
    refetchOnMount: 'always',
  });
}
