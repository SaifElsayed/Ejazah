// 006:T054 of specs/006-programme/tasks.md (the country batch; SRS DEC-147 to DEC-153, ADR 0031; ERD
// §7.1, §15 rules 113 to 121, changelog rows 120 to 125): `20261216100000_country_pricing` on a
// database that already holds packages and paid orders.
//
// HOW. As `riwayat-migration.spec.ts`: an empty database of this file's own, given, as the owner,
// every migration before this one in name order, then two packages with EGP prices, an enrollment and
// its orders, then this migration's file read from disk, so the spec runs the text that ships.
//
// What it proves: an old order reads what it charged in EGP and is otherwise unchanged; every package
// with an EGP price inactive, its prices kept; the 20 countries and Egypt's 50 %; each check and
// partial unique refuses its bad row by name after taking the good one; an order of 0 with no gateway
// id; an EGP order with no charge takes its gross; what the runtime role may not do.
// @module-tag database (T124: skipped unless IJAZAH_DB_SPECS=1)
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { isCurrency } from '../../packages/money/src/index.js';
import {
  MIGRATE_TIMEOUT_MILLISECONDS,
  connect,
  createEmptyDatabase,
  type FreshDatabase,
} from './fresh-database';

const root = join(__dirname, '..', '..');
const migrations = join(root, 'prisma', 'migrations');
const THIS_MIGRATION = '20261216100000_country_pricing';
/** The column, written as SQL names it: no amount of a gateway is read here. */
const GROSS = 'gross_piasters';
const PLANTED_AT = '2026-10-10T00:00:00+00:00';
const id = (tail: string) => `01a1231c-0000-7000-8000-${tail.padStart(12, '0')}`;
const SUBJECT = id('101');
const TEACHER = id('a0001');
const STUDENT = id('a0002');
const ADMIN = id('a0003');
const SLOT = id('b0001');
const FIXED_PACKAGE = id('e0001');
const PROGRAMME_PACKAGE = id('e0002');
const ENROLLMENT = id('f0001');
const PAID = id('d0001');
const REFUNDED = id('d0002');
const BEFORE_THE_COMMISSION = id('d0003');

function scriptOf(directory: string): string {
  return readFileSync(join(migrations, directory, 'migration.sql'), 'utf8');
}

function earlierMigrations(): string[] {
  return readdirSync(migrations, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name < THIS_MIGRATION)
    .map((entry) => entry.name)
    .sort();
}

type Row = Readonly<Record<string, unknown>>;

/** An INSERT of `row` into `table`, its keys the columns. */
function insert(table: string, row: Row): { text: string; values: unknown[] } {
  const columns = Object.keys(row);
  return {
    text: `INSERT INTO ${table} (${columns.join(', ')})
           VALUES (${columns.map((_, at) => `$${String(at + 1)}`).join(', ')})`,
    values: Object.values(row),
  };
}

const stamps = { created_at: PLANTED_AT, updated_at: PLANTED_AT };

const order = (row: Row): Row => ({
  enrollment_id: ENROLLMENT,
  gateway: 'paymob',
  currency: 'EGP',
  status: 'paid',
  expires_at: PLANTED_AT,
  ...stamps,
  ...row,
});

