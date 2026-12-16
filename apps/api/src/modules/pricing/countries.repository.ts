// 006:T056: the queries over `pricing_countries` and `pricing_country_overrides` (ERD §15 rule 113).
// The application may not add a country, and a user has one live override (a partial unique).
import type { Currency } from '@ijazah/money';
import { isCurrency } from '@ijazah/money';

import type { Transaction } from '../../platform/db/prisma.repository.js';

export interface CountryRow {
  readonly code: string;
  readonly currency: Currency;
  readonly enabled: boolean;
  readonly updatedAt: Date;
  readonly updatedByAdminId: string | null;
  readonly updatedByAdmin: { readonly displayName: string } | null;
}

/** An administrator's country for a user, in force. */
export interface UserCountryRow {
  readonly id: string;
  readonly countryCode: string;
  readonly reason: string;
  readonly setAt: Date;
  readonly setByAdminId: string;
  readonly setByAdmin: { readonly displayName: string };
}

/** Who acts, when and why. */
export interface CountryDecision {
  readonly adminId: string;
  readonly at: Date;
  readonly reason: string;
}

/** The supported countries, or those named, by code. Twenty, seeded by the migration. */
export async function countriesOf(
  tx: Transaction,
  codes?: readonly string[],
): Promise<readonly CountryRow[]> {
  const rows = await tx.pricingCountry.findMany({
    where: codes === undefined ? {} : { code: { in: [...codes] } },
    orderBy: { code: 'asc' },
    select: {
      code: true,
      currency: true,
      enabled: true,
      updatedAt: true,
      updatedByAdminId: true,
      updatedByAdmin: { select: { displayName: true } },
    },
  });
  return rows.map(({ currency, ...row }) => {
    if (!isCurrency(currency)) throw new Error(`A country in an unknown currency: ${row.code}`);
    return { ...row, currency };
  });
}

/** Turns the country on or off; false when it already is, or is not a supported one. */
export async function switchCountry(
  tx: Transaction,
  code: string,
  enabled: boolean,
  by: Pick<CountryDecision, 'adminId' | 'at'>,
): Promise<boolean> {
  const { count } = await tx.pricingCountry.updateMany({
    where: { code, enabled: !enabled },
    data: { enabled, updatedByAdminId: by.adminId, updatedAt: by.at },
  });
  return count === 1;
}

export function userCountryOf(tx: Transaction, userId: string): Promise<UserCountryRow | null> {
  return tx.pricingCountryOverride.findFirst({
    where: { userId, liftedAt: null },
    select: {
      id: true,
      countryCode: true,
      reason: true,
      setAt: true,
      setByAdminId: true,
      setByAdmin: { select: { displayName: true } },
    },
  });
}

export async function insertUserCountry(
  tx: Transaction,
  { userId, countryCode }: { readonly userId: string; readonly countryCode: string },
  { adminId, at, reason }: CountryDecision,
): Promise<void> {
  await tx.pricingCountryOverride.create({
    data: { userId, countryCode, reason, setByAdminId: adminId, setAt: at },
  });
}

export async function liftUserCountry(
  tx: Transaction,
  id: string,
  { adminId, at, reason }: CountryDecision,
): Promise<void> {
  await tx.pricingCountryOverride.update({
    where: { id, liftedAt: null },
    data: { liftedAt: at, liftedByAdminId: adminId, liftReason: reason },
  });
}
