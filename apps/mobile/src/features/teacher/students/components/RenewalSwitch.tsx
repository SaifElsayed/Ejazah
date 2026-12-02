// 006:T030 of specs/006-programme (B-FA; SRS DEC-116's note, FR-754's note of 2026-12-01; the owner's «لا
// انا عايز زر التجديد يكون لكل اشتراك», «يبقى شغال ديفولت», «يبقى باهت وهو مفتوح لو ممنوع يتقفل والعكس صحيح»,
// «المفروض … مش احترافية انه يضغط وبعدين يظهرله»): the renewal switch of one recitation enrollment, on
// the teacher's screen of that student's enrollment, from `programme.get` (absent on an ijazah
// programme, so nothing is drawn). On: the student is offered the renewal at the package's end, the
// weekly time held `renewalPayDays` (the public configuration's; the phone reads no setting). Off: none
// is. While the renewal is open (`renewalLockedUntil`) the switch stays on, faded and disabled, with
// the caption naming the student and the date. Ended with the switch off, the late open's state is
// drawn before any press (`renewalLateOpen`): `can_open` with the end and the last day, the switch
// enabled; `late_open_passed`, `time_taken` and (PR #165 r1, the owner's «موافق ب»: «يبان مقفول من
// الأول، مش يضغط ويترفض») `package_inactive`, `payee_unverified` and `renewal_unavailable` with their
// lines, the switch faded and disabled. A
// press sends `programme.setRenewal`, keyed per wanted state (the same key after a failure); the
// enrollment's screens are read again after any answer of the server. A refusal in a race is said in
// its words (`renewal_lock` with its date, `late_open_passed`, `time_taken`, Follow-up 1's three,
// the switch left off), any other the generic
// failure. Dates in the teacher's zone. React Native's own `Switch`, in the design's tokens.
import type { ProgrammeGetOutput, TeacherStudentsGetOutput } from '@ijazah/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import * as Crypto from 'expo-crypto';
import { useRef, useState } from 'react';
import { Switch, View } from 'react-native';

import { Banner, Text } from '../../../../design/primitives';
import { useTheme } from '../../../../design/theme';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { useApi } from '../../../../lib/api';
import { errorCodeOf, errorDetailsOf } from '../../../../lib/client';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { useFormatters } from '../../../../lib/formatters';
import { keyHoldsAny } from '../../../../lib/live-channel';
import { usePartyName } from '../../../../lib/party';
import { useTeacherProgramme } from '../../programme';

/** `renewalPayDays`, the days the weekly time stays held for a renewal; undefined until read. */
function useRenewalPayDays(): number | undefined {
  const { client } = useApi();
  return useQuery({
    queryKey: ['platform', 'publicConfig'],
    queryFn: () => client.publicConfig(),
    select: (config) => config.renewalPayDays,
  }).data;
}

/** The switch sent keyed: one key per enrollment and wanted state, the same after a failure. */
function useSetRenewal(enrollmentId: string) {
  const { client } = useApi();
  const queries = useQueryClient();
  const keyed = useRef<{ readonly on: boolean; readonly key: string } | null>(null);
  return async (on: boolean): Promise<void> => {
    if (keyed.current?.on !== on) keyed.current = { on, key: Crypto.randomUUID() };
    try {
      await client.api.programme.setRenewal.mutate({
        enrollmentId,
        on,
        idempotencyKey: keyed.current.key,
      });
      keyed.current = null;
    } catch (caught: unknown) {
      if (errorCodeOf(caught) !== undefined) keyed.current = null;
      throw caught;
    } finally {
      await queries.invalidateQueries({
        predicate: (query) => keyHoldsAny(query.queryKey, [enrollmentId]),
      });
    }
  };
}

type Words = { readonly key: MessageKey; readonly values?: Record<string, string | number> };

/**
 * PR #165 r1, the owner's «موافق ب» (2026-12-02): Follow-up 1's three, each with the owner's line, the
 * same before a press and after a refused one. `renewal_unavailable` (a suspended party, never named
 * on the wire: the review session, 2026-12-02) has a line that names no party.
 */
const FOLLOW_UP_LINES = {
  package_inactive: 'teacher.programme.renewal.packageInactive',
  payee_unverified: 'teacher.programme.renewal.payeeUnverified',
  renewal_unavailable: 'teacher.programme.renewal.unavailable',
} as const satisfies Record<string, MessageKey>;

const isFollowUpCause = (cause: string | undefined): cause is keyof typeof FOLLOW_UP_LINES =>
  cause !== undefined && Object.hasOwn(FOLLOW_UP_LINES, cause);

