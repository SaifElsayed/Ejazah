// 006:T051 (Batch R4; SRS DEC-145; FR-713 as amended): the automatic renewal's consent, two separate
// ticks, both required before the card is saved: the charge every 4 weeks with the amount this payment
// charges, and the Terms with the privacy policy. Drawn where a card may be saved, the first month of a
// monthly plan and «تغيير البطاقة». Its place knows one question through `useAutoRenewConsent`: what
// to send (`consents`), and whether one tick stands alone (`incomplete`), which pays nothing.
//
// The Terms' version is the one `/terms` serves now (002:T205): the account's `termsToAccept`
// while it has one, else the configuration's. While it or the amount is unknown no tick is drawn:
// nobody agrees to what he cannot read. A changed amount or version unticks both.
import {
  AUTO_RENEW_CONSENT_VERSION,
  type MeOutput,
  type ProgrammeConsents,
} from '@ijazah/contracts';
import { type Piasters, toPlainNumber } from '@ijazah/money';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import { CheckRow, Text, TextLink } from '../../../../design/primitives';
import { isolate, useLocale, useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { formatPoundAmount } from '../../../../lib/formatters';
import { usePublicConfig } from '../../checkout/outcome-api';

/** What the two ticks agree to. */
interface Asked {
  readonly amount_piasters: Piasters;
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

/** The two ticks of a payment of `amount_piasters`, unticked at first and whenever what they say changes. */
export function useAutoRenewConsent(amount_piasters: Piasters | null): AutoRenewConsentState {
  const termsVersion = useTermsVersion(useMe().data);
  const [ticked, setTicked] = useState<{ readonly of: string; readonly ticks: Ticks }>({
    of: '',
    ticks: NO_TICKS,
  });
  const asked =
    amount_piasters === null || termsVersion === undefined
      ? null
      : { amount_piasters, termsVersion };
  const of = JSON.stringify(asked);
  const ticks = ticked.of === of ? ticked.ticks : NO_TICKS;
  return {
    asked,
    ticks,
    setTicks: (next) => setTicked({ of, ticks: next }),
    consents:
      asked !== null && ticks.autoRenew && ticks.terms
        ? {
            autoRenew: {
              textVersion: AUTO_RENEW_CONSENT_VERSION,
              amount_piasters: toPlainNumber(asked.amount_piasters),
            },
            terms: { termsVersion: asked.termsVersion },
          }
        : null,
    incomplete: ticks.autoRenew !== ticks.terms,
  };
}

const TERMS_LINK = '\u0000';
const PRIVACY_LINK = '\u0001';
/** The marks as `translate` puts them in the sentence: each value between isolates (T109). */
const LINK_MARKS = new RegExp(`(${isolate(TERMS_LINK)}|${isolate(PRIVACY_LINK)})`);

export function AutoRenewConsent({ consent }: { readonly consent: AutoRenewConsentState }) {
  const t = useT();
  const locale = useLocale();
  const { asked, ticks, setTicks } = consent;
  if (asked === null) return null;
  const sentence = t('programme.student.termsConsent', {
    terms: TERMS_LINK,
    privacy: PRIVACY_LINK,
  }).split(LINK_MARKS);
  return (
    <View>
      <CheckRow
        label={t('programme.student.autoRenewConsent', {
          amount: formatPoundAmount(asked.amount_piasters, locale),
        })}
        checked={ticks.autoRenew}
        onChange={(autoRenew) => setTicks({ ...ticks, autoRenew })}
        top
      />
      <CheckRow
        label={
          // One template, each link where its placeholder is (R-MOBILE-8), as the sign-up's (T064).
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' }}>
            {sentence.map((piece, at) =>
              piece === isolate(TERMS_LINK) ? (
                <TextLink
                  key={at}
                  label={t('onboarding.profile.termsLink')}
                  variant="strong"
                  onPress={() => router.push('/terms')}
                />
              ) : piece === isolate(PRIVACY_LINK) ? (
                <TextLink
                  key={at}
                  label={t('onboarding.profile.privacyLink')}
                  variant="strong"
                  onPress={() => router.push('/privacy')}
                />
              ) : piece === '' ? null : (
                <Text key={at}>{piece}</Text>
              ),
            )}
          </View>
        }
        checked={ticks.terms}
        onChange={(terms) => setTicks({ ...ticks, terms })}
        top
      />
    </View>
  );
}