async function plant(owner: pg.Client): Promise<void> {
  const rows: readonly (readonly [string, Row])[] = [
    ['subjects', { id: SUBJECT, name_ar: 'القرآن الكريم', name_en: "Qur'an", is_active: true }],
    ...(['teacher', 'student'] as const).map(
      (name) =>
        [
          'users',
          {
            id: name === 'teacher' ? TEACHER : STUDENT,
            email: `${name}@ijazah.invalid`,
            gender: 'male',
            date_of_birth: '1980-01-01',
            display_name: name,
            preferred_language: 'ar',
            timezone: 'Africa/Cairo',
            account_status: 'active',
          },
        ] as const,
    ),
    [
      'admin_users',
      {
        id: ADMIN,
        email: 'admin@ijazah.invalid',
        password_hash: 'probe-hash',
        mfa_secret_encrypted: Buffer.from([0]),
        display_name: 'Administrator',
        is_active: true,
      },
    ],
    [
      'packages',
      {
        id: FIXED_PACKAGE,
        teacher_user_id: TEACHER,
        subject_id: SUBJECT,
        session_count: 8,
        session_duration_minutes: 30,
        price_piasters: 95_000,
        is_active: true,
      },
    ],
    [
      'packages',
      {
        id: PROGRAMME_PACKAGE,
        teacher_user_id: TEACHER,
        subject_id: SUBJECT,
        is_programme: true,
        price_30_piasters: 10_000,
        price_45_piasters: 15_000,
        price_60_piasters: 20_000,
        is_active: true,
      },
    ],
    [
      'availability_slots',
      {
        id: SLOT,
        teacher_user_id: TEACHER,
        day_of_week: 0,
        start_time_local: '18:00',
        duration_minutes: 30,
        timezone: 'Africa/Cairo',
        is_active: true,
      },
    ],
    [
      'enrollments',
      {
        id: ENROLLMENT,
        student_user_id: STUDENT,
        teacher_user_id: TEACHER,
        package_id: FIXED_PACKAGE,
        slot_id: SLOT,
        snapshot_price_piasters: 95_000,
        snapshot_session_count: 8,
        snapshot_duration_minutes: 30,
        snapshot_subject_id: SUBJECT,
        snapshot_slot_timezone: 'Africa/Cairo',
        status: 'confirmed',
        confirmed_at: PLANTED_AT,
        purchased_at: PLANTED_AT,
        quoted_first_session_local_date: '2026-10-18',
      },
    ],
  ];
  for (const [table, row] of rows) await owner.query(insert(table, { ...row, ...stamps }));
  for (const row of [
    order({
      id: PAID,
      gateway_order_id: 'old-1',
      [GROSS]: 95_000,
      teacher_share_rate_percent: 70,
      teacher_share_piasters: 66_500,
    }),
    order({
      id: REFUNDED,
      gateway_order_id: 'old-2',
      [GROSS]: 95_000,
      teacher_share_rate_percent: 70,
      teacher_share_piasters: 66_500,
      refunded_piasters: 20_000,
    }),
    order({ id: BEFORE_THE_COMMISSION, gateway_order_id: 'old-3', [GROSS]: 1 }),
  ]) {
    await owner.query(insert('payments', row));
  }
}

const ORDERS_AS_PLANTED = `
  SELECT id, gateway_order_id, gross_piasters::text, teacher_share_rate_percent,
         teacher_share_piasters::text, refunded_piasters::text, currency, status::text,
         to_json(updated_at)#>>'{}' AS updated_at
    FROM payments ORDER BY id`;

const programmePackage = (row: Row): Row => ({
  teacher_user_id: TEACHER,
  subject_id: SUBJECT,
  is_programme: true,
  is_active: true,
  ...stamps,
  ...row,
});
const IN_DOLLARS: Row = {
  price_30_usd_cents: 500,
  price_45_usd_cents: 750,
  price_60_usd_cents: 1000,
};
const IN_POUNDS: Row = {
  price_30_piasters: 10_000,
  price_45_piasters: 15_000,
  price_60_piasters: 20_000,
};

const override: Row = {
  user_id: STUDENT,
  country_code: 'SA',
  reason: 'He moved',
  set_by_admin_id: ADMIN,
  set_at: PLANTED_AT,
};
const rate: Row = {
  currency: 'SAR',
  rate_e8: 375_000_000,
  source: 'provider',
  state: 'applied',
  fetched_at: PLANTED_AT,
};
const DECIDED: Row = { decided_by_admin_id: ADMIN, decided_at: PLANTED_AT, reason: 'Checked' };
const discount: Row = {
  country_code: 'SA',
  percent: 25,
  bearer: 'platform',
  starts_at: PLANTED_AT,
  enabled: true,
  max_subscriptions: 40,
  max_topup_piasters: 100_000,
  created_by_admin_id: ADMIN,
};
const quote: Row = {
  enrollment_id: ENROLLMENT,
  stage: 'offer',
  country_code: 'KW',
  currency: 'KWD',
  rate_e8: 30_700_000,
  egp_rate_e8: 5_000_000_000,
  unit_usd_cents: 500,
  unit_count: 8,
  list_unit_minor: 1600,
  unit_minor: 800,
  list_total_minor: 12_800,
  total_minor: 6400,
  frozen_at: PLANTED_AT,
};
/** A foreign order whose EGP is not known yet: a rate, the gateway's split, and no share in EGP. */
const foreign = order({
  gateway_order_id: 'new-1',
  currency: 'KWD',
  charged_minor: 6400,
  instalment_fee_minor: 100,
  teacher_share_rate_percent: 70,
  teacher_share_minor: 4410,
});
const free = order({ currency: 'KWD', charged_minor: 0, [GROSS]: 0 });

