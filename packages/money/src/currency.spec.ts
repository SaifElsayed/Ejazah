import { describe, expect, it } from 'vitest';
import {
  addMoney,
  approximateMoney,
  averageUsdCents,
  cappedTotal,
  CURRENCIES,
  CurrencyMismatchError,
  discounted,
  exchanged,
  instalmentFeeOf,
  isCurrency,
  isUsdCents,
  listPrice,
  money,
  MoneyError,
  moneyMonthAmount,
  moneySplitsByMonth,
  moneyText,
  moneyTimes,
  piasters,
  piastersOfMoney,
  platformAddition,
  platformAdditionOfMonth,
  rateOfText,
  rateText,
  refundedMoney,
  refundedPiasters,
  RefundPastChargeError,
  shareOfReceived,
  shareOffRefund,
  shownPart,
  splitOf,
  subtractMoney,
  usdCents,
  usdCentsOfText,
  usdText,
  type Currency,
  type Money,
} from './index.js';

// 006:T053 (ADR 0031 D1, D2, D5, D6, D7; SRS §3.6.4; FR-807, FR-811, FR-812, FR-814, FR-816). The
// worked numbers are the ADR's: $5 a session, a $3 fee, 40 sessions, 4 a month, and 50 EGP, 3.75 SAR
// and 0.307 KWD to the dollar.

const RATE = {
  EGP: rateOfText('50'),
  SAR: rateOfText('3.75'),
  KWD: rateOfText('0.307'),
};
const SESSION_usd_cents = usdCents(500);
const ASSESSMENT_usd_cents = usdCents(300);
const egp = (amount: number): Money => money('EGP', amount);
const sar = (amount: number): Money => money('SAR', amount);
const kwd = (amount: number): Money => money('KWD', amount);

describe('the amounts’ types (ADR 0031 D1)', () => {
  it('holds whole, safe, non-negative amounts only', () => {
    for (const bad of [0.5, -1, Number.NaN, Number.POSITIVE_INFINITY, 2 ** 53]) {
      expect(() => usdCents(bad)).toThrow(MoneyError);
      expect(() => money('SAR', bad)).toThrow(MoneyError);
      expect(isUsdCents(bad)).toBe(false);
    }
    expect(Object.is(usdCents(-0), 0)).toBe(true);
    expect(Object.is(money('EGP', -0).amount_minor, 0)).toBe(true);
  });

  it('names in its refusal the kind of amount refused', () => {
    expect(() => usdCents(0.5)).toThrow(/US cents/);
    expect(() => money('KWD', 0.5)).toThrow(/KWD/);
  });

  it('refuses two currencies in one operation', () => {
    const operations: (() => unknown)[] = [
      () => addMoney(egp(1), sar(1)),
      () => subtractMoney(egp(1), sar(1)),
      () => refundedMoney(egp(0), sar(1), egp(1)),
      () => refundedMoney(sar(0), egp(1), egp(1)),
      () => shareOfReceived(piasters(1), egp(1), sar(0), 70),
      () => splitOf(egp(1), sar(0), 70),
      () => platformAddition(egp(2), sar(1), 70, RATE.SAR, RATE.EGP),
      () => cappedTotal(egp(2), sar(1), piasters(1), 70, RATE.SAR, RATE.EGP),
      () => refundedPiasters(piasters(1), egp(1), sar(1)),
      () => shareOffRefund(piasters(1), egp(1), sar(1)),
    ];
    for (const operation of operations) expect(operation).toThrow(CurrencyMismatchError);
  });

  it('adds and subtracts one currency, and never goes below nothing', () => {
    expect(addMoney(egp(49_252), egp(900))).toEqual(egp(50_152));
    expect(subtractMoney(sar(76_000), sar(1_200))).toEqual(sar(74_800));
    expect(() => subtractMoney(egp(1), egp(2))).toThrow(MoneyError);
    expect(() => addMoney(egp(Number.MAX_SAFE_INTEGER), egp(1))).toThrow(MoneyError);
  });
});

