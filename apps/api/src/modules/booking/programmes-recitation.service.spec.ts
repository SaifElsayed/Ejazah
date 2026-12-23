// 006:T028 of specs/006-programme (B-FA; SRS DEC-116; FR-752, FR-753, FR-761; the conflict check's
// §2.2a, §2.5): booking's side of recitation as a programme, over stand-ins of the stores.
//   - The terms a programme package is booked on are read from its own track's switch, fee and length.
//   - `programme.pay`: a recitation offer by months is refused `in_full_only` (one line, nothing
//     read past the programme); in full it passes; the ijazah track's months are untouched.
//   - `programme.offer` on a recitation programme with no assessment (`none`, `bookAgain`): open from
//     its booking (sessions answer `waiting`, there being no session 1), due 24 hours after it; the
//     snapshot the offer's N alone; no months (rule 92); 25 hours after the booking `offer_due_passed`.
//   - The confirm step's payment of a recitation programme records no months (rule 92).
// Red first against the code before T028 (`git show HEAD:…`), restored and `cmp`-checked.
import type { ProgrammeOfferInput } from '@ijazah/contracts';
import { piasters, programmeOfferAmounts, toPlainNumber } from '@ijazah/money';
import { addHours } from '@ijazah/time';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import { DomainError } from '../../platform/errors/domain-error.js';
import type { PackageRow, SlotRow } from '../catalog/index.js';
import type { FrozenOffer, OfferEnrollment, PayEnrollment } from './programmes.repository.js';
import { writeProgrammePaid } from './programmes.repository.js';
import {
  bookingTermsOf,
  checkedProgrammePay,
  createProgrammeServices,
  type ProgrammeOfferStore,
  type ProgrammePayStore,
  type ProgrammeServiceDependencies,
} from './programmes.service.js';

const TEACHER = '0199d0a0-0000-7000-8000-0000000028d1';
const STUDENT = '0199d0a0-0000-7000-8000-0000000028d2';
const PACKAGE = '0199d0a0-0000-7000-8000-0000000028d3';
const ENROLLMENT = '0199d0a0-0000-7000-8000-0000000028d4';
const SLOT = '0199d0a0-0000-7000-8000-0000000028d5';
const tx = {} as Transaction;

/** The booking (`bookAgain`'s confirmation), Monday 10:00 UTC. */
const BOOKED = new Date('2026-11-30T10:00:00Z');
const hoursAfter = (hours: number) => new Date(addHours(BOOKED, hours));

describe('the terms a programme package is booked on, per track (FR-752)', () => {
  it('asks the reader for the package’s own track', async () => {
    const asked: unknown[] = [];
    const terms = await bookingTermsOf(
      {
        id: PACKAGE,
        teacherUserId: TEACHER,
        isProgramme: true,
        track: 'recitation',
        prices: {},
      } as never,
      async (track) => {
        asked.push(track);
        return {
          open: true,
          assessmentPrice_piasters: piasters(30_000),
          assessmentDurationMinutes: 45,
        };
      },
    );
    expect(asked).toEqual(['recitation']);
    expect(terms).toEqual({ kind: 'assessment', sessionCount: 1, sessionDurationMinutes: 45 });
  });
});

