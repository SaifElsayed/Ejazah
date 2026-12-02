// 006:T028 amended (B-FA lane r2; SRS DEC-116's note of 2026-12-01; FR-754's note; the owner's «لا انا
// عايز زر التجديد يكون لكل اشتراك», «يبقى شغال ديفولت», «ايوة», and his «موافق» on seeing a late turn-on's
// outcome before pressing): the renewal switch is each enrollment's. Written before the schemas and
// run red first.
//   - `programme.setRenewal` (keyed): the teacher's own recitation enrollment's switch on or off; its
//     answer the switch as stored and, on a late turn-on, the one renewal opened; its refusals.
//   - `programme.get`: the teacher's switch, its lock's end and the late turn-on's outcome beforehand.
//   - `platform.publicConfig`: `renewalPayDays`, the phone's «محجوزًا له {days}».
//   - the package carries no renewal switch, and `teacher.packages.setRenewal` is gone.
import { describe, expect, it } from 'vitest';

import { idempotentProcedures } from './idempotent-procedures.js';
import * as packagesContract from './packages.js';
import { publicConfigOutput } from './platform.js';
import {
  programmeGetOutput,
  programmeSetRenewalInput,
  programmeSetRenewalOutput,
  programmeSetRenewalRefusal,
} from './programme.js';

const ENROLLMENT = '0199d0a0-0000-7000-8000-000000003b01';
const RENEWAL = '0199d0a0-0000-7000-8000-000000003b02';

describe('programme.setRenewal (FR-754’s note)', () => {
  const input = { enrollmentId: ENROLLMENT, on: false, idempotencyKey: 'renewal-0199d0a0-3b00' };

  it('names the enrollment and the switch, keyed, never a teacher', () => {
    const schema = programmeSetRenewalInput;
    expect(schema.parse(input)).toStrictEqual(input);
    const { idempotencyKey: _dropped, ...unkeyed } = input;
    expect(schema.safeParse(unkeyed).success).toBe(false);
    expect(schema.safeParse({ ...input, teacherUserId: RENEWAL }).success).toBe(false);
    expect(schema.safeParse({ ...input, enrollmentId: 'not-a-uuid' }).success).toBe(false);
    expect(idempotentProcedures).toContain('programme.setRenewal');
    expect(idempotentProcedures).not.toContain('teacher.packages.setRenewal');
  });

  it('answers the switch as stored, and on a late turn-on the one renewal opened', () => {
    const schema = programmeSetRenewalOutput;
    expect(schema.parse({ renewalEnabled: false })).toStrictEqual({ renewalEnabled: false });
    const opened = { renewalEnabled: true, lateOpen: { outcome: 'opened', enrollmentId: RENEWAL } };
    expect(schema.parse(opened)).toStrictEqual(opened);
    expect(
      schema.safeParse({ renewalEnabled: true, lateOpen: { outcome: 'time_taken' } }).success,
    ).toBe(false);
  });

  // PR #165 r1, the owner's «موافق ب» (2026-12-02): Follow-up 1's three, added after the four (R-API-9).
  it('refuses with seven causes: no recitation programme, the lock, the days passed, the time taken, then the package, the payee and the parties', () => {
    expect(programmeSetRenewalRefusal.options).toStrictEqual([
      'not_recitation_programme',
      'renewal_lock',
      'late_open_passed',
      'time_taken',
      'package_inactive',
      'payee_unverified',
      'renewal_unavailable',
    ]);
  });
});

/** An ended programme, as `programme.get` answers it before these fields. */
const ENDED = {
  state: 'active',
  offerDueAt: null,
  payBy: null,
  offer: null,
  plan: 'in_full',
  monthsPaid: 0,
  monthCount: null,
  nextDueAt: null,
  paused: null,
  renewOpen: false,
  chargePending: false,
  payeePending: false,
  payBlocked: false,
  teacherUnavailable: false,
  card: null,
  stopRequestFrom: null,
  payReminderFrom: null,
  offerTerms: null,
  stopRequestOpen: false,
} as const;

describe('programme.get’s renewal switch (the teacher’s)', () => {
  it('carries the switch and the instant it cannot be turned off before', () => {
    const answer = {
      ...ENDED,
      renewalEnabled: true,
      renewalLockedUntil: '2026-12-10T08:00:00.000Z',
    };
    expect(programmeGetOutput.parse(answer)).toStrictEqual(answer);
  });

  it('carries the late turn-on’s outcome beforehand, each of the six, with the end and the last day', () => {
    for (const state of [
      'can_open',
      'late_open_passed',
      'time_taken',
      'package_inactive',
      'payee_unverified',
      'renewal_unavailable',
    ] as const) {
      const answer = {
        ...ENDED,
        renewalEnabled: false,
        renewalLateOpen: {
          state,
          endedAt: '2026-11-30T16:00:00.000Z',
          until: '2026-12-07T16:00:00.000Z',
        },
      };
      expect(programmeGetOutput.parse(answer)).toStrictEqual(answer);
    }
    expect(
      programmeGetOutput.safeParse({
        ...ENDED,
        renewalLateOpen: { state: 'opened', endedAt: ENDED_AT, until: ENDED_AT },
      }).success,
    ).toBe(false);
  });

  it('still parses an answer without them', () => {
    expect(programmeGetOutput.parse(ENDED)).toStrictEqual(ENDED);
  });
});

const ENDED_AT = '2026-11-30T16:00:00.000Z';

describe('platform.publicConfig’s renewalPayDays', () => {
  const CONFIG = {
    supportEmail: 'support@example.com',
    termsVersion: '1',
    checkout: {
      confirmationTimeoutSeconds: 60,
      processingPollSeconds: 3,
      confirmingPollSeconds: 5,
      confirmingPollWindowMinutes: 10,
    },
    teacherSharePercent: 85,
    paymentMode: 'test',
    programmeEnabled: true,
  } as const;

  it('carries the renewal’s days to pay, a whole number above zero', () => {
    expect(publicConfigOutput.parse({ ...CONFIG, renewalPayDays: 5 }).renewalPayDays).toBe(5);
    expect(publicConfigOutput.safeParse({ ...CONFIG, renewalPayDays: 0 }).success).toBe(false);
    expect(publicConfigOutput.safeParse({ ...CONFIG, renewalPayDays: 2.5 }).success).toBe(false);
  });
});

describe('the package carries no renewal switch', () => {
  it('drops a switch or a lock from the package’s answer', () => {
    const answer = {
      id: RENEWAL,
      subject: { id: ENROLLMENT, nameAr: 'تسميع', nameEn: 'Recitation' },
      track: 'recitation',
      isProgramme: true,
      prices: { m30_piasters: 15_000, m45_piasters: 20_000, m60_piasters: 25_000 },
      isActive: true,
      activeEnrollmentCount: 0,
      frozen: false,
    };
    expect(packagesContract.teacherPackage.parse(answer)).toStrictEqual(answer);
    expect(
      packagesContract.teacherPackage.parse({
        ...answer,
        renewalEnabled: true,
        renewalLockedUntil: '2026-12-10T08:00:00.000Z',
      }),
    ).toStrictEqual(answer);
  });

  it('has no `teacher.packages.setRenewal` any more', () => {
    expect(Object.keys(packagesContract)).not.toContain('packagesSetRenewalInput');
    expect(Object.keys(packagesContract)).not.toContain('packagesSetRenewalOutput');
    expect(Object.keys(packagesContract)).not.toContain('packageRenewalRefusal');
  });
});
