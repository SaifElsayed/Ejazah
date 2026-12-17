# ADR 0031 — Prices typed in dollars, paid in the student's currency, received in pounds

**Status:** accepted · **Date:** 2026-12-15 · **Decided by:** the owner, 2026-11-30 (typed in B-MK's review session) and 2026-12-15 (typed in the country batch's review session) · **Amends:** [ADR 0007](0007-direct-gateway-checkout.md) (one currency), [ADR 0025](0025-commission-teacher-share-held-to-milestones-and-payment-mode.md) D1, D2 and D4, [ADR 0024](0024-assessment-and-ijazah-programme-by-instalments.md) (the month's amount) · SRS DEC-147 to DEC-153, §3.6.4 · ERD changelog rows 120 to 126 · `specs/006-programme/tasks.md` T053 to T066

> **Amended 2026-12-17 by [ADR 0032](0032-shown-in-the-students-currency-charged-in-pounds.md):** where the gateway has no integration for a currency the order is charged in pounds, the student still reading his own currency (D1, D6, D9, and the first line of «Rejected»).

## Context

Every price is in Egyptian pounds today: one currency constant, one money type, one set of columns. The owner wants each
student of the Gulf and the Middle East to see and pay in his own currency, the teachers and the administrator to type
in US dollars, Egypt to pay half, and the platform to go on receiving pounds. The product is not in production, so old
trial prices need no conversion.

Two facts from outside shape the design:
- The gateway's documentation says an order's currency must match the currency of its integration id. It does not say
  what it reports as received, nor its unit for a currency of three decimals. The owner's word is to treat local
  currencies, the split and saved cards in them as available, and to meet a problem when it comes.
- Google's integration guide says the Play country `getBillingConfigAsync` answers is not to be stored, is to be used
  once, and is not to build a user's profile (developer.android.com/google/play/billing/integrate, read 2026-12-15).

## Decision

### D1 — Three kinds of amount, never mixed

| Kind | Type in `packages/money` | Names end | Holds |
|---|---|---|---|
| Egyptian pounds | `Piasters`, unchanged | `_piasters` | What the platform receives and what a teacher is owed |
| US dollars | `UsdCents`, new | `_usd_cents` | What a teacher or an administrator types |
| The order's currency | `Money`: a currency and a whole number of its smallest units, new | `_minor`, beside a `currency` | What a student sees, pays and is refunded |

All are safe integers. Two `Money` of different currencies in one operation throw `CurrencyMismatchError`. A rate is
not money: it is units of a currency for one dollar times 10^8, a whole number (`rate_e8`), read from the source's
text with no float arithmetic. Keeping `_piasters` for pounds alone leaves the releases, the payouts and the teacher's
dues as they are.

Each currency has three numbers, constants of the currency and not settings: its decimals (ISO 4217), its **price
step**, to which a session's price, a fee and the instalment fee are rounded up, and its **pay step**, to which a month
is rounded up.

| Countries | Currency | Decimals | Price step | Pay step |
|---|---|---|---|---|
| EG, SA, AE, QA, TR, MA, DZ, SD, PS | EGP, SAR, AED, QAR, TRY, MAD, DZD, SDG, ILS | 2 | 1 | 0.01 |
| KW, BH, OM, JO | KWD, BHD, OMR, JOD | 3 | 0.1 | 0.010 |
| LY, TN | LYD, TND | 3 | 1 | 0.010 |
| IQ | IQD | 3 | 1 | 1 |
| LB, SY, YE, IR | LBP, SYP, YER, IRR | 2 | 1 | 1 |

The pay step of 0.010 keeps every amount whole in hundredths too, so it can be sent whichever unit the gateway turns
out to use for three decimals. The last five currencies have no smaller unit in use.

### D2 — The amount, in this order

1. The session's dollars × the rate, rounded up to the price step: the **list price**.
2. Less the country's discount, rounded up to the price step: the **student's price**.
3. × the sessions: the total. Less the assessment's fee as paid: the rest.
4. By months: the rest ÷ the sessions, rounded up to the pay step, × the month's sessions; the last month takes the
   remainder (DEC-117's rule). Plus the month's instalment fee (D5).

The server computes every amount a student reads or pays; the phone formats one and never computes it. The teacher's
editor alone computes while a price is typed, with `packages/money` on rates and discounts the server gives it.

Worked, with $5 a session, a $3 fee, 40 sessions and 4 a month, at 50 EGP, 3.75 SAR and 0.307 KWD to the dollar:

| | Egypt, 50 % | Saudi Arabia | Kuwait |
|---|---|---|---|
| List price · student's price | 250 · 125 EGP | 19 · 19 SAR | 1.600 · 1.600 KWD |
| Fee, list · paid | 150 · 75 EGP | 12 · 12 SAR | 1.000 · 1.000 KWD |
| Total · rest in full | 5,000 · 4,925 EGP | 760 · 748 SAR | 64.000 · 63.000 KWD |
| A month · the last month | 492.52 · 492.32 EGP | 74.80 · 74.80 SAR | 6.320 · 6.120 KWD |
| Instalment fee: all · a month | 90 · 9 EGP | 12 · 1.20 SAR | 1.000 · 0.100 KWD |
| Charged a month · the last | 501.52 · 501.32 EGP | 76.00 · 76.00 SAR | 6.420 · 6.220 KWD |
| Total in full · by months | 5,000 · 5,090 EGP | 760 · 772 SAR | 64.000 · 65.000 KWD |

### D3 — The country is a claim, read at each request and never put on the profile

A small native module reads the Play country afresh when the app comes to the front and before a price is asked for. The
app sends it as a header with its requests; the server turns it into the **pricing country** of that request:
1. an administrator's own country for that user, set with a reason, wins;
2. else the header, when it names a country that is on and payable;
3. else none: browsing only. For a renewal alone, none falls back on the country the subscription it renews was
   priced in, read from that sale's quote (the owner, 2026-12-15): a passing failure of Google Play must not cost a
   student their weekly times.

Passing failures (the network, the service, a lost connection) are asked again by the app, and once more when the
student books; a phone without Google Play is told to install from it, one whose Google Play did not answer to try again.

It is stored only where it prices something: on the hold, then in the frozen quote (D4). No user row carries it, which
keeps to the spirit of Google's note; that a paid order keeps the country it was priced for is a record of the sale.
The use of this country for a sale outside Play Billing is not addressed by the pages read. It is a known risk
the owner accepted (2026-12-15), and the module is the one thing to replace if Google objects.

**What stops a forged country: nothing, in this release.** Someone who rewrites the app's requests can claim Egypt and
pay half. An ordinary user cannot: the app has no field for it, and Play lets the country be changed only from inside
the new country, with a payment method from it, at most once in 90 days. The administrator sees every subscription's
country, filters by it, and can set a user's country for what comes after. Closing it needs Play Integrity or a check
of the card's country; neither is in this batch.

Test builds choose the country by hand. The app shows that row only while the server's payment mode is `test`, and a
country marked «test» is read as no country by a server in `live` mode, so the hand-set country cannot price a live
order.

### D4 — What is frozen, and when

One `price_quotes` row per enrollment and stage (`assessment`, `offer`): country, currency, the currency's rate and the
pound's, dollars, list and student's price, discount (which, percent, bearer), the total, and the month's instalment
fee.

| Moment | What is fixed |
|---|---|
| The hold | The country. The amount shown is today's |
| «ادفع» on the assessment, and the free assessment's booking | The assessment's quote. Were the rate, the discount or the fee to change since the hold, `SUMMARY_CHANGED` shows the new amount before any payment, as today. A retry uses the same quote |
| The offer is sent | The offer's quote: the **assessment's country and currency**, so the fee deducted is in the same currency, with the offer day's rates and discount. Every month is charged from it |
| A package booked again with no assessment | The country at the booking; the rest at the offer |
| A renewal opens | The dollars, the discount and that day's rates. The country is the student's at the payment, so a student who moved pays in the new country at the opening day's rate; until then the renewal shows the country his app reports |
| A next-month change is being chosen (DEC-124) | Nothing: it is an estimate, at the day's rate and discount, for the student's country as the app reports it. The month ending keeps its own frozen amounts |

The student reads that estimate in their own currency, marked as such. The teacher reads their own expected share in
pounds, never the student's price or country.

A renewal repriced for another country changes its discount with its quote, in one transaction: the use of the old
country's discount is given back and one of the new country's is taken, both discount rows locked in the order of their
ids. If the new one's last use is gone, the renewal is priced without it.

A running subscription never changes: not with the rate, nor the student's country, nor a discount, nor its country
turned off. A country turned off, or with no rate, refuses new bookings, new assessments and renewals; an offer already
due after a held assessment is still sent and paid.

### D5 — The instalment fee

3 EGP × the months × 3 in Egypt or × 5 elsewhere, converted at the offer's rates, rounded up to the price step, then
divided by the months and rounded up to the pay step: the same each month. The three numbers are settings. No discount
touches it. It is kept apart on the order (`instalment_fee_minor`), is inside the month's amount, the total by months
and the amount of the consent, and no screen names it as a line. None of it is the teacher's. It is refunded only when
an ijazah teacher withdraws, for the months paid: ten months in Egypt are 90 EGP, 9 a month; three paid, 27 back.

A package whose total is 0 is paid in full only: instalments would charge the fee alone.

### D6 — What the teacher gets

Each order brings in pounds (`gross_piasters`, whose meaning becomes «the EGP this payment brought, before the
gateway's fee»). On an EGP order it is the amount charged, known at once. On any other it is empty until known.

- **The share of the payment:** the order's rate (70 %) of those pounds, less the part that is the instalment fee,
  rounded up. A Saudi month of 76.00 SAR that brought 1,013.33 EGP: 1,013.33 × 74.80 ÷ 76.00 × 70 % = **698.14 EGP**.
  The gateway is sent the same part in the order's own currency as the split: 70 % of 74.80 = 52.36 SAR.
- **Where the pounds come from:** a field of the gateway's paid event (`received_piasters`), which the stand-in fills.
  The Paymob adapter answers none for a foreign currency until contracting names the field. The student's payment is
  confirmed either way. Until it is known, the teacher reads that the amount is set once the payment is received, no
  release of that order falls due, and the administrator has a line for it, where he types the figure from the
  gateway's dashboard with a reason.
- **`refuseAnotherCharge` stays strict:** the amount and the currency of the event against the order's own. The pounds
  are a second figure beside them and refuse nothing.
- **The half release (25 %)** is taken on the offer's total valued in pounds at its frozen rates, capped at what is
  held, as today.
- **Refunds** are in the order's currency. A refund takes off the teacher's share in the proportion it bears to the
  order's price, the instalment fee left out.

### D7 — The country discount

One current discount per country: percent (1 to 100), bearer, permanent or dated, on or off, and whether the app
explains it, with its text. It covers the package and the assessment's fee. Percent, bearer and limits are fixed for a
discount; a different one is a new row. Egypt starts with 50 %, both parties, permanent, not explained.

**Borne by both:** the teacher's share is of what the student paid. Nothing else changes.

**Borne by the platform alone:** the teacher's share is of the price before the discount, in two parts kept apart:
- the share of the payment, through the split, as D6;
- the **platform's addition** (`teacher_topup_piasters`): 70 % of the discount's amount on that order, in pounds at the
  quote's rates, paid by the administrator outside the gateway and released at the same milestones, shown on its own.

So ERD §15 rule 52 stands for the split, which can never exceed what was paid, and only the sum may pass it (rule 119).
On Egypt's example at 50 % borne by the platform, in full: 3,447.50 from the payment and 3,447.50 added.

Two limits, both required on such a discount:
- **The number of subscriptions.** A use is taken under a lock on the discount's row when the first quote with it is
  frozen, so of two students at the last one, one gets it. It is given back when the subscription ends, only if no paid
  order of it carries an addition: a student who pays the assessment and goes no further has already cost 52.50 EGP, so
  that use is spent. Each enrollment counts one, a renewal included.
- **The most the platform adds for one subscription**, the assessment's addition and the programme's together:
  at 7,000 with 52.50 added on the fee, the offer may add 6,947.50. Past it, the student's price falls by less. The
  months' additions are parts of the offer's one figure, the last month taking the remainder. The panel shows the product before the discount is turned on: 20 × 7,000 = 140,000 EGP.

**An order of 0.** The gateway is not called. The server writes the order `paid` with 0 and confirms the enrollment in
the same transaction, by the confirm step's own function, as the free assessment does. Only an amount the server itself
computed as 0 takes this path, so no manual path to «paid» appears (FR-PAYG-8).

### D8 — The rate's source

Frankfurter (`api.frankfurter.dev/v2/rates?base=usd`), behind a port with a stand-in. It lists all the currencies
above, the Iranian rial included, asks for no key, allows commercial use and storing, and asks for no attribution.
Its rates are daily reference rates blended from central banks, with no service guarantee. open.er-api.com was
rejected: no rial, attribution required on each page, no redistribution. The request names currencies only: no user, no
count, no platform name.

A daily job stores one row per currency. Its guards:
- a failure keeps the last rate; past `exchange_rate_stale_hours` the administrator is alerted;
- a rate that moved more than `exchange_rate_jump_percent` from the last is stored, not applied, and waits for the
  administrator to accept it;
- the administrator may set a rate by hand with a reason; it stands until he returns the currency to the source. This
  is the answer where a reference rate is far from the market's (LBP, SYP, YER);
- a currency with no rate yet cannot be paid in.

### D9 — One integration per currency

`PAYMENT_GATEWAY_INTEGRATION_ID` and its three companions stay the pound's. `PAYMENT_GATEWAY_CURRENCY_INTEGRATIONS`
lists the others, currency by currency. The port answers whether it can charge a currency; a country whose currency it
cannot is treated as off, and the panel says why. So all countries may start on, and only those the gateway really
serves are payable.

## The seven open points, closed

The owner's answer of 2026-12-15 (night), typed in the country batch's review session: «موافق زيك بس الاولى يدفع بالشيكل ولو من الاردن بالدينار الاردني», on the review
session's recommendation of each (`ejazah-tools\country-batch\owner-answers.md`).

| # | Question | Decided |
|---|---|---|
| OPEN-A | Palestine has no currency of its own: JOD or ILS | ILS; Jordan JOD |
| OPEN-B | The Play Billing library (`com.android.billingclient:billing`), its billing permission, and Google's note | Used, for the country only; the note's risk accepted. The download is asked for apart |
| OPEN-C | Nothing stops a forged country in this release | Accepted, visible to the administrator |
| OPEN-D | The most the platform adds for one subscription, without which no true maximum can be shown | Required; a renewal counts as a subscription |
| OPEN-E | The currency shown where payment is not available | USD, without a discount |
| OPEN-F | The constitution's R-MONEY-1 and R-MONEY-2 name piasters only | Amended as D1 says |
| OPEN-G | What the teacher reads as their share while typing a price, when a country's discount lowers it | Two amounts: at $5, about 87.50 EGP from a student in Egypt and about 175 from any other |

## Consequences

- A thirteenth module, `pricing`, owns countries, rates, discounts and quotes. Booking, catalog and payments ask it.
- Published contract fields ending `_piasters` stay, filled with the amount in pounds; new fields carry the student's
  `Money`. No published field is removed (R-API-9).
- Screens that mix a refund in riyals with a share in pounds show each with its currency.
- The platform's exposure on a platform-borne discount is real money outside the gateway, bounded by D7's two limits.

## Rejected

- **Converting to the student's currency at display and charging pounds.** The owner wants the student to pay in his
  own currency, the same amount each month.
- **One general money column replacing `_piasters`.** It would rewrite every release and payout for no gain.
- **Storing the Play country on the user.** Google's note, above.
- **Raising the split to cover the discount.** The gateway cannot split more than it took.
