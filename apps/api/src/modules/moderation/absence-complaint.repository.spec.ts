// T060 of specs/004-sessions (FR-452; research R-322, «The complaint»; ERD §15 rule 46) — the
// complaint's two queries over a stand-in client, every branch: the insert writes an open
// `absence_complaint` raised by the student, with their text and no session, and answers its id,
// null when the database refuses it by the one-open rule
// (`disputes_one_open_complaint_per_enrollment_key`), any other refusal thrown as it is; the open
// complaint's read asks for the enrollment's one open complaint and answers its id, null for none.
// What the database itself refuses is `tests/db-integrity/absence-complaint.spec.ts`'.
import { describe, expect, it } from 'vitest';

import { openAbsenceComplaint } from './absence-complaint.service.js';
import { decidedComplaintsOf, openComplaintOf } from './absence-complaint.repository.js';

const COMPLAINT = '0199d0a0-0000-7000-8000-0000000000f1';
const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000000e1';
const STUDENT = '0199d0a0-0000-7000-8000-0000000000c1';
const REASON = 'غاب المعلم عن ثلاث حصص';

/** The adapter's refusal by the unique index `index`, as `db-errors.ts` reads it. */
function uniqueRefusal(index: string) {
  return {
    name: 'DriverAdapterError',
    cause: {
      originalCode: '23505',
      originalMessage: `duplicate key value violates unique constraint "${index}"`,
      constraint: { index },
    },
  };
}

type Tx = Parameters<typeof openAbsenceComplaint>[0];

function client({
  create = async () => ({ id: COMPLAINT }),
  found = null,
}: {
  create?: (args: unknown) => Promise<{ id: string }>;
  found?: { id: string } | null;
} = {}) {
  const asked: unknown[] = [];
  const stand = {
    dispute: {
      create: async (args: unknown) => {
        asked.push(['create', args]);
        return create(args);
      },
      findFirst: async (args: unknown) => {
        asked.push(['findFirst', args]);
        return found;
      },
    },
  };
  return { asked, tx: stand as unknown as Tx };
}

describe('openAbsenceComplaint', () => {
  it('inserts an open absence_complaint raised by the student, with no session, and answers its id', async () => {
    const { asked, tx } = client();
    expect(await openAbsenceComplaint(tx, ENROLLMENT, STUDENT, REASON)).toBe(COMPLAINT);
    expect(asked).toEqual([
      [
        'create',
        {
          data: {
            enrollmentId: ENROLLMENT,
            raisedByUserId: STUDENT,
            reason: REASON,
            kind: 'absence_complaint',
            status: 'open',
          },
          select: { id: true },
        },
      ],
    ]);
  });

  it('answers null when the one-open rule refuses it', async () => {
    const { tx } = client({
      create: async () => {
        throw uniqueRefusal('disputes_one_open_complaint_per_enrollment_key');
      },
    });
    expect(await openAbsenceComplaint(tx, ENROLLMENT, STUDENT, REASON)).toBeNull();
  });

  it('throws any other refusal as it is', async () => {
    const other = uniqueRefusal('disputes_one_open_per_session_key');
    const { tx } = client({
      create: async () => {
        throw other;
      },
    });
    await expect(openAbsenceComplaint(tx, ENROLLMENT, STUDENT, REASON)).rejects.toBe(other);
  });
});

describe('openComplaintOf', () => {
  it('reads the enrollment’s open complaint and answers its id', async () => {
    const { asked, tx } = client({ found: { id: COMPLAINT } });
    expect(await openComplaintOf(tx, ENROLLMENT)).toBe(COMPLAINT);
    expect(asked).toEqual([
      [
        'findFirst',
        {
          where: { enrollmentId: ENROLLMENT, kind: 'absence_complaint', status: 'open' },
          select: { id: true },
        },
      ],
    ]);
  });

  it('answers null when none is open', async () => {
    const { tx } = client();
    expect(await openComplaintOf(tx, ENROLLMENT)).toBeNull();
  });
});

