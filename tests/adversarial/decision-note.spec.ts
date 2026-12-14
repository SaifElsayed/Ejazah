// R3 004:T095 of specs/004-sessions — the administration's note never reaches a third party (SRS
// DEC-146; FR-453, FR-476, FR-495 as amended; FR-496; R-GENDER-2, R-GENDER-4; the owner's decision
// of 2026-12-11). In both directions, on a fresh session pair of the requester's gender: the student
// raises a session dispute and a complaint through the real procedures; while both are open,
// neither party reads a note or an outcome; the world's administrator then closes each with its note
// (the columns T034's and T060's closings write), and both parties read the note with the outcome.
// A third party — another pair of the same gender, and the other gender's pair, from either party —
// is answered exactly as for an id that never existed, before and after.
import { randomUUID } from 'node:crypto';

import { describe, expect, it } from 'vitest';

import { type AppCaller, discoverySurface, type SessionPair } from './discovery-world.js';
import { directions, expectAnswersAsNonexistent } from './procedure-harness.js';

const HOLDS = 'R-GENDER-2, R-GENDER-4, FR-453, FR-476, FR-495, FR-496, DEC-146';
const ATTACK_TIMEOUT_MS = 180_000;
const DISPUTE_NOTE = 'راجعت الإدارة سجل الحلقة وأعادت تصنيفها';
const COMPLAINT_NOTE = 'حضر المعلم في الحلقات المذكورة';

const partiesOf = (pair: SessionPair) => [pair.student, pair.teacher] as const;

/** Neither the session's dispute nor the enrollment's complaint is served to `caller`. */
async function expectNothingServed(caller: AppCaller, pair: SessionPair): Promise<void> {
  await expectAnswersAsNonexistent(
    () => caller.sessions.get({ sessionId: pair.sessions.ended }),
    () => caller.sessions.get({ sessionId: randomUUID() }),
  );
  await expectAnswersAsNonexistent(
    () => caller.sessions.complaint.decision({ enrollmentId: pair.enrollmentId }),
    () => caller.sessions.complaint.decision({ enrollmentId: randomUUID() }),
  );
}

describe(
  `the administration's note to the two parties only (R3 T095; ${HOLDS})`,
  {
    tags: ['database'],
    timeout: ATTACK_TIMEOUT_MS,
  },
  () => {
    for (const direction of directions) {
      it(`no note before the decision, the note to both parties after it, nothing to a third party: ${direction.name}`, async () => {
        const surface = await discoverySurface();
        const [own, stranger, theirs] = await Promise.all([
          surface.freshSessionPair(direction.requester),
          surface.freshSessionPair(direction.requester),
          surface.sessionPair(direction.other),
        ]);
        const thirdParties = [...partiesOf(stranger), ...partiesOf(theirs)];

        const { disputeId } = await own.student.caller.sessions.dispute.raise({
          sessionId: own.sessions.ended,
          reason: 'حضرت الحلقة كاملة',
          idempotencyKey: `note-${randomUUID()}`,
        });
        const { complaintId } = await own.student.caller.sessions.complaint.raise({
          enrollmentId: own.enrollmentId,
          reason: 'غاب المعلم عن حلقتين',
        });

        for (const party of partiesOf(own)) {
          const read = await party.caller.sessions.get({ sessionId: own.sessions.ended });
          expect(read.dispute?.status).toBe('open');
          expect(read.dispute?.note).toBeUndefined();
          expect(read.dispute?.outcome).toBeUndefined();
          expect(
            await party.caller.sessions.complaint.decision({ enrollmentId: own.enrollmentId }),
          ).toEqual({});
        }
        for (const party of thirdParties) await expectNothingServed(party.caller, own);

        await surface.closeCase(disputeId, {
          status: 'resolved',
          resolution: 're_marked',
          notes: DISPUTE_NOTE,
        });
        await surface.closeCase(complaintId, { status: 'dismissed', notes: COMPLAINT_NOTE });

        for (const party of partiesOf(own)) {
          const read = await party.caller.sessions.get({ sessionId: own.sessions.ended });
          expect(read.dispute).toMatchObject({
            status: 'resolved',
            outcome: 'accepted',
            note: DISPUTE_NOTE,
          });
          const decided = await party.caller.sessions.complaint.decision({
            enrollmentId: own.enrollmentId,
          });
          expect(decided.decision).toMatchObject({ outcome: 'continued', note: COMPLAINT_NOTE });
        }
        for (const party of thirdParties) await expectNothingServed(party.caller, own);
      });
    }
  },
);
