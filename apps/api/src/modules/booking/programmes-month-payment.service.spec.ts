// R3 integration (003:T137's «مطلوب منك», Q-D1 (a), the owner's word): «a month's instalment», the
// first payment row T137 names, by programmes' own rule. `monthPaymentDueOf` answers the month's due
// point while the student may pay it by hand now, by the very rule `programme.get`'s `renewOpen` reads
// (`renewalRefusalOf`, FR-715, FR-716; the teacher's payment details verified): with no card saved
// from `programme_renew_early_days` before the due point, and after a failed or expired automatic
// charge; none with a card and no failure, none while a charge is under way, none while the teacher's
// payment details are unverified, none on a programme paid in full or with every month paid.
// `monthPaymentsOver` is the home's store entry over it (`createEnrollmentListServices`): the
// programmes' reads `main.ts` hands booking, the setting read once, none read where they are unbound.
import { piasters } from '@ijazah/money';
import { describe, expect, it } from 'vitest';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { monthPaymentsOver } from './enrollment-lists.service.js';
import type { ProgrammeView } from './programmes.repository.js';
import type { AutomaticOrderFacts, MonthOrders } from './programmes.rules.js';
import {
  monthPaymentDueOf,
  type ProgrammeReadPayments,
  type ProgrammeReadStore,
} from './programmes.service.js';

const tx = {} as Transaction;
const id = (n: number) => `0199d0a0-0000-7000-8000-${String(n).padStart(12, '0')}`;
const ENROLLMENT = id(21);
const OTHER = id(22);
const STUDENT = id(23);
const TEACHER = id(24);
const NOW = new Date('2026-12-08T10:00:00Z');
/** The paid month's last session ends here: the due point. */
const DUE = new Date('2026-12-10T12:00:00Z');

const MONTHLY: ProgrammeView = {
  enrollmentId: ENROLLMENT,
  studentUserId: STUDENT,
  teacherUserId: TEACHER,
  status: 'confirmed',
  state: 'active',
  offerDueAt: null,
  // 006:T079 (rule d): its time open.
  offerClosesAt: null,
  payByAt: null,
  offer: null,
  plan: 'monthly',
  monthsPaid: 1,
  monthCount: 3,
  pausedAt: null,
  closedAt: null,
  assessmentKind: 'paid',
  bookedAt: null,
  track: 'ijazah_track',
};

function storeOf(views: Record<string, ProgrammeView>): ProgrammeReadStore {
  return {
    viewOf: async (_tx: Transaction, enrollmentId: string) => views[enrollmentId] ?? null,
    sessionsOf: async () => [
      { programmeMonth: 1, endsAt: new Date('2026-12-03T12:00:00Z'), status: 'done' },
      { programmeMonth: 1, endsAt: DUE, status: 'scheduled' },
      { programmeMonth: 2, endsAt: new Date('2026-12-17T12:00:00Z'), status: 'scheduled' },
    ],
    clock: async () => NOW,
    openCaseOf: async () => null,
  } as unknown as ProgrammeReadStore;
}

const automatic = (status: AutomaticOrderFacts['status']): AutomaticOrderFacts =>
  ({
    paymentId: id(31),
    status,
    expiresAt: new Date('2026-12-10T13:00:00Z'),
    declineKind: status === 'failed' ? 'soft' : null,
    attempt: 1,
    failedAt: status === 'failed' ? new Date('2026-12-08T09:00:00Z') : null,
  }) as AutomaticOrderFacts;

function paymentsOf(
  orders: Partial<MonthOrders> = {},
  payeePending = false,
): ProgrammeReadPayments & { readonly asked: unknown[][] } {
  const asked: unknown[][] = [];
  return {
    asked,
    payee: {
      unverifiedInLiveMode: async (_tx, teacherUserId) => {
        asked.push(['payee', teacherUserId]);
        return payeePending;
      },
    },
    monthOrders: async (_tx, enrollmentId, month) => {
      asked.push(['month', enrollmentId, month]);
      return { cardSaved: false, payable: false, processing: false, automatic: null, ...orders };
    },
    cardOf: async () => null,
    assessmentPaidOf: async () => piasters(0),
  };
}