describe('the currencies (ADR 0031 D1’s table)', () => {
  const rows: [Currency[], number, number, number][] = [
    [['EGP', 'SAR', 'AED', 'QAR', 'TRY', 'MAD', 'DZD', 'SDG', 'ILS'], 2, 100, 1],
    [['KWD', 'BHD', 'OMR', 'JOD'], 3, 100, 10],
    [['LYD', 'TND'], 3, 1000, 10],
    [['IQD'], 3, 1000, 1000],
    [['LBP', 'SYP', 'YER', 'IRR'], 2, 100, 100],
  ];

  it('gives each its decimals, its price step and its pay step, and holds no other', () => {
    for (const [codes, decimals, priceStep, payStep] of rows) {
      for (const code of codes) expect(CURRENCIES[code]).toEqual({ decimals, priceStep, payStep });
    }
    expect(Object.keys(CURRENCIES).sort()).toEqual(rows.flatMap(([codes]) => codes).sort());
  });

  it('tells a currency it holds from another text', () => {
    expect(isCurrency('KWD')).toBe(true);
    for (const other of ['USD', 'kwd', '', 'toString', '__proto__']) {
      expect(isCurrency(other)).toBe(false);
    }
  });
});

describe('a rate, whole units × 10^8 read from text', () => {
  it('reads and writes it exactly', () => {
    expect(rateOfText('50')).toBe(5_000_000_000);
    expect(rateOfText('3.75')).toBe(375_000_000);
    expect(rateOfText('0.307')).toBe(30_700_000);
    expect(rateOfText('1312500')).toBe(131_250_000_000_000);
    expect(rateText(rateOfText('0.307'))).toBe('0.307');
    expect(rateText(rateOfText('50'))).toBe('50');
  });

  it('rounds past eight decimals half up', () => {
    expect(rateOfText('0.000000015')).toBe(2);
    expect(rateOfText('0.000000014')).toBe(1);
    expect(rateOfText('1.999999995')).toBe(200_000_000);
  });

  it('refuses zero, a sign, an exponent, an empty and an unsafe one', () => {
    const texts = [
      '0',
      '0.00',
      '0.000000001',
      '-3',
      '+3',
      '3e2',
      '',
      '.5',
      '5.',
      '1,000',
      '90071992548',
    ];
    for (const bad of texts) expect(() => rateOfText(bad)).toThrow(RangeError);
  });
});

describe('what is typed in dollars (FR-804)', () => {
  it('reads dollars with at most two decimals, Arabic digits too', () => {
    expect(usdCentsOfText('5')).toBe(500);
    expect(usdCentsOfText('٥٫٥')).toBe(550);
    for (const bad of ['5.005', '', '-5', '5$']) expect(usdCentsOfText(bad)).toBeNull();
    expect(usdText(usdCents(550))).toBe('5.50');
    expect(usdText(usdCents(500))).toBe('5');
  });

  it('averages them to the cent, half up', () => {
    expect(averageUsdCents([usdCents(400), usdCents(600)])).toBe(500);
    expect(averageUsdCents([usdCents(500), usdCents(501)])).toBe(501);
    expect(() => averageUsdCents([] as never)).toThrow(RangeError);
  });
});