describe('programme.pay on recitation (FR-753)', () => {
  function payWorld(track: 'recitation' | 'ijazah_track') {
    const programme: PayEnrollment = {
      id: ENROLLMENT,
      studentUserId: STUDENT,
      teacherUserId: TEACHER,
      status: 'confirmed',
      state: 'offered',
      // 006:T035 (B-FA lane k, rule d; FR-765): a month, 4 × 200, paid within the 72 hours.
      payByAt: hoursAfter(72),
      offerSessionCount: 4,
      // 006:T040 (rule d; §H 52 (1)): the current weekly times.
      weeklyTimes: 1,
      total_piasters: piasters(80_000),
      track,
      assessmentKind: 'paid',
      rates: { teacherSharePercent: 70, assessmentTeacherPercent: 70, halfReleasePercent: null },
    };
    const lines: unknown[] = [];
    const store: ProgrammePayStore = {
      payEnrollmentOf: async () => programme,
      writeOfferTotal: async () =>
        Promise.reject(new Error('no quote is priced again in this spec')),
      lockRows: async () => undefined,
      ownActiveHold: async () => null,
      activeHoldsByIds: async () => [],
      openCaseOf: async () => null,
      gendersDiffer: async () => false,
      clock: async () => hoursAfter(1),
    };
    const pay = (plan: 'in_full' | 'monthly') =>
      checkedProgrammePay(
        tx,
        { studentUserId: STUDENT, enrollmentId: ENROLLMENT, plan },
        {
          orders: async () => new Map(),
          log: { info: (fields) => lines.push(fields) },
          store,
        },
      );
    return { pay, lines };
  }

  it('refuses a recitation offer by months `in_full_only`, with one line of ids and the cause', async () => {
    const { pay, lines } = payWorld('recitation');
    const error: unknown = await pay('monthly').catch((thrown: unknown) => thrown);
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).details).toEqual([{ path: 'cause', code: 'in_full_only' }]);
    expect(lines).toEqual([
      { studentUserId: STUDENT, enrollmentId: ENROLLMENT, reason: 'in_full_only' },
    ]);
  });

  it('takes a recitation offer in full, and an ijazah offer by months', async () => {
    await expect(payWorld('recitation').pay('in_full')).resolves.toMatchObject({
      track: 'recitation',
    });
    await expect(payWorld('ijazah_track').pay('monthly')).resolves.toMatchObject({
      track: 'ijazah_track',
    });
  });
});

