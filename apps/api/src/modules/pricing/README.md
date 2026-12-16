# pricing

## Owns

`pricing_countries, pricing_country_overrides, exchange_rates, country_discounts, discount_uses, price_quotes`

Listed in `packages/config/module-tables.json`. Reaching a table outside this list fails the build citing R-API-6. `pricing_countries` holds 20 rows inserted by migration `20261216100000_country_pricing`, with Egypt's discount; no country is added at run time.

## Never

Store a user's Google Play country on the user: it is a claim of one request, kept only on a hold and a frozen quote (ADR 0031 D3). Change a rate after it is written: only its decision moves, and the database refuses the rest. Rewrite a frozen quote, but a renewal's that nobody paid (ADR 0031 D4). Compute an amount outside `packages/money` (R-MONEY-5). Delete a row.

## Shape

The countries, the rates, the discounts and the quotes each keep their own service and repository, named after them. `index.ts` is the only import path.

- `countries.header.ts` reads a request's `x-pricing-country`; `countries.service.ts` answers the country a user pays from (an administrator's for them, else the claim; a `test` claim is none in `live` payment mode) and whether it can be paid in, with the first cause that it cannot.
- `rates.service.ts` fetches, decides and answers the rates; the `fetch-exchange-rates` job runs the fetch.
- `discounts.service.ts` answers a country's discount in force, takes a use of a limited one and gives it back; `discounts-admin.service.ts` is the administrators' discounts with their worst case.
- `price-terms.ts` is the one computation of what a student pays now; `quotes.service.ts` decides when it is frozen and what a renewal is priced at; `quotes.rules.ts` reads a quote: the rest, a month's charge, the platform's addition, the teacher's expected share.
- The administrator surface's `exchangeRates`, `pricingCountries` and `discounts` are `*-admin.router.ts`, mounted by `admin.router.ts`. No pricing procedure is on the user surface.

Pricing imports identity alone. Catalog, booking and payments import it; `main.ts` and `worker.ts` bind its ports.

## Locks

The kernel's rows are in `specs/004-sessions/contracts/kernel.md` (006:T055, T056, T057, T060).

- A quote is written, or a renewal's rewritten, under its enrollment's lock, which the caller holds, or on the transaction that inserted the enrollment.
- A limited discount is the one row this module locks beside an enrollment: `country_discounts`, after the enrollment and its orders, and nothing after it. A discount with no limit, and a use given back, lock none.
- A rate is written under the rates' lock, the settings row `exchange_rate_jump_percent`, by the fetch and by each act.
- A user's country is set and lifted under the user's `users` row. A country's switch is one conditional update.

## Requirement ids

FR-PRICE-1 to FR-PRICE-12 (SRS §3.6.4); FR-804 to FR-817 (`specs/006-programme/spec.md`); ADR 0031.