describe('the price and the discount (FR-807; ADR 0031 D2)', () => {
  it('prices Palestine in shekels and Jordan in dinars (the owner, 2026-12-15)', () => {
    expect(listPrice(SESSION_usd_cents, 'ILS', rateOfText('3.71'))).toEqual(money('ILS', 1_900));
    expect(listPrice(SESSION_usd_cents, 'JOD', rateOfText('0.709'))).toEqual(money('JOD', 3_600));
  });

  it('converts a session and rounds it up to the price step', () => {
    expect(listPrice(SESSION_usd_cents, 'EGP', RATE.EGP)).toEqual(egp(25_000));
    expect(listPrice(SESSION_usd_cents, 'SAR', RATE.SAR)).toEqual(sar(1_900));
    expect(listPrice(SESSION_usd_cents, 'KWD', RATE.KWD)).toEqual(kwd(1_600));
  });

  it('converts the fee the same way', () => {
    expect(listPrice(ASSESSMENT_usd_cents, 'EGP', RATE.EGP)).toEqual(egp(15_000));
    expect(listPrice(ASSESSMENT_usd_cents, 'SAR', RATE.SAR)).toEqual(sar(1_200));
    expect(listPrice(ASSESSMENT_usd_cents, 'KWD', RATE.KWD)).toEqual(kwd(1_000));
  });

  it('gives whole units where the currency has no smaller one in use', () => {
    const rates: [Currency, string, number][] = [
      ['IQD', '1310.333', 6_552_000],
      ['LBP', '89550.11', 44_775_100],
      ['YER', '250.25', 125_200],
      ['SYP', '13001.5', 6_500_800],
      ['IRR', '1312500.5', 656_250_300],
    ];
    for (const [currency, rate, amount] of rates) {
      expect(listPrice(SESSION_usd_cents, currency, rateOfText(rate))).toEqual(
        money(currency, amount),
      );
    }
  });

  it('shows an equivalent as it is, to the smallest unit and not the step', () => {
    expect(approximateMoney(SESSION_usd_cents, 'SAR', RATE.SAR)).toEqual(sar(1_875));
    expect(approximateMoney(SESSION_usd_cents, 'KWD', RATE.KWD)).toEqual(kwd(1_535));
  });

  it('takes a discount off and rounds up again', () => {
    expect(discounted(egp(25_000), 50)).toEqual(egp(12_500));
    expect(discounted(egp(15_000), 50)).toEqual(egp(7_500));
    expect(discounted(egp(25_000), 99)).toEqual(egp(300));
    expect(discounted(egp(25_000), 100)).toEqual(egp(0));
    expect(discounted(sar(1_900), 0)).toEqual(sar(1_900));
    for (const bad of [-1, 101, 0.5]) expect(() => discounted(egp(1), bad)).toThrow(RangeError);
  });

  it('multiplies by whole sessions', () => {
    expect(moneyTimes(egp(12_500), 40)).toEqual(egp(500_000));
    expect(moneyTimes(sar(1_900), 40)).toEqual(sar(76_000));
    expect(moneyTimes(kwd(1_600), 40)).toEqual(kwd(64_000));
    for (const bad of [0, 1.5, -1]) expect(() => moneyTimes(egp(1), bad)).toThrow(RangeError);
  });

  it('writes an amount with its currency’s decimals', () => {
    expect(moneyText(kwd(6_420))).toBe('6.420');
    expect(moneyText(egp(50_152))).toBe('501.52');
    expect(moneyText(egp(5))).toBe('0.05');
  });
});

describe('a month of the rest (FR-748, FR-807)', () => {
  const months = (rest: Money): number[] =>
    Array.from({ length: 10 }, (_, index) => moneyMonthAmount(rest, 40, index + 1, 1).amount_minor);

  it('rounds a session up to the pay step, the last month taking the remainder', () => {
    expect(months(egp(492_500))).toEqual([...Array.from({ length: 9 }, () => 49_252), 49_232]);
    expect(months(sar(74_800))).toEqual(Array.from({ length: 10 }, () => 7_480));
    expect(months(kwd(63_000))).toEqual([...Array.from({ length: 9 }, () => 6_320), 6_120]);
  });

  it('sums back to the rest, over several weekly times too', () => {
    const rest = kwd(63_000);
    const total = [1, 2, 3, 4].reduce(
      (sum, month) => sum + moneyMonthAmount(rest, 40, month, 3).amount_minor,
      0,
    );
    expect(total).toBe(63_000);
  });

  it('refuses a month outside the plan, and a rest that does not split', () => {
    expect(() => moneyMonthAmount(egp(492_500), 40, 11, 1)).toThrow(RangeError);
    expect(() => moneyMonthAmount(egp(492_500), 40, 0, 1)).toThrow(RangeError);
    expect(moneySplitsByMonth(egp(492_500), 40, 1)).toBe(true);
    expect(moneySplitsByMonth(egp(38_416), 197, 1)).toBe(false);
    expect(moneySplitsByMonth(egp(0), 40, 1)).toBe(false);
    expect(() => moneyMonthAmount(egp(38_416), 197, 1, 1)).toThrow(RangeError);
  });
});

