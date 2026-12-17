# ADR 0032 — Shown in the student's currency, charged in pounds where the gateway charges nothing else

**Status:** accepted · **Date:** 2026-12-17 · **Decided by:** the owner, 2026-12-16, after the gateway's voice answer · **Amends:** [ADR 0031](0031-prices-in-the-students-currency.md) D1, D6 and D9, and the first line of its «Rejected» · SRS DEC-154, FR-PRICE-2, FR-PRICE-13 · ERD changelog row 129 · `specs/006-programme/tasks.md` T067

## Context

ADR 0031 charges each student in his own currency through one integration per currency. The gateway has since said, by
voice and not yet in writing, that its checkout charges Egyptian pounds only, that foreign cards are accepted, and that
the monthly charge of a saved card works on them. As built, no country but Egypt would be payable.

The owner decided the same day that the student still sees his own currency only, the payment screen included, with no
amount in pounds and no line about it.

## Decision

1. **The gateway's setting chooses.** With an integration for the quote's currency, the order is in that currency, as
   ADR 0031 says. Without one, and with the pound's, the order is in pounds. With neither, the country is not payable.
2. **The amount in pounds** is the frozen local amount's worth at the quote's own frozen rates. The instalment fee is
   that worth less the worth of the amount without the fee, so the two parts always add up to the charge.
3. **The order keeps both:** `currency` EGP with its amounts, and `shown_currency` with `shown_minor`. The callback, the
   share, the releases, the refunds and the cases follow the pound's path, unchanged, and nothing waits for the pounds
   received, since they are the amount charged.
4. **The student's consent is to the amount shown,** compared before the conversion.
5. **The student reads the shown currency everywhere.** A refund reads as the same part of the amount shown, rounded to
   the nearest smallest unit, whole when all is refunded. The teacher reads pounds. The administrator reads both.

## Why ADR 0031's rejection no longer holds

It rejected «converting at display and charging pounds» because the owner wanted the student to pay in his own currency.
The gateway does not offer that. Keeping the older path behind the setting costs nothing and brings it back without code
if an integration for a currency is given.

## Consequences

- The student's bank converts the pounds at its own rate, so its statement may differ slightly from the amount shown
  (RISK-15). The owner knows, and refused a line on the screen twice; one sentence in the Terms is suggested, not decided.
- The charge of a month is the same number of pounds each time, the rates being frozen with the offer.
- Currencies of three decimals need no knowledge of the gateway's unit while they are charged in pounds.

## Rejected

- **Removing the per-currency path.** It is built and tested, and the gateway's answer is not yet in writing.
- **Showing the amount in pounds to the student.** The owner's decision.
