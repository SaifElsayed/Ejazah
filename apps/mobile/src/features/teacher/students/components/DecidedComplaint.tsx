// R3 004:T095 of specs/004-sessions (SRS DEC-146; FR-453 as amended; the owner's decision of
// 2026-12-11 and E10 of 2026-12-14): the student's decided complaint of the teacher's absence on his
// enrollment screen, read from `sessions.complaint.decision` (either party reads it): the complaint
// closed with the enrollment going on, or the enrollment ended after it, then the administrator's
// note as «ملاحظة الإدارة: …». Nothing while none is decided. The student's twin is
// `student/enrollments/components/ComplaintPanel.tsx`; the two roles never import each other.
import type { SessionsComplaintDecisionOutput } from '@ijazah/contracts';
import { useQuery } from '@tanstack/react-query';

import { Card, Text } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { useApi } from '../../../../lib/api';

/** The enrollment's latest decided complaint, as the server answers it to a party. */
function useDecidedComplaint(enrollmentId: string) {
  const { client } = useApi();
  return useQuery<SessionsComplaintDecisionOutput>({
    queryKey: ['sessions', 'complaint', 'decision', enrollmentId] as const,
    queryFn: () => client.api.sessions.complaint.decision.query({ enrollmentId }),
  });
}

export function DecidedComplaint({ enrollmentId }: { readonly enrollmentId: string }) {
  const t = useT();
  const decision = useDecidedComplaint(enrollmentId).data?.decision;
  if (decision === undefined) return null;
  return (
    <Card variant="surface">
      <Text weight="medium">
        {t(
          decision.outcome === 'continued'
            ? 'teacher.enrollment.complaint.continued'
            : 'teacher.enrollment.complaint.ended',
        )}
      </Text>
      <Text tone="muted">{t('teacher.enrollment.complaint.note', { note: decision.note })}</Text>
    </Card>
  );
}