describe('the instalment fee (FR-811; ADR 0031 D5)', () => {
  const base_piasters = piasters(300);
  const fee = (currency: Currency, rate: typeof RATE.EGP, factor: number) =>
    instalmentFeeOf({ base_piasters, months: 10, factor, currency, rate, egpRate: RATE.EGP });

  it('is the base × the months × the factor, converted and rounded up, then by the month', () => {
    expect(fee('EGP', RATE.EGP, 3)).toEqual({ total: egp(9_000), month: egp(900) });
    expect(fee('SAR', RATE.SAR, 5)).toEqual({ total: sar(1_200), month: sar(120) });
    expect(fee('KWD', RATE.KWD, 5)).toEqual({ total: kwd(1_000), month: kwd(100) });
  });

  it('makes the month’s charge and the total by instalments', () => {
    expect(addMoney(egp(49_252), fee('EGP', RATE.EGP, 3).month)).toEqual(egp(50_152));
    expect(addMoney(egp(49_232), fee('EGP', RATE.EGP, 3).month)).toEqual(egp(50_132));
    expect(addMoney(sar(7_480), fee('SAR', RATE.SAR, 5).month)).toEqual(sar(7_600));
    expect(addMoney(kwd(6_320), fee('KWD', RATE.KWD, 5).month)).toEqual(kwd(6_420));
    expect(addMoney(kwd(6_120), fee('KWD', RATE.KWD, 5).month)).toEqual(kwd(6_220));
  });

  it('is nothing at a base or a factor of 0, and refuses a count that is not whole', () => {
    expect(fee('EGP', RATE.EGP, 0)).toEqual({ total: egp(0), month: egp(0) });
    expect(() => fee('EGP', RATE.EGP, 1.5)).toThrow(RangeError);
    expect(() => fee('EGP', RATE.EGP, -1)).toThrow(RangeError);
    const noMonths = { base_piasters, months: 0, factor: 3, currency: 'EGP' } as const;
    expect(() => instalmentFeeOf({ ...noMonths, rate: RATE.EGP, egpRate: RATE.EGP })).toThrow(
      /at least 1/,
    );
  });

  it('rounds a month up where the total does not divide', () => {
    const seven = instalmentFeeOf({
      base_piasters,
      months: 7,
      factor: 5,
      currency: 'SAR',
      rate: RATE.SAR,
      egpRate: RATE.EGP,
    });
    expect(seven).toEqual({ total: sar(800), month: sar(115) });
  });
});

describe('the teacher’s share of what a payment brought (FR-812; ADR 0031 D6)', () => {
  it('is the rate of the pounds received, the instalment fee’s part left out', () => {
    expect(shareOfReceived(piasters(101_333), sar(7_600), sar(120), 70)).toBe(69_814);
    expect(shareOfReceived(piasters(90_000), sar(7_600), sar(120), 70)).toBe(62_006);
    expect(shareOfReceived(piasters(50_152), egp(50_152), egp(900), 70)).toBe(34_477);
    expect(shareOfReceived(piasters(7_500), egp(7_500), egp(0), 70)).toBe(5_250);
  });

  it('is nothing on an order of 0, and refuses a fee past the charge or a rate past 100', () => {
    expect(shareOfReceived(piasters(0), egp(0), egp(0), 70)).toBe(0);
    expect(() => shareOfReceived(piasters(1), egp(1), egp(2), 70)).toThrow(MoneyError);
    expect(() => shareOfReceived(piasters(1), egp(1), egp(0), 101)).toThrow(RangeError);
  });

  it('sends the same part in the order’s currency, to its pay step, never past the price', () => {
    expect(splitOf(sar(7_600), sar(120), 70)).toEqual(sar(5_236));
    expect(splitOf(egp(50_152), egp(900), 70)).toEqual(egp(34_477));
    expect(splitOf(kwd(6_420), kwd(100), 70)).toEqual(kwd(4_430));
    expect(splitOf(kwd(6_420), kwd(100), 100)).toEqual(kwd(6_320));
  });
});

