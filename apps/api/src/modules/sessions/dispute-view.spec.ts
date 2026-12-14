// T026 of specs/004-sessions/tasks.md — the dispute fields the parties' screens read (FR-473, FR-495;
// contracts/app-surface.md, `sessions.get`'s `dispute`, `canRaiseDispute` and `disputeClosesAt`, and
// the lists' `disputed`), at every boundary: the window's two ends to the second, each status, the
// latest dispute open or closed and by whom. The main session joins them to `sessions.get` and the
// lists at the integration (the B37 row of tasks.md's «Batches»).
import type { SessionStatus } from '@ijazah/contracts';
import { addSeconds } from '@ijazah/time';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { SessionDisputeState } from '../moderation/index.js';
import { createDisputeView, disputeFieldsOf, isDisputed } from './dispute-view.js';

const VIEWER = '0199d0a0-0000-7000-8000-00000000f001';
const OTHER = '0199d0a0-0000-7000-8000-00000000f002';
const DISPUTE = '0199d0a0-0000-7000-8000-00000000f0d1';
const ENDS_AT = new Date('2026-11-08T08:00:00Z');
const CLOSES_AT = '2026-11-11T08:00:00.000Z';
const INSIDE = new Date('2026-11-09T10:00:00Z');
const HOURS = 72;

const second = (at: Date | string, seconds: number) => new Date(addSeconds(new Date(at), seconds));
const fieldsAt = (status: SessionStatus, at: Date, latest?: SessionDisputeState) =>
  disputeFieldsOf({ status, endsAt: ENDS_AT }, latest, VIEWER, at, HOURS);

describe('disputeFieldsOf (T026)', () => {
  it('lets a settled session be disputed from its scheduled end to one second before the window closes, and no longer', () => {
    expect(fieldsAt('done', second(ENDS_AT, -1))).toEqual({
      canRaiseDispute: false,
      disputeClosesAt: CLOSES_AT,
    });
    for (const at of [ENDS_AT, INSIDE, second(CLOSES_AT, -1)]) {
      expect(fieldsAt('done', at), at.toISOString()).toEqual({
        canRaiseDispute: true,
        disputeClosesAt: CLOSES_AT,
      });
    }
    for (const at of [new Date(CLOSES_AT), second(CLOSES_AT, 1)]) {
      expect(fieldsAt('done', at), at.toISOString()).toEqual({
        canRaiseDispute: false,
        disputeClosesAt: CLOSES_AT,
      });
    }
  });

  it('lets each settled outcome, and a session still scheduled past its end, be disputed inside the window', () => {
    for (const status of [
      'scheduled',
      'done',
      'student_no_show',
      'teacher_no_show',
      'both_no_show',
    ] as const) {
      expect(fieldsAt(status, INSIDE).canRaiseDispute, status).toBe(true);
    }
  });

  it('never offers the raise for a session under review or disputed, which keep their window', () => {
    for (const status of ['under_threshold', 'provider_outage', 'disputed'] as const) {
      expect(fieldsAt(status, INSIDE), status).toEqual({
        canRaiseDispute: false,
        disputeClosesAt: CLOSES_AT,
      });
    }
  });

  it('gives a cancelled session neither the raise nor a window, by agreement or by an administrator', () => {
    for (const status of ['cancelled_by_agreement', 'cancelled_by_admin'] as const) {
      expect(fieldsAt(status, INSIDE), status).toEqual({ canRaiseDispute: false });
    }
  });

  // 003:T112 (the owner's Q-B (a)): a postponed session as a cancelled one.
  it('gives a postponed session neither the raise nor a window (003:T112)', () => {
    expect(fieldsAt('postponed', INSIDE)).toEqual({ canRaiseDispute: false });
  });

  it("names the latest dispute's state, whether the viewer raised it, and the window's close", () => {
    expect(
      fieldsAt('disputed', INSIDE, { disputeId: DISPUTE, status: 'open', raisedByUserId: VIEWER }),
    ).toEqual({
      dispute: { status: 'open', raisedByMe: true, closesAt: CLOSES_AT },
      canRaiseDispute: false,
      disputeClosesAt: CLOSES_AT,
    });
    expect(
      fieldsAt('disputed', INSIDE, { disputeId: DISPUTE, status: 'open', raisedByUserId: OTHER })
        .dispute,
    ).toEqual({ status: 'open', raisedByMe: false, closesAt: CLOSES_AT });
  });

  it('offers the raise again after a resolution while the window is open (G1), the resolved dispute still named', () => {
    for (const status of ['resolved', 'dismissed'] as const) {
      expect(
        fieldsAt('student_no_show', INSIDE, { disputeId: DISPUTE, status, raisedByUserId: OTHER }),
        status,
      ).toEqual({
        dispute: {
          status,
          raisedByMe: false,
          closesAt: CLOSES_AT,
          // R3 T095: a dismissal reads as not accepted (Q-E2 (a)).
          ...(status === 'dismissed' ? { outcome: 'not_accepted' } : {}),
        },
        canRaiseDispute: true,
        disputeClosesAt: CLOSES_AT,
      });
    }
  });

  it('reads a dispute with no raiser as not the viewer’s', () => {
    expect(
      fieldsAt('done', INSIDE, { disputeId: DISPUTE, status: 'resolved', raisedByUserId: null })
        .dispute?.raisedByMe,
    ).toBe(false);
  });
});