describe('programme.offer on a recitation programme with no assessment (FR-761, FR-753)', () => {
  const OFFER: ProgrammeOfferInput = {
    enrollmentId: ENROLLMENT,
    // 006:T046 (rule d): the notes in place of the three.
    assessmentNotes: 'يحفظ جزء تبارك',
    durationMinutes: 45,
    // 006:T035 (rule d; FR-765): a recitation offer is at most a month, 4 (was 40).
    sessionCount: 4,
    idempotencyKey: 'offer-0199d0a0-2800',
  };

  function offerWorld(now: Date, limitHours = 24) {
    const enrollment: OfferEnrollment = {
      id: ENROLLMENT,
      studentUserId: STUDENT,
      teacherUserId: TEACHER,
      packageId: PACKAGE,
      slotId: SLOT,
      status: 'confirmed',
      state: 'awaiting_offer',
      track: 'recitation',
      assessmentKind: 'none',
      bookedAt: BOOKED,
    };
    const written: FrozenOffer[] = [];
    const dues: (Date | null)[] = [];
    const store: ProgrammeOfferStore = {
      offerEnrollmentOf: async () => enrollment,
      // 006:T049 (rule d): the offer's notes become the pair's, its first here.
      pairNotesOf: async () => null,
      lockNotes: async () => undefined,
      insertPairNotes: async () => '0199d0a0-0000-7000-8000-0000000007a1',
      updatePairNotes: async () => undefined,
      recordNotesEdit: async () => undefined,
      readStanding: async () =>
        ({ accountStatus: 'active', teacher: { verificationStatus: 'approved' } }) as never,
      lockProgramme: async () => undefined,
      lockEnrollment: async () => undefined,
      // Sessions' chain with no session 1: nothing delivered, nothing waiting on a make-up.
      assessmentOutcome: async () => ({ kind: 'waiting' }),
      lastExtendedAt: async () => null,
      writeOfferDue: async (_tx, _id, due) => {
        dues.push(due);
      },
      // 006:T079 (rule d).
      withdrawItems: async () => undefined,
      readSlot: async () => ({ id: SLOT, durationMinutes: 60 }) as unknown as SlotRow,
      // 006:T040 (rule d): the offer reads the enrollment's current weekly times; one here, none removed.
      timesOf: async () => [SLOT],
      removeTimes: async () => 0,
      // 006:T040 (rule d; §H 45): nothing swapped here.
      lockSlots: async () => undefined,
      teacherSlotsOf: async () => [],
      slotInUse: async () => false,
      swapTimes: async () => 0,
      // 006:T040 (rule d; the review of 2026-12-03): the swap's overlap read, none here.
      busyTimesOf: async () => [],
      // 006:T048 (rule d): no time here is shorter than the length.
      teacherWeekOf: async () => ({ slots: [], occupancy: new Map(), makeupTimes: [] }),
      lockAccounts: async () => undefined,
      // 006:T040 (rule d; §H 52 (2)): the first time's move.
      moveFirstTime: async () => true,
      packageOf: async () =>
        ({
          id: PACKAGE,
          isProgramme: true,
          track: 'recitation',
          prices: {
            m30_piasters: piasters(20_000),
            m45_piasters: piasters(25_000),
            m60_piasters: piasters(30_000),
          },
        }) as unknown as PackageRow,
      writeOffer: async (_tx, _id, offer) => {
        written.push(offer);
        return true;
      },
      recordOffered: async () => undefined,
    };
    const hours: Readonly<Record<string, number>> = {
      programme_offer_hours: 24,
      // 006:T079: a limit, unless a case opens it.
      programme_offer_limit_hours: limitHours,
      programme_offer_quiet_days: 7,
      programme_pay_rest_hours: 72,
    };
    const services = createProgrammeServices({
      idempotency: {
        run: async (_request, effect) => effect(tx),
      } as ProgrammeServiceDependencies['idempotency'],
      settings: {
        read: async (key: string) => hours[key],
      } as unknown as ProgrammeServiceDependencies['settings'],
      amounts: (price_piasters, count) => programmeOfferAmounts(price_piasters, count),
      log: { info: () => undefined },
      clock: async () => now,
      store,
    });
    const offer = () => services.offer(TEACHER, OFFER, { afterCommit: () => undefined } as never);
    return { offer, written, dues };
  }

  it('is open from the booking: 2 hours after it, the offer is frozen with N alone and no months', async () => {
    const { offer, written, dues } = offerWorld(hoursAfter(2));
    await expect(offer()).resolves.toMatchObject({ total_piasters: 100_000 });
    expect(dues).toEqual([hoursAfter(24)]);
    expect(written).toHaveLength(1);
    expect(written[0]?.monthCount).toBeNull();
    expect(written[0]?.snapshot.sessionCount).toBe(4);
    expect(toPlainNumber(written[0]?.snapshot.price_piasters ?? piasters(0))).toBe(100_000);
  });

  it('is taken 25 hours after the booking while its time is open (006:T079)', async () => {
    const { offer, written } = offerWorld(hoursAfter(25), 0);
    await expect(offer()).resolves.toMatchObject({ total_piasters: 100_000 });
    expect(written).toHaveLength(1);
  });

  it('is refused offer_due_passed 25 hours after the booking under a limit of 24, nothing written', async () => {
    const { offer, written } = offerWorld(hoursAfter(25));
    const error: unknown = await offer().catch((thrown: unknown) => thrown);
    expect((error as DomainError).details).toEqual([{ path: 'cause', code: 'offer_due_passed' }]);
    expect(written).toEqual([]);
  });
});

describe('the confirm step’s payment of a recitation programme (rule 92)', () => {
  it('writes the months paid on an ijazah-track programme only', async () => {
    const calls: unknown[] = [];
    const client = {
      programme: {
        updateMany: async (query: unknown) => {
          calls.push(query);
          return { count: 1 };
        },
      },
    } as unknown as Pick<Transaction, 'programme'>;
    await writeProgrammePaid(client, ENROLLMENT, { plan: 'in_full', monthsPaid: 3 });
    expect(calls).toContainEqual({
      where: { enrollmentId: ENROLLMENT, track: 'ijazah_track' },
      data: { monthsPaid: 3 },
    });
    expect(calls).not.toContainEqual({
      where: { enrollmentId: ENROLLMENT },
      data: { monthsPaid: 3 },
    });
  });
});