describe('what the platform adds under a discount it bears alone (FR-814; ADR 0031 D7)', () => {
  const add = (list: Money, paid: Money) => platformAddition(list, paid, 70, RATE.EGP, RATE.EGP);

  it('is the rate of the discount’s amount, in pounds', () => {
    expect(add(egp(15_000), egp(7_500))).toBe(5_250);
    expect(add(egp(985_000), egp(492_500))).toBe(344_750);
    expect(add(egp(985_000), egp(985_000))).toBe(0);
    expect(() => add(egp(1), egp(2))).toThrow(MoneyError);
  });

  it('is the ADR’s at 99 %: 6,812.40 on the programme and 103.60 on the fee', () => {
    expect(add(egp(985_000), egp(11_800))).toBe(681_240);
    expect(add(egp(15_000), egp(200))).toBe(10_360);
  });

  it('converts another currency’s discount at the frozen rates, up to the piaster', () => {
    // 38 SAR of 76 off: 38 ÷ 3.75 × 50 × 70 % = 354.67.
    expect(platformAddition(sar(7_600), sar(3_800), 70, RATE.SAR, RATE.EGP)).toBe(35_467);
  });

  it('is split over the months, the last taking the remainder of exactly the whole', () => {
    const months = Array.from({ length: 10 }, (_, index) =>
      platformAdditionOfMonth({
        listRest: egp(985_000),
        rest: egp(492_500),
        sessionCount: 40,
        month: index + 1,
        weeklyTimes: 1,
        ratePercent: 70,
        rate: RATE.EGP,
        egpRate: RATE.EGP,
      }),
    );
    expect(months[0]).toBe(34_474);
    expect(months[9]).toBe(34_484);
    expect(months.reduce((sum, amount_piasters) => sum + amount_piasters, 0)).toBe(344_750);
  });

  // PR #176 r1 Minor 3: $3 a session and a $3 fee, 40 % borne by the platform under 500 EGP, 60 sessions.
  it('gives the last month what is left where its list amount rounds under its paid one', () => {
    const listRest = kwd(59_000);
    const rest = kwd(55_100);
    expect(moneyMonthAmount(listRest, 60, 15, 1).amount_minor).toBeLessThan(
      moneyMonthAmount(rest, 60, 15, 1).amount_minor,
    );
    const months = Array.from({ length: 15 }, (_, index) =>
      platformAdditionOfMonth({
        listRest,
        rest,
        sessionCount: 60,
        month: index + 1,
        weeklyTimes: 1,
        ratePercent: 70,
        rate: RATE.KWD,
        egpRate: RATE.EGP,
      }),
    );
    expect(months.reduce((sum, amount_piasters) => sum + amount_piasters, 0)).toBe(
      platformAddition(listRest, rest, 70, RATE.KWD, RATE.EGP),
    );
  });

  it('lowers the discount where the ceiling is passed, and only there', () => {
    const cap = (ceiling: number, off: Money) =>
      cappedTotal(egp(1_000_000), off, piasters(ceiling), 70, RATE.EGP, RATE.EGP);
    expect(cap(700_000, egp(0))).toEqual(egp(0));
    expect(cap(350_000, egp(500_000))).toEqual(egp(500_000));
    const capped = cap(300_000, egp(500_000));
    expect(capped).toEqual(egp(571_500));
    expect(add(egp(1_000_000), capped)).toBe(299_950);
    expect(cap(0, egp(500_000))).toEqual(egp(1_000_000));
    // A list total off the price step is never rounded past itself.
    const offStep = cappedTotal(kwd(64_050), kwd(0), piasters(0), 70, RATE.KWD, RATE.EGP);
    expect(offStep).toEqual(kwd(64_050));
  });

  it('never passes the ceiling in another currency', () => {
    for (const ceiling of [1, 99, 12_345, 250_001]) {
      const list = kwd(64_000);
      const total = cappedTotal(list, kwd(0), piasters(ceiling), 70, RATE.KWD, RATE.EGP);
      const added_piasters = platformAddition(list, total, 70, RATE.KWD, RATE.EGP);
      expect(added_piasters).toBeLessThanOrEqual(ceiling);
      expect(total.amount_minor % CURRENCIES.KWD.priceStep).toBe(0);
    }
  });

  it('caps nothing at a share of 0, which adds nothing', () => {
    expect(cappedTotal(egp(100), egp(0), piasters(0), 0, RATE.EGP, RATE.EGP)).toEqual(egp(0));
  });
});