// R3 004:T095 (SRS DEC-146; FR-453 as amended; the owner's Q-E1 (a) of 2026-12-14): each enrollment's
// latest decided complaint, with its resolution and the administrator's note, for the two parties'
// screens; one read for any number of enrollments, none while every complaint is still open.
describe('decidedComplaintsOf', () => {
  const OTHER_ENROLLMENT = '0199d0a0-0000-7000-8000-0000000000e2';
  const LATER = '0199d0a0-0000-7000-8000-0000000000f2';
  const DECIDED = new Date('2026-12-01T10:00:00.000Z');

  function reading(rows: readonly unknown[]) {
    const asked: unknown[] = [];
    const stand = {
      dispute: {
        findMany: async (args: unknown) => {
          asked.push(args);
          return rows;
        },
      },
    };
    return { asked, tx: stand as unknown as Parameters<typeof decidedComplaintsOf>[0] };
  }

  it('asks nothing for no enrollment', async () => {
    const { asked, tx } = reading([]);
    expect((await decidedComplaintsOf(tx, [])).size).toBe(0);
    expect(asked).toEqual([]);
  });

  it('asks each enrollment once for its closed complaints, newest first, and answers the latest of each', async () => {
    const { asked, tx } = reading([
      {
        id: LATER,
        enrollmentId: ENROLLMENT,
        status: 'dismissed',
        resolution: null,
        resolutionNotes: 'حضر المعلم في الحلقات المذكورة',
        resolvedAt: DECIDED,
      },
      {
        id: COMPLAINT,
        enrollmentId: ENROLLMENT,
        status: 'resolved',
        resolution: 'enrollment_ended',
        resolutionNotes: 'قديمة',
        resolvedAt: DECIDED,
      },
      {
        id: COMPLAINT,
        enrollmentId: OTHER_ENROLLMENT,
        status: 'resolved',
        resolution: 'enrollment_ended',
        resolutionNotes: 'ثبت الغياب',
        resolvedAt: DECIDED,
      },
    ]);
    const decided = await decidedComplaintsOf(tx, [ENROLLMENT, OTHER_ENROLLMENT, ENROLLMENT]);
    expect(Object.fromEntries(decided)).toEqual({
      [ENROLLMENT]: {
        complaintId: LATER,
        status: 'dismissed',
        note: 'حضر المعلم في الحلقات المذكورة',
        decidedAt: DECIDED,
      },
      [OTHER_ENROLLMENT]: {
        complaintId: COMPLAINT,
        status: 'resolved',
        resolution: 'enrollment_ended',
        note: 'ثبت الغياب',
        decidedAt: DECIDED,
      },
    });
    expect(asked).toEqual([
      {
        where: {
          enrollmentId: { in: [ENROLLMENT, OTHER_ENROLLMENT] },
          kind: 'absence_complaint',
          status: { in: ['resolved', 'dismissed'] },
        },
        orderBy: [{ enrollmentId: 'asc' }, { id: 'desc' }],
        select: {
          id: true,
          enrollmentId: true,
          status: true,
          resolution: true,
          resolutionNotes: true,
          resolvedAt: true,
        },
      },
    ]);
  });

  it('throws on a closed complaint with no note or no closing instant (a closing writes both)', async () => {
    const row = {
      id: COMPLAINT,
      enrollmentId: ENROLLMENT,
      status: 'dismissed',
      resolution: null,
      resolutionNotes: null,
      resolvedAt: DECIDED,
    };
    await expect(decidedComplaintsOf(reading([row]).tx, [ENROLLMENT])).rejects.toThrow(/note/);
    await expect(
      decidedComplaintsOf(reading([{ ...row, resolutionNotes: 'x', resolvedAt: null }]).tx, [
        ENROLLMENT,
      ]),
    ).rejects.toThrow(/note/);
  });
});