const due = (
  orders: Partial<MonthOrders> = {},
  view: ProgrammeView = MONTHLY,
  { payeePending = false, earlyDays = 3 } = {},
) =>
  monthPaymentDueOf(tx, ENROLLMENT, {
    payments: paymentsOf(orders, payeePending),
    earlyDays,
    store: storeOf({ [ENROLLMENT]: view }),
  });

describe('monthPaymentDueOf (R3 integration, Q-D1 (a); FR-715, FR-716)', () => {
  it('answers the due point with no card saved, from the early days before it', async () => {
    await expect(due()).resolves.toEqual(DUE);
  });

  it('answers the due point after the month’s automatic charge failed or expired, a card saved', async () => {
    for (const status of ['failed', 'expired'] as const) {
      await expect(due({ cardSaved: true, automatic: automatic(status) }), status).resolves.toEqual(
        DUE,
      );
    }
  });

  it('answers none before the early days with no card, and none with a card and no failure', async () => {
    await expect(due({}, MONTHLY, { earlyDays: 1 })).resolves.toBeNull();
    await expect(due({ cardSaved: true })).resolves.toBeNull();
  });

  it('answers none while the month’s charge is under way, or the teacher’s payment details are unverified', async () => {
    await expect(due({ cardSaved: true, automatic: automatic('created') })).resolves.toBeNull();
    await expect(due({}, MONTHLY, { payeePending: true })).resolves.toBeNull();
  });

  it('answers none on a programme paid in full, with every month paid, or not running', async () => {
    await expect(due({}, { ...MONTHLY, plan: 'in_full', monthCount: null })).resolves.toBeNull();
    await expect(due({}, { ...MONTHLY, monthsPaid: 3 })).resolves.toBeNull();
    await expect(due({}, { ...MONTHLY, state: 'closed', status: 'completed' })).resolves.toBeNull();
    await expect(
      monthPaymentDueOf(tx, OTHER, {
        payments: paymentsOf(),
        earlyDays: 3,
        store: storeOf({}),
      }),
    ).resolves.toBeNull();
  });
});

describe('monthPaymentsOver (R3 integration, Q-D1 (a)): the home’s store entry', () => {
  const settingsOf = (asked: string[]): SettingsReader => ({
    read: async (key, schema) => {
      asked.push(key);
      return schema.parse(3);
    },
  });

  it('answers each enrollment’s due point while its month is open, reading the early days once', async () => {
    const asked: string[] = [];
    const entry = monthPaymentsOver(
      paymentsOf(),
      settingsOf(asked),
      storeOf({
        [ENROLLMENT]: MONTHLY,
        [OTHER]: { ...MONTHLY, enrollmentId: OTHER, monthsPaid: 3 },
      }),
    );
    await expect(entry(tx, [ENROLLMENT, OTHER])).resolves.toEqual(new Map([[ENROLLMENT, DUE]]));
    expect(asked).toEqual(['programme_renew_early_days']);
  });

  it('reads nothing with no enrollment asked, or where the programmes’ payments reads are unbound', async () => {
    const asked: string[] = [];
    const payments = paymentsOf();
    await expect(
      monthPaymentsOver(payments, settingsOf(asked), storeOf({}))(tx, []),
    ).resolves.toEqual(new Map());
    await expect(
      monthPaymentsOver(
        undefined,
        settingsOf(asked),
        storeOf({ [ENROLLMENT]: MONTHLY }),
      )(tx, [ENROLLMENT]),
    ).resolves.toEqual(new Map());
    expect(asked).toEqual([]);
    expect(payments.asked).toEqual([]);
  });
});