describe('isDisputed (T026, the lists’ `disputed`)', () => {
  it('is true for a disputed session only', () => {
    const statuses: SessionStatus[] = [
      'scheduled',
      'done',
      'student_no_show',
      'teacher_no_show',
      'both_no_show',
      'under_threshold',
      'provider_outage',
      'cancelled_by_agreement',
      'cancelled_by_admin',
      'disputed',
    ];
    expect(statuses.filter(isDisputed)).toEqual(['disputed']);
  });
});

describe('createDisputeView (T026)', () => {
  const tx = { tx: 'the read' } as unknown as Transaction;
  const SESSION_A = '0199d0a0-0000-7000-8000-00000000f0a1';
  const SESSION_B = '0199d0a0-0000-7000-8000-00000000f0a2';

  it('reads the window once, the database clock once and the latest disputes of all the sessions in one call', async () => {
    const asked: unknown[][] = [];
    const view = createDisputeView({
      settings: {
        read: async (key, schema) => {
          asked.push(['setting', key]);
          return schema.parse(HOURS);
        },
      },
      clock: async (handed) => {
        expect(handed).toBe(tx);
        asked.push(['clock']);
        return INSIDE;
      },
      latestOf: async (handed, ids) => {
        expect(handed).toBe(tx);
        asked.push(['latest', [...ids]]);
        return new Map([
          [SESSION_A, { disputeId: DISPUTE, status: 'open', raisedByUserId: VIEWER }],
        ]);
      },
    });

    const fields = await view.ofSessions(
      tx,
      [
        { id: SESSION_A, status: 'disputed', endsAt: ENDS_AT },
        { id: SESSION_B, status: 'done', endsAt: ENDS_AT },
      ],
      VIEWER,
    );

    expect(asked).toEqual([
      ['setting', 'dispute_window_hours'],
      ['clock'],
      ['latest', [SESSION_A, SESSION_B]],
    ]);
    expect(fields).toEqual(
      new Map([
        [
          SESSION_A,
          {
            dispute: { status: 'open', raisedByMe: true, closesAt: CLOSES_AT },
            canRaiseDispute: false,
            disputeClosesAt: CLOSES_AT,
          },
        ],
        [SESSION_B, { canRaiseDispute: true, disputeClosesAt: CLOSES_AT }],
      ]),
    );
  });

  it('asks nothing for no session', async () => {
    const view = createDisputeView({
      settings: { read: async () => Promise.reject(new Error('no setting is read')) },
      clock: async () => Promise.reject(new Error('no clock is read')),
      latestOf: async () => Promise.reject(new Error('no dispute is read')),
    });
    expect(await view.ofSessions(tx, [], VIEWER)).toEqual(new Map());
  });
});