/** A refusal in a race, in the words the screen draws before any press; else the generic failure. */
function renewalRefusalOf(
  caught: unknown,
  dateOf: (instant: string) => string,
  name: string,
): ErrorMessage {
  const details = errorDetailsOf(caught);
  const cause = details.find(({ path }) => path === 'cause')?.code;
  const until = details.find(({ path }) => path === 'until')?.code;
  if (errorCodeOf(caught) === 'CONFLICT') {
    if (cause === 'renewal_lock' && until !== undefined) {
      return { key: 'teacher.programme.renewalLocked', values: { date: dateOf(until), name } };
    }
    if (cause === 'late_open_passed' && until !== undefined) {
      return { key: 'teacher.programme.renewal.latePassed', values: { until: dateOf(until) } };
    }
    if (cause === 'time_taken') return { key: 'teacher.programme.renewal.timeTaken' };
    if (isFollowUpCause(cause)) return { key: FOLLOW_UP_LINES[cause] };
  }
  return genericErrorKey(caught, 'common.state.actionError');
}

/** What the switch shows before any press: its position, whether it may be pressed, its line. */
function stateOf(
  programme: ProgrammeGetOutput,
  enabled: boolean,
  dateOf: (instant: string) => string,
  name: string,
  days: number | undefined,
): { readonly pressable: boolean; readonly line: Words | undefined; readonly caption?: Words } {
  if (enabled) {
    const line =
      days === undefined
        ? undefined
        : { key: 'teacher.programme.renewal.onLine' as const, values: { name, days } };
    const lockedUntil = programme.renewalLockedUntil;
    return lockedUntil === undefined
      ? { pressable: true, line }
      : {
          pressable: false,
          line,
          caption: {
            key: 'teacher.programme.renewalLocked',
            values: { date: dateOf(lockedUntil), name },
          },
        };
  }
  const late = programme.renewalLateOpen;
  if (late === undefined) {
    return {
      pressable: true,
      line: { key: 'teacher.programme.renewal.offLine', values: { name } },
    };
  }
  switch (late.state) {
    case 'can_open':
      return {
        pressable: true,
        line: {
          key: 'teacher.programme.renewal.canOpen',
          values: { date: dateOf(late.endedAt), until: dateOf(late.until) },
        },
      };
    case 'late_open_passed':
      return {
        pressable: false,
        line: {
          key: 'teacher.programme.renewal.latePassed',
          values: { until: dateOf(late.until) },
        },
      };
    case 'time_taken':
      return { pressable: false, line: { key: 'teacher.programme.renewal.timeTaken' } };
    case 'package_inactive':
    case 'payee_unverified':
    case 'renewal_unavailable':
      return { pressable: false, line: { key: FOLLOW_UP_LINES[late.state] } };
  }
}

export function RenewalSwitch({ enrollment }: { readonly enrollment: TeacherStudentsGetOutput }) {
  const recitationProgramme =
    enrollment.programme !== undefined && enrollment.summary.track === 'recitation';
  const read = useTeacherProgramme(enrollment.enrollmentId, recitationProgramme);
  const enabled = read.data?.renewalEnabled;
  if (!recitationProgramme || read.data === undefined || enabled === undefined) return null;
  return <RenewalRow enrollment={enrollment} programme={read.data} enabled={enabled} />;
}

function RenewalRow({
  enrollment,
  programme,
  enabled,
}: {
  readonly enrollment: TeacherStudentsGetOutput;
  readonly programme: ProgrammeGetOutput;
  readonly enabled: boolean;
}) {
  const t = useT();
  const { color } = useTheme();
  const format = useFormatters();
  const zone = useMe().data?.timezone ?? 'UTC';
  const name = usePartyName()(enrollment.student, 'student');
  const days = useRenewalPayDays();
  const send = useSetRenewal(enrollment.enrollmentId);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const dateOf = (instant: string) => format.date(instant, zone);
  const shown = stateOf(programme, enabled, dateOf, name, days);
  const disabled = busy || !shown.pressable;

  async function toggle(on: boolean): Promise<void> {
    setBusy(true);
    setFailure(null);
    try {
      await send(on);
    } catch (caught: unknown) {
      setFailure(renewalRefusalOf(caught, dateOf, name));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={{ gap: tokens.space['2'] }}>
      <View
        style={{
          flexDirection: 'row',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: tokens.space['3'],
        }}
      >
        <Text variant="headline">{t('teacher.programme.renewal.title')}</Text>
        <View style={shown.pressable ? null : { opacity: tokens.opacity.disabled }}>
          <Switch
            accessibilityLabel={t('teacher.programme.renewal.title')}
            value={enabled}
            disabled={disabled}
            onValueChange={(on) => void toggle(on)}
            trackColor={{ false: color['border-strong'], true: color.primary }}
            thumbColor={color['surface-raised']}
          />
        </View>
      </View>
      {shown.line === undefined ? null : (
        <Text tone="muted">{t(shown.line.key, shown.line.values)}</Text>
      )}
      {shown.caption === undefined ? null : (
        <Text variant="caption" tone="muted">
          {t(shown.caption.key, shown.caption.values)}
        </Text>
      )}
      {failure === null ? null : (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      )}
    </View>
  );
}
