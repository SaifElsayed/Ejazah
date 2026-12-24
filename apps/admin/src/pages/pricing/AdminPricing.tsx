// 006:T065 (FR-805, FR-806, FR-809, FR-810, FR-817; SRS §3.6.4; ADR 0031 D1 to D4): `/pricing`, «الأسعار
// والدول», in three parts, the one in the address (`?part=`) drawn and read alone: the countries with
// their switches (the first), the exchange rates (`?part=rates`, where the home's card leads) and the
// countries' discounts (`?part=discounts`). Each part says what it is in its «i». 002:T286 (SRS DEC-200):
// an address that names no part opens on the rates while one waits for a decision, by the count the
// side list has already read. It is picked once, when the first count arrives, and kept: neither a
// decided rate nor a new waiting one moves the page away from what is being done on it.
import { useState } from 'react';
import { useSearchParams } from 'react-router';

import { CategoryTabs, Page } from '../../design/components';
import { useT } from '../../i18n';
import { useHomeSummary } from '../home/queries';
import { CountriesPart } from './CountriesPart';
import { DiscountsPart } from './DiscountsPart';
import type { PricingPart } from './PartSection';
import { RatesPart } from './RatesPart';

const PARTS: readonly PricingPart[] = ['countries', 'rates', 'discounts'];

export function AdminPricing() {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const summary = useHomeSummary().data;
  const [picked, setPicked] = useState<PricingPart>();
  const named = PARTS.find((each) => each === params.get('part'));
  if (named === undefined && picked === undefined && summary !== undefined) {
    setPicked((summary.exchangeRates?.waiting ?? 0) > 0 ? 'rates' : 'countries');
  }
  const part = named ?? picked ?? 'countries';
  return (
    <Page title={t('admin.pricing.title')} subtitle={t('admin.pricing.lede')}>
      <CategoryTabs
        accessibilityLabel={t('admin.pricing.partsA11y')}
        tabs={PARTS.map((each) => ({ value: each, label: t(`admin.pricing.parts.${each}`) }))}
        value={part}
        onChange={(next) => setParams({ part: next })}
      />
      {part === 'countries' ? <CountriesPart /> : null}
      {part === 'rates' ? <RatesPart /> : null}
      {part === 'discounts' ? <DiscountsPart /> : null}
    </Page>
  );
}
