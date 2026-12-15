# pricing

## Owns

`pricing_countries, pricing_country_overrides, exchange_rates, country_discounts, discount_uses, price_quotes`

Listed in `packages/config/module-tables.json`. Reaching a table outside this list fails the build citing R-API-6. `pricing_countries` holds 20 rows inserted by migration `20261216100000_country_pricing`, with Egypt's discount; no country is added at run time.

## Never

Store a user's Google Play country on the user: it is a claim of one request, kept only on a hold and a frozen quote (ADR 0031 D3). Change a rate after it is written: only its decision moves, and the database refuses the rest. Rewrite a frozen quote, but a renewal's that nobody paid (ADR 0031 D4). Compute an amount outside `packages/money` (R-MONEY-5). Delete a row.

## Shape

The countries, the rates, the discounts and the quotes each keep their own service and repository, named after them. `index.ts` is the only import path.

## Requirement ids

FR-PRICE-1 to FR-PRICE-12 (SRS §3.6.4); FR-804 to FR-817 (`specs/006-programme/spec.md`); ADR 0031.
