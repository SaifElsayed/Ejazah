// 003:T133 of specs/003-booking (SRS DEC-111, FR-MAKEUP-3 as amended; B-MK's conflict check §2.5 and
// §2.6, the owner's Q-6 (a) of 2026-11-29): the occurrences of the teacher's make-up times on the
// student's remedy panel, as `sessions.remedy.makeupOptions` answers them and in its order, nearest
// first; the phone hides none itself (the server leaves out those inside the lead and a postponement's
// week). Each row is `Picker`'s option, its time in the time's own zone: a free one pressable, a faded
// one disabled with its hint (`makeupOptionHint`). A tap opens the confirm sheet under a key minted
// for that opening (FR-106's rule, as the counter sheet keys a counter-proposal); a refusal that the
// time is no longer free closes it and says so over the options, which are read again.
import type { MakeupOption, SessionsGetOutput } from '@ijazah/contracts';
import { cityOf } from '@ijazah/time/cities';
import * as Crypto from 'expo-crypto';
import { useState } from 'react';
import { View } from 'react-native';

import { Picker, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useLocale, useT } from '../../../../i18n';
import type { ErrorMessage } from '../../../../lib/error-message';
import { useFormatters } from '../../../../lib/formatters';
import { NotLoaded } from '../../../shared/states';
import { useMakeupOptions } from '../api';
import { isPickable, makeupOptionHint } from '../remedy';
import { Failure } from './Failure';
import { MakeupConfirmSheet } from './MakeupConfirmSheet';

interface Chosen {
  readonly option: MakeupOption;
  readonly key: string;
}

const NO_LONGER_FREE_WORDS: ErrorMessage = { key: 'student.makeupTimes.refused.taken' };

const optionId = (option: MakeupOption) => `${option.makeupTimeId}:${option.localDate}`;

export function MakeupTimes({
  session,
  viewerZone,
}: {
  readonly session: SessionsGetOutput;
  readonly viewerZone: string;
}) {
  const t = useT();
  const locale = useLocale();
  const format = useFormatters();
  const options = useMakeupOptions(session.sessionId);
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [notice, setNotice] = useState<ErrorMessage | null>(null);
  const listed = options.data?.options;

  function choose(value: string): void {
    const option = listed?.find((one) => optionId(one) === value);
    if (option === undefined || !isPickable(option)) return;
    setNotice(null);
    setChosen({ option, key: Crypto.randomUUID() });
  }

  const labelOf = (option: MakeupOption) =>
    t('session.pre.timeIn', {
      date: format.weekdayDate(option.startsAt, option.timezone),
      time: format.time(option.startsAt, option.timezone),
      city: cityOf(option.timezone, locale) ?? option.timezone,
    });

  return (
    <View style={{ gap: tokens.space['2'] }}>
      <Text variant="headline">{t('student.makeupTimes.title')}</Text>
      <Failure failure={notice} />
      {listed === undefined ? (
        <NotLoaded
          failed={options.isError}
          error={options.error}
          onRetry={() => void options.refetch()}
        />
      ) : listed.length === 0 ? (
        <Text tone="muted">{t('student.makeupTimes.empty')}</Text>
      ) : (
        <Picker
          options={listed.map((option) => {
            const hint = makeupOptionHint(option);
            return {
              value: optionId(option),
              label: labelOf(option),
              ...(hint === undefined ? {} : { hint: t(hint) }),
              ...(isPickable(option) ? {} : { disabled: true }),
            };
          })}
          onChange={choose}
        />
      )}
      {chosen === null ? null : (
        <MakeupConfirmSheet
          session={session}
          option={chosen.option}
          idempotencyKey={chosen.key}
          viewerZone={viewerZone}
          onNoLongerFree={() => setNotice(NO_LONGER_FREE_WORDS)}
          onClose={() => setChosen(null)}
        />
      )}
    </View>
  );
}
