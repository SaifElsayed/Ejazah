// 006:T051 (Batch R4; SRS DEC-145; FR-713 as amended): the automatic renewal's consent, two separate
// ticks, both required before the card is saved: the charge every 4 weeks with the amount this payment
// charges, and the Terms with the privacy policy. Drawn where a card may be saved, the first month of a
// monthly plan and «تغيير البطاقة». Its place knows one question through `useAutoRenewConsent`: what
// to send (`consents`), and whether one tick stands alone (`incomplete`), which pays nothing.
//
// The Terms' version is the one `/terms` serves now (002:T205): the account's `termsToAccept`
// while it has one, else the configuration's. While it or the amount is unknown no tick is drawn:
// nobody agrees to what he cannot read. A changed amount or version unticks both. 006:T061 (FR-811): the
// amount is the payment's own charge, in the student's currency, and is sent as it was read.
import {
  AUTO_RENEW_CONSENT_VERSION,
  type MeOutput,
  type MoneyAmount,
  type ProgrammeConsents,
} from '@ijazah/contracts';
import { useState } from 'react';
import { View } from 'react-native';

import { CheckRow, List } from '../../../../design/primitives';
import { useLocale, useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { formatMoney } from '../../../../lib/formatters';
import { TermsSentence } from '../../../shared/terms-notice/components/TermsSentence';
import { usePublicConfig } from '../../checkout/outcome-api';

/** What the two ticks agree to. */
interface Asked {
  readonly amount: MoneyAmount;
  readonly termsVersion: string;
}

interface Ticks {
  readonly autoRenew: boolean;
  readonly terms: boolean;
}
const NO_TICKS: Ticks = { autoRenew: false, terms: false };

export interface AutoRenewConsentState {
  /** Null while the amount or the Terms' version is unknown: no tick is drawn. */
  readonly asked: Asked | null;
  readonly ticks: Ticks;
  readonly setTicks: (ticks: Ticks) => void;
  /** Both ticks as they are sent, the texts' versions and the amount read; null without both. */
  readonly consents: ProgrammeConsents | null;
  /** One tick alone: the payment waits for the other, or for neither. */
  readonly incomplete: boolean;
}

/** The Terms' version served now; undefined while it is not read. */
function useTermsVersion(me: MeOutput | undefined): string | undefined {
  const config = usePublicConfig().data;
  return me?.pending?.termsToAccept?.version ?? config?.termsVersion;
}

/** The two ticks of a payment of `amount`, unticked at first and whenever what they say changes. */
export function useAutoRenewConsent(amount: MoneyAmount | null): AutoRenewConsentState {
  const termsVersion = useTermsVersion(useMe().data);
  const [ticked, setTicked] = useState<{ readonly of: string; readonly ticks: Ticks }>({
    of: '',
    ticks: NO_TICKS,
  });
  const asked = amount === null || termsVersion === undefined ? null : { amount, termsVersion };
  const of = JSON.stringify(asked);
  const ticks = ticked.of === of ? ticked.ticks : NO_TICKS;
  return {
    asked,
    ticks,
    setTicks: (next) => setTicked({ of, ticks: next }),
    consents:
      asked !== null && ticks.autoRenew && ticks.terms
        ? {
            autoRenew: { textVersion: AUTO_RENEW_CONSENT_VERSION, amount: asked.amount },
            terms: { termsVersion: asked.termsVersion },
          }
        : null,
    incomplete: ticks.autoRenew !== ticks.terms,
  };
}

export function AutoRenewConsent({ consent }: { readonly consent: AutoRenewConsentState }) {
  const t = useT();
  const locale = useLocale();
  const { asked, ticks, setTicks } = consent;
  if (asked === null) return null;
  return (
    <List>
      <CheckRow
        label={t('programme.student.autoRenewConsent', {
          amount: formatMoney(asked.amount, locale),
        })}
        checked={ticks.autoRenew}
        onChange={(autoRenew) => setTicks({ ...ticks, autoRenew })}
        top
      />
      <CheckRow
        label={<TermsSentence sentence="programme.student.termsConsent" />}
        checked={ticks.terms}
        onChange={(terms) => setTicks({ ...ticks, terms })}
        top
      />
    </List>
  );
}