describe('a refund (FR-816)', () => {
  it('adds to the order’s refunded total, refused past the charge', () => {
    expect(refundedMoney(sar(0), sar(7_600), sar(7_600))).toEqual(sar(7_600));
    expect(() => refundedMoney(sar(1), sar(7_600), sar(7_600))).toThrow(RefundPastChargeError);
  });

  it('is the same part of the pounds, the whole on a whole refund', () => {
    expect(refundedPiasters(piasters(101_333), sar(7_600), sar(7_600))).toBe(101_333);
    expect(refundedPiasters(piasters(101_333), sar(3_800), sar(7_600))).toBe(50_667);
    expect(refundedPiasters(piasters(0), egp(0), egp(0))).toBe(0);
  });

  // 006:T067 (FR-PRICE-13): 760.00 SAR charged as 10,133.33 EGP.
  it('is the same part of the amount shown, on an order charged in pounds', () => {
    const [shown, charged] = [sar(76_000), egp(1_013_333)];
    expect(shownPart(shown, charged, charged)).toEqual(shown);
    expect(shownPart(shown, egp(506_667), charged)).toEqual(sar(38_000));
    expect(shownPart(shown, egp(0), charged)).toEqual(sar(0));
    expect(shownPart(money('KWD', 64_000), egp(506_667), charged)).toEqual(money('KWD', 32_000));
    expect(shownPart(sar(0), egp(0), egp(0))).toEqual(sar(0));
    expect(() => shownPart(shown, egp(1_013_334), charged)).toThrow(RefundPastChargeError);
  });

  it('takes off the share the proportion it bears to the price', () => {
    expect(shareOffRefund(piasters(69_814), sar(3_740), sar(7_480))).toBe(34_907);
    expect(shareOffRefund(piasters(69_814), sar(7_480), sar(7_480))).toBe(69_814);
    expect(() => shareOffRefund(piasters(1), sar(2), sar(1))).toThrow(RefundPastChargeError);
  });
});

describe('an amount’s value in pounds at two rates', () => {
  it('is itself in pounds, and converted to the nearest piaster otherwise', () => {
    expect(piastersOfMoney(egp(500_000), RATE.EGP, RATE.EGP)).toBe(500_000);
    expect(piastersOfMoney(sar(76_000), RATE.SAR, RATE.EGP)).toBe(1_013_333);
    expect(piastersOfMoney(kwd(64_000), RATE.KWD, RATE.EGP)).toBe(1_042_345);
  });
});

describe('an amount paid in one currency as part of a price in another (006:T080)', () => {
  const to = (currency: 'EGP' | 'SAR' | 'KWD') => ({ currency, rate: RATE[currency] });

  it('is itself in the same currency, whatever the rate since', () => {
    expect(exchanged(egp(7_500), rateOfText('40'), to('EGP'))).toEqual(egp(7_500));
  });

  it('is its worth at the two rates, up to the price step: in the payer’s favour', () => {
    // 75 EGP at 50 is $1.50: 5.625 SAR, so 6; 0.4605 KWD, so 0.500 at that currency's step.
    expect(exchanged(egp(7_500), RATE.EGP, to('SAR'))).toEqual(sar(600));
    const inDinars = exchanged(egp(7_500), RATE.EGP, to('KWD'));
    expect(inDinars.amount_minor % CURRENCIES.KWD.priceStep).toBe(0);
    expect(inDinars.amount_minor).toBeGreaterThanOrEqual(461);
    expect(inDinars.amount_minor).toBeLessThan(461 + CURRENCIES.KWD.priceStep);
    // 12 SAR at 3.75 is $3.20: 160 EGP.
    expect(exchanged(sar(1_200), RATE.SAR, to('EGP'))).toEqual(egp(16_000));
  });
});