describe('the country pricing migration on a database that holds orders (006:T054)', () => {
  let database: FreshDatabase;
  let owner: pg.Client;
  let before: Row[];

  beforeAll(async () => {
    database = await createEmptyDatabase();
    owner = await connect(database.ownerUrl, 'UTC');
    await owner.query('CREATE TABLE "_prisma_migrations" (id varchar(36) PRIMARY KEY)');
    for (const directory of earlierMigrations()) await owner.query(scriptOf(directory));
    await plant(owner);
    before = (await owner.query<Row>(ORDERS_AS_PLANTED)).rows;
    await owner.query(scriptOf(THIS_MIGRATION));
  }, MIGRATE_TIMEOUT_MILLISECONDS);

  afterAll(async () => {
    await owner?.end();
    await database?.drop();
  });

  /** Runs `work` and takes it back, so no case leaves a row for the next. */
  async function undone(work: () => Promise<void>): Promise<void> {
    await owner.query('BEGIN');
    try {
      await work();
    } finally {
      await owner.query('ROLLBACK');
    }
  }

  it('reads an old order as charged in EGP, and changes nothing else of it', async () => {
    expect((await owner.query(ORDERS_AS_PLANTED)).rows).toEqual(before);
    const { rows } = await owner.query(
      `SELECT id, charged_minor::text, instalment_fee_minor::text, refunded_minor::text,
              teacher_share_minor::text, teacher_topup_piasters::text, gross_recorded_at
         FROM payments ORDER BY id`,
    );
    const nothing = {
      instalment_fee_minor: '0',
      teacher_topup_piasters: '0',
      gross_recorded_at: null,
    };
    expect(rows).toEqual([
      {
        id: PAID,
        charged_minor: '95000',
        refunded_minor: '0',
        teacher_share_minor: '66500',
        ...nothing,
      },
      {
        id: REFUNDED,
        charged_minor: '95000',
        refunded_minor: '20000',
        teacher_share_minor: '66500',
        ...nothing,
      },
      {
        id: BEFORE_THE_COMMISSION,
        charged_minor: '1',
        refunded_minor: '0',
        teacher_share_minor: null,
        ...nothing,
      },
    ]);
  });

  it('deactivates every package with an EGP price, and keeps its prices', async () => {
    const { rows } = await owner.query(
      `SELECT id, is_active, price_piasters::text, price_30_piasters::text, price_30_usd_cents,
              to_json(updated_at)#>>'{}' AS updated_at
         FROM packages ORDER BY id`,
    );
    const common = { is_active: false, price_30_usd_cents: null, updated_at: PLANTED_AT };
    expect(rows).toEqual([
      { id: FIXED_PACKAGE, price_piasters: '95000', price_30_piasters: null, ...common },
      { id: PROGRAMME_PACKAGE, price_piasters: null, price_30_piasters: '10000', ...common },
    ]);
  });

  it('holds the 20 countries, each on, in a currency `packages/money` knows', async () => {
    const { rows } = await owner.query<{ code: string; currency: string; enabled: boolean }>(
      `SELECT code, currency, enabled FROM pricing_countries ORDER BY code`,
    );
    expect(Object.fromEntries(rows.map(({ code, currency }) => [code, currency]))).toEqual({
      AE: 'AED',
      BH: 'BHD',
      DZ: 'DZD',
      EG: 'EGP',
      IQ: 'IQD',
      IR: 'IRR',
      JO: 'JOD',
      KW: 'KWD',
      LB: 'LBP',
      LY: 'LYD',
      MA: 'MAD',
      OM: 'OMR',
      PS: 'ILS',
      QA: 'QAR',
      SA: 'SAR',
      SD: 'SDG',
      SY: 'SYP',
      TN: 'TND',
      TR: 'TRY',
      YE: 'YER',
    });
    expect(rows.every(({ currency, enabled }) => isCurrency(currency) && enabled)).toBe(true);
  });

  it('starts Egypt with 50 %, borne by both, permanent, and no other discount', async () => {
    const { rows } = await owner.query(
      `SELECT country_code, percent, bearer::text, ends_at, enabled, explained, max_subscriptions,
              max_topup_piasters, created_by_admin_id, closed_at
         FROM country_discounts`,
    );
    expect(rows).toEqual([
      {
        country_code: 'EG',
        percent: 50,
        bearer: 'teacher_and_platform',
        ends_at: null,
        enabled: true,
        explained: false,
        max_subscriptions: null,
        max_topup_piasters: null,
        created_by_admin_id: null,
        closed_at: null,
      },
    ]);
  });

  // The table, the row it takes, the change that breaks it, and the constraint that refuses it.
  const CASES: readonly (readonly [string, string, Row, Row, string])[] = [
    [
      'a country’s code',
      'pricing_countries',
      { code: 'XX', currency: 'XXX', updated_at: PLANTED_AT },
      { code: 'x1' },
      'pricing_countries_code_check',
    ],
    [
      'a country’s currency',
      'pricing_countries',
      { code: 'XX', currency: 'XXX', updated_at: PLANTED_AT },
      { currency: 'xxx' },
      'pricing_countries_currency_check',
    ],
    [
      'a lift with no administrator',
      'pricing_country_overrides',
      override,
      { lifted_at: PLANTED_AT },
      'pricing_country_overrides_lift_check',
    ],
    [
      'a blank reason',
      'pricing_country_overrides',
      override,
      { reason: '  ' },
      'pricing_country_overrides_reasons_check',
    ],
    [
      'a country nobody supports',
      'pricing_country_overrides',
      override,
      { country_code: 'FR' },
      'pricing_country_overrides_country_code_fkey',
    ],
    [
      'a rate’s currency',
      'exchange_rates',
      rate,
      { currency: 'sar' },
      'exchange_rates_currency_check',
    ],
    ['a rate of zero', 'exchange_rates', rate, { rate_e8: 0 }, 'exchange_rates_rate_check'],
    [
      'a typed rate nobody typed',
      'exchange_rates',
      rate,
      { source: 'admin' },
      'exchange_rates_decision_check',
    ],
    [
      'a refused rate nobody refused',
      'exchange_rates',
      rate,
      { state: 'refused' },
      'exchange_rates_decision_check',
    ],
    [
      'a typed rate with no reason',
      'exchange_rates',
      { ...rate, ...DECIDED, source: 'admin' },
      { reason: null },
      'exchange_rates_decision_check',
    ],
    [
      'a discount of 101 %',
      'country_discounts',
      discount,
      { percent: 101 },
      'country_discounts_percent_check',
    ],
    [
      'a discount of 0 %',
      'country_discounts',
      discount,
      { percent: 0 },
      'country_discounts_percent_check',
    ],
    [
      'a discount ending as it starts',
      'country_discounts',
      discount,
      { ends_at: PLANTED_AT },
      'country_discounts_dates_check',
    ],
    [
      'the platform alone with no count',
      'country_discounts',
      discount,
      { max_subscriptions: null },
      'country_discounts_limits_check',
    ],
    [
      'the platform alone with no ceiling',
      'country_discounts',
      discount,
      { max_topup_piasters: null },
      'country_discounts_limits_check',
    ],
    [
      'both bearing it, with limits',
      'country_discounts',
      discount,
      { bearer: 'teacher_and_platform' },
      'country_discounts_limits_check',
    ],
    [
      'a count of zero',
      'country_discounts',
      discount,
      { max_subscriptions: 0 },
      'country_discounts_limits_check',
    ],
    [
      'explained with no text',
      'country_discounts',
      discount,
      { explained: true },
      'country_discounts_explanation_check',
    ],
    [
      'explained in one language',
      'country_discounts',
      discount,
      { explained: true, explanation_ar: 'خصم' },
      'country_discounts_explanation_check',
    ],
    [
      'closed by nobody',
      'country_discounts',
      discount,
      { closed_at: PLANTED_AT },
      'country_discounts_closed_check',
    ],
    [
      'a second current discount',
      'country_discounts',
      discount,
      { country_code: 'EG' },
      'country_discounts_country_code_current_key',
    ],
    [
      'a quote’s rate of zero',
      'price_quotes',
      quote,
      { egp_rate_e8: 0 },
      'price_quotes_rates_check',
    ],
    [
      'a quote’s currency',
      'price_quotes',
      quote,
      { currency: 'kwd' },
      'price_quotes_currency_check',
    ],
    [
      'a price above its list',
      'price_quotes',
      quote,
      { unit_minor: 1601 },
      'price_quotes_amounts_check',
    ],
    [
      'a total above its list',
      'price_quotes',
      quote,
      { total_minor: 12_801 },
      'price_quotes_amounts_check',
    ],
    [
      'a percent with no discount',
      'price_quotes',
      quote,
      { discount_percent: 50 },
      'price_quotes_discount_check',
    ],
    [
      'an order’s charge below zero',
      'payments',
      foreign,
      { charged_minor: -1 },
      'payments_charged_check',
    ],
    [
      'an instalment fee above the charge',
      'payments',
      foreign,
      { instalment_fee_minor: 6401 },
      'payments_charged_check',
    ],
    [
      'a refund above the charge',
      'payments',
      foreign,
      { refunded_minor: 6401 },
      'payments_charged_check',
    ],
    [
      'a split above the charge',
      'payments',
      foreign,
      { teacher_share_minor: 6401 },
      'payments_charged_check',
    ],
    [
      'an addition below zero',
      'payments',
      foreign,
      { teacher_topup_piasters: -1 },
      'payments_topup_check',
    ],
    [
      'an EGP order charging other than its gross',
      'payments',
      order({ gateway_order_id: 'new-2', [GROSS]: 500 }),
      { charged_minor: 499 },
      'payments_egp_gross_check',
    ],
    [
      'an EGP order with no gross',
      'payments',
      order({ gateway_order_id: 'new-2', [GROSS]: 500 }),
      { [GROSS]: null, charged_minor: 500 },
      'payments_egp_gross_check',
    ],
    [
      'a record of the EGP with no reason',
      'payments',
      { ...foreign, [GROSS]: 100_000, teacher_share_piasters: 69_000 },
      { gross_recorded_by_admin_id: ADMIN, gross_recorded_at: PLANTED_AT },
      'payments_gross_recorded_check',
    ],
    [
      'a record of no EGP',
      'payments',
      foreign,
      {
        gross_recorded_by_admin_id: ADMIN,
        gross_recorded_at: PLANTED_AT,
        gross_recorded_reason: 'Statement',
      },
      'payments_gross_recorded_check',
    ],
    [
      'a share of an unknown gross',
      'payments',
      foreign,
      { teacher_share_piasters: 1 },
      'payments_teacher_share_both_check',
    ],
    [
      'a known gross with a rate and no share',
      'payments',
      foreign,
      { [GROSS]: 100_000 },
      'payments_teacher_share_both_check',
    ],
    [
      'an unpaid order of 0 with no gateway id',
      'payments',
      free,
      { status: 'failed' },
      'payments_gateway_order_id_check',
    ],
    [
      'a paid order above 0 with no gateway id',
      'payments',
      free,
      { charged_minor: 1 },
      'payments_gateway_order_id_check',
    ],
    [
      'a programme package on in EGP',
      'packages',
      programmePackage(IN_DOLLARS),
      {
        price_30_usd_cents: null,
        price_45_usd_cents: null,
        price_60_usd_cents: null,
        ...IN_POUNDS,
      },
      'packages_programme_shape_check',
    ],
    [
      'a programme package in both',
      'packages',
      programmePackage(IN_DOLLARS),
      { ...IN_POUNDS, is_active: false },
      'packages_programme_shape_check',
    ],
    [
      'a programme package with two dollar prices',
      'packages',
      programmePackage(IN_DOLLARS),
      { price_60_usd_cents: null },
      'packages_programme_shape_check',
    ],
    [
      'a programme package’s dollar price of zero',
      'packages',
      programmePackage(IN_DOLLARS),
      { price_30_usd_cents: 0 },
      'packages_programme_usd_prices_positive_check',
    ],
  ];

  it.each(CASES)(
    'refuses %s by name, and takes the row it breaks',
    async (_, table, good, bad, name) => {
      await undone(async () => {
        expect((await owner.query(insert(table, good))).rowCount).toBe(1);
      });
      await undone(async () => {
        await expect(owner.query(insert(table, { ...good, ...bad }))).rejects.toMatchObject({
          constraint: name,
        });
      });
    },
  );

  it('keeps an inactive programme package in EGP', async () => {
    await undone(async () => {
      const row = programmePackage({ ...IN_POUNDS, is_active: false });
      expect((await owner.query(insert('packages', row))).rowCount).toBe(1);
    });
  });

  it('holds one live country per user, one live use per enrollment and one quote per stage', async () => {
    await undone(async () => {
      const lifted = { lifted_at: PLANTED_AT, lifted_by_admin_id: ADMIN, lift_reason: 'Back' };
      await owner.query(insert('pricing_country_overrides', { ...override, ...lifted }));
      await owner.query(insert('pricing_country_overrides', override));
      await expect(
        owner.query(insert('pricing_country_overrides', override)),
      ).rejects.toMatchObject({ constraint: 'pricing_country_overrides_user_id_live_key' });
    });
    await undone(async () => {
      const use = {
        discount_id: id('301'),
        enrollment_id: ENROLLMENT,
        taken_at: PLANTED_AT,
      };
      await owner.query(insert('discount_uses', { ...use, given_back_at: PLANTED_AT }));
      await owner.query(insert('discount_uses', use));
      await expect(owner.query(insert('discount_uses', use))).rejects.toMatchObject({
        constraint: 'discount_uses_enrollment_id_live_key',
      });
    });
    await undone(async () => {
      await owner.query(insert('price_quotes', quote));
      await owner.query(insert('price_quotes', { ...quote, stage: 'assessment' }));
      await expect(owner.query(insert('price_quotes', quote))).rejects.toMatchObject({
        constraint: 'price_quotes_enrollment_id_stage_key',
      });
    });
  });

  it('takes an EGP order’s charge from its gross, and refuses a foreign one with none', async () => {
    await undone(async () => {
      const { rows } = await owner.query({
        ...insert('payments', order({ gateway_order_id: 'new-4', [GROSS]: 123_45 })),
        text: `${insert('payments', order({ gateway_order_id: 'new-4', [GROSS]: 123_45 })).text}
               RETURNING charged_minor::text`,
      });
      expect(rows).toEqual([{ charged_minor: '12345' }]);
      const { charged_minor: _charged, ...uncharged } = foreign;
      await expect(owner.query(insert('payments', uncharged))).rejects.toMatchObject({
        code: '23502',
        column: 'charged_minor',
      });
    });
  });

  it('keeps a release’s addition within its amount', async () => {
    const release = {
      enrollment_id: ENROLLMENT,
      teacher_user_id: TEACHER,
      milestone: 'recitation_end',
      amount_piasters: 1000,
      due_at: PLANTED_AT,
      topup_piasters: 1000,
    };
    await undone(async () => {
      expect((await owner.query(insert('teacher_share_releases', release))).rowCount).toBe(1);
    });
    await undone(async () => {
      await expect(
        owner.query(insert('teacher_share_releases', { ...release, topup_piasters: 1001 })),
      ).rejects.toMatchObject({ constraint: 'teacher_share_releases_topup_check' });
    });
  });

  it('lets the runtime role decide a rate and rewrite nothing else of it, and delete no row', async () => {
    const asApplication = async (text: string) => {
      await undone(async () => {
        await owner.query(insert('exchange_rates', { ...rate, state: 'waiting' }));
        await owner.query('SET LOCAL ROLE ijazah_app');
        await owner.query(text);
      });
    };
    await asApplication(
      `UPDATE exchange_rates SET state = 'refused', decided_by_admin_id = '${ADMIN}',
              decided_at = now(), reason = 'A wrong rate'`,
    );
    for (const text of [
      `UPDATE exchange_rates SET rate_e8 = 1`,
      `INSERT INTO pricing_countries (code, currency, updated_at) VALUES ('XX', 'XXX', now())`,
      ...[
        'pricing_countries',
        'pricing_country_overrides',
        'exchange_rates',
        'country_discounts',
        'discount_uses',
        'price_quotes',
      ].map((table) => `DELETE FROM ${table}`),
    ]) {
      await expect(asApplication(text), text).rejects.toMatchObject({ code: '42501' });
    }
  });
});
