// 003:T133 of specs/003-booking (SRS DEC-111, FR-MAKEUP-3 as amended; B-MK's conflict check §2.5 and
// §2.6, the owner's Q-6 (a) of 2026-11-29): the occurrences of the teacher's make-up times on the
// student's remedy panel, as `sessions.remedy.makeupOptions` answers them and in its order, nearest
// first; the phone hides none itself (the server leaves out those inside the lead and a postponement's
// week). Each row has its time in the time's own zone: a free one pressable, a faded
// one disabled with its hint (`makeupOptionHint`). A tap opens the confirm sheet under a key minted
// for that opening (FR-106's rule, as the counter sheet keys a counter-proposal); a refusal that the
// time is no longer free closes it and says so over the options, which are read again.
//
// 002:T239 (st130): the student's own rows, «{date} · {time}» with the length, in the time's zone and named
// by its city only when the student's differs; a faded one is no button and says why under it.
import type { MakeupOption, SessionsGetOutput } from '@ijazah/contracts';
import { cityOf } from '@ijazah/time/cities';
import * as Crypto from 'expo-crypto';
import { useState } from 'react';
import { View } from 'react-native';

import { List, ListRow, Section, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useLocale, useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import type { ErrorMessage } from '../../../../lib/error-message';
import { useFormatters } from '../../../../lib/formatters';
import { zonesShown } from '../../../shared/room/components/ZoneLines';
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

export function MakeupTimes({
  session,
  viewerZone,
}: {
  readonly session: SessionsGetOutput;
  readonly viewerZone: string;
}) {
  const t = useT();
  const gender = useMe().data?.gender ?? 'male';
  const options = useMakeupOptions(session.sessionId);
  const [chosen, setChosen] = useState<Chosen | null>(null);
  const [notice, setNotice] = useState<ErrorMessage | null>(null);
  const listed = options.data?.options;

  function choose(option: MakeupOption): void {
    setNotice(null);
    setChosen({ option, key: Crypto.randomUUID() });
  }

  return (
    <Section title={t('student.makeupTimes.title', { gender })}>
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
        <List>
          {listed.map((option) => (
            <MakeupRow
              key={`${option.makeupTimeId}-${option.startsAt}`}
              option={option}
              viewerZone={viewerZone}
              onPick={choose}
            />
          ))}
        </List>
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
    </Section>
  );
}

function MakeupRow({
  option,
  viewerZone,
  onPick,
}: {
  readonly option: MakeupOption;
  readonly viewerZone: string;
  readonly onPick: (option: MakeupOption) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const format = useFormatters();
  const free = isPickable(option);
  const hint = makeupOptionHint(option);
  const at = {
    date: format.weekdayDate(option.startsAt, option.timezone),
    time: format.time(option.startsAt, option.timezone),
  };
  const differ = zonesShown(option.startsAt, option.timezone, viewerZone).length > 1;
  return (
    <ListRow
      label={
        <View style={{ gap: tokens.space['1'] }}>
          <Text tone={free ? 'default' : 'subtle'}>
            {differ
              ? t('session.pre.timeIn', {
                  ...at,
                  city: cityOf(option.timezone, locale) ?? option.timezone,
                })
              : t('common.format.dateTime', at)}
          </Text>
          <Text variant="caption" tone="muted">
            {t('common.format.duration', { minutes: option.durationMinutes })}
          </Text>
        </View>
      }
      {...(hint === undefined
        ? {}
        : {
            value: (
              <Text variant="callout" tone="subtle">
                {t(hint)}
              </Text>
            ),
          })}
      {...(free ? { onPress: () => onPick(option) } : {})}
    />
  );
}