// 003:T131 of specs/003-booking (Q-8c (a); the owner's «موافق» on item 7 (a), 2026-11-29): from the
// teacher's first joining of a make-up's room his raise is refused, so the screen offers it no more;
// the student's raise is unchanged.
describe('createDisputeView: the teacher who joined the make-up’s room (003:T131, Q-8c)', () => {
  const tx = { tx: 'the read' } as unknown as Transaction;
  const SESSION_A = '0199d0a0-0000-7000-8000-00000000f0a1';
  const TEACHER = '0199d0a0-0000-7000-8000-00000000f0b2';

  function viewOver(attended: ReadonlySet<string>, asked: unknown[][]) {
    return createDisputeView({
      settings: { read: async (_key, schema) => schema.parse(HOURS) },
      clock: async () => INSIDE,
      latestOf: async () => new Map(),
      attendedOf: async (_tx, ids, teacherUserId) => {
        asked.push([...ids, teacherUserId]);
        return attended;
      },
    });
  }

  it('offers the teacher no raise once he joined, and reads it for his sessions only', async () => {
    const asked: unknown[][] = [];
    const fields = await viewOver(new Set([SESSION_A]), asked).ofSessions(
      tx,
      [{ id: SESSION_A, status: 'teacher_no_show', endsAt: ENDS_AT, teacherUserId: TEACHER }],
      TEACHER,
    );
    expect(fields.get(SESSION_A)?.canRaiseDispute).toBe(false);
    expect(asked).toEqual([[SESSION_A, TEACHER]]);
  });

  it('still offers the student the raise, reading nothing of the room', async () => {
    const asked: unknown[][] = [];
    const fields = await viewOver(new Set([SESSION_A]), asked).ofSessions(
      tx,
      [{ id: SESSION_A, status: 'teacher_no_show', endsAt: ENDS_AT, teacherUserId: TEACHER }],
      VIEWER,
    );
    expect(fields.get(SESSION_A)?.canRaiseDispute).toBe(true);
    expect(asked).toEqual([]);
  });
});

// R3 004:T095 (SRS DEC-146; FR-476, FR-495 as amended; the owner's decision of 2026-12-11 and Q-E2 (a)
// of 2026-12-14): once closed, the dispute carries whether it was accepted and the administrator's
// note, the same to both parties; while open, neither, whatever the row holds.
describe('disputeFieldsOf: the ruling’s outcome and note (R3 T095)', () => {
  const NOTE = 'راجعت الإدارة سجل الحلقة';
  const closed = (
    status: 'resolved' | 'dismissed',
    resolution?: SessionDisputeState['resolution'],
  ): SessionDisputeState => ({
    disputeId: DISPUTE,
    status,
    raisedByUserId: VIEWER,
    ...(resolution === undefined ? {} : { resolution }),
    resolutionNotes: NOTE,
  });
  const ruled = (latest: SessionDisputeState, viewer = VIEWER) =>
    disputeFieldsOf({ status: 'done', endsAt: ENDS_AT }, latest, viewer, INSIDE, HOURS).dispute;

  it('serves neither the outcome nor the note while the dispute is open', () => {
    const open = { ...closed('resolved', 're_marked'), status: 'open' } as const;
    expect(ruled(open)).toEqual({ status: 'open', raisedByMe: true, closesAt: CLOSES_AT });
  });

  it('reads re_marked, no_show_recorded and compensation_ordered as accepted, with the note', () => {
    for (const resolution of ['re_marked', 'no_show_recorded', 'compensation_ordered'] as const) {
      expect(ruled(closed('resolved', resolution)), resolution).toEqual({
        status: 'resolved',
        raisedByMe: true,
        closesAt: CLOSES_AT,
        outcome: 'accepted',
        note: NOTE,
      });
    }
  });

  it('reads upheld and a dismissal as not accepted, with the note', () => {
    expect(ruled(closed('resolved', 'upheld'))?.outcome).toBe('not_accepted');
    expect(ruled(closed('dismissed'))).toEqual({
      status: 'dismissed',
      raisedByMe: true,
      closesAt: CLOSES_AT,
      outcome: 'not_accepted',
      note: NOTE,
    });
  });

  it('serves the same outcome and note to the party who did not raise it', () => {
    expect(ruled(closed('resolved', 're_marked'), OTHER)).toEqual({
      status: 'resolved',
      raisedByMe: false,
      closesAt: CLOSES_AT,
      outcome: 'accepted',
      note: NOTE,
    });
  });

  it('names no outcome for a ruling on a party’s standing, whose party no row records, and still serves the note', () => {
    for (const resolution of ['party_suspended', 'party_banned'] as const) {
      const dispute = ruled(closed('resolved', resolution));
      expect(dispute?.outcome, resolution).toBeUndefined();
      expect(dispute?.note, resolution).toBe(NOTE);
    }
  });
});
