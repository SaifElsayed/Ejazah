// 002:T238 (diff B #43; D #41; frames st76, te44): «طلب نقل حلقة واحدة» as a sheet over the details,
// opened from «تغيير الموعد → حلقة واحدة فقط» (`cancel`, app.js:352). Step 1 picks which of the coming
// sessions moves (each by its day and time in the viewer's zone); the student's step 2 picks its new
// time from the teacher's free make-up times (`sessions.cancellation.moveOptions`), then the old ← new
// strip; the teacher names none, the student picking it on agreeing. The note and the notice and weekly
// count the server answers. One key per session and per pick (004:T090's rule). Sent through 004:T090's
// `sessions.cancellation.request`; the server decides, a refusal is said in its words.
import type { ListedSession, MakeupOption } from '@ijazah/contracts';
import * as Crypto from 'expo-crypto';
import { useState } from 'react';
import { View } from 'react-native';

import { Button, Choice, Field, Sheet, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import type { ErrorMessage } from '../../../../lib/error-message';
import { useFormatters } from '../../../../lib/formatters';
import { UPCOMING_SHOWN, upcomingOf } from '../../enrollment-details';
import {
  cancellationRefusal,
  MakeupOptionPicker,
  makeupOptionId,
  moveTimeTaken,
  useMoveOptions,
  useRequestCancellation,
} from '../../sessions';
import { TimeSwap } from './TimeSwap';

/** The coming sessions a move may be asked for: scheduled, none already asked, the nearest first. */
export function movableOf(
  sessions: readonly ListedSession[],
  next: ListedSession | undefined,
): ListedSession[] {
  return upcomingOf(sessions, next)
    .filter((session) => !session.pendingCancellation)
    .slice(0, UPCOMING_SHOWN);
}

/** One choice of the sheet: the session, the time picked (the student's), and its send key. */
interface Choosing {
  readonly session: ListedSession;
  readonly picked?: MakeupOption;
  readonly key: string;
}

export function MoveOneSheet({
  enrollmentId,
  sessions,
  next,
  viewer,
  zone,
  onClose,
}: {
  readonly enrollmentId: string;
  readonly sessions: readonly ListedSession[];
  readonly next: ListedSession | undefined;
  readonly viewer: 'student' | 'teacher';
  /** The viewer's zone. */
  readonly zone: string;
  readonly onClose: () => void;
}) {
  const t = useT();
  const format = useFormatters();
  const gender = useMe().data?.gender ?? 'male';
  const [choosing, setChoosing] = useState<Choosing | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | undefined>(undefined);
  const chosen = choosing?.session;
  const options = useMoveOptions(chosen?.sessionId ?? '', chosen !== undefined);
  const requests = useRequestCancellation({ sessionId: chosen?.sessionId ?? '', enrollmentId });
  const picks = viewer === 'student';
  const listed = options.data?.options;
  const unavailable = options.data?.available === false;
  const when = (instant: string, inZone = zone) =>
    t('common.format.dateTime', {
      date: format.weekdayDate(instant, inZone),
      time: format.time(instant, inZone),
    });
  const ready = choosing !== null && (!picks || choosing.picked !== undefined) && !unavailable;

  function choose(session: ListedSession): void {
    if (chosen?.sessionId === session.sessionId) return;
    setFailure(undefined);
    setChoosing({ session, key: Crypto.randomUUID() });
  }
  function pick(option: MakeupOption): void {
    if (choosing === null) return;
    const current = choosing.picked;
    if (current !== undefined && makeupOptionId(current) === makeupOptionId(option)) return;
    setFailure(undefined);
    setChoosing({ session: choosing.session, picked: option, key: Crypto.randomUUID() });
  }
  async function send(): Promise<void> {
    if (!ready || choosing === null) return;
    setBusy(true);
    setFailure(undefined);
    try {
      await requests.request(picks ? choosing.picked : undefined, choosing.key);
      onClose();
    } catch (caught: unknown) {
      setFailure(cancellationRefusal(caught));
      if (moveTimeTaken(caught)) setChoosing({ session: choosing.session, key: choosing.key });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Sheet open onClose={onClose} title={t('session.cancellation.request')}>
      <View style={{ gap: tokens.space['4'] }}>
        <Field
          label={t('session.cancellation.sheet.chooseSession', { numbered: picks ? 'yes' : 'no' })}
        >
          <View style={{ gap: tokens.space['2'] }}>
            {movableOf(sessions, next).map((session) => (
              <Choice
                key={session.sessionId}
                label={when(session.startsAt)}
                selected={chosen?.sessionId === session.sessionId}
                onPress={() => choose(session)}
              />
            ))}
          </View>
        </Field>
        {picks && chosen !== undefined ? (
          <Field
            label={t('session.cancellation.sheet.chooseTime')}
            hint={t('session.cancellation.sheet.fromMakeup', { gender })}
          >
            {listed === undefined ? null : listed.length === 0 || unavailable ? (
              <Text tone="muted">{t('session.cancellation.unavailable')}</Text>
            ) : (
              <MakeupOptionPicker options={listed} picked={choosing?.picked} onPick={pick} />
            )}
          </Field>
        ) : null}
        {!picks && unavailable ? (
          <Text tone="muted">{t('session.cancellation.unavailable')}</Text>
        ) : null}
        {chosen !== undefined && choosing?.picked !== undefined ? (
          <TimeSwap
            old={when(chosen.startsAt)}
            next={when(choosing.picked.startsAt, choosing.picked.timezone)}
          />
        ) : null}
        <View style={{ gap: tokens.space['1'] }}>
          {picks ? null : (
            <Text variant="caption" tone="muted">
              {t('session.cancellation.sheet.studentPicks', { gender })}
            </Text>
          )}
          <Text variant="caption" tone="muted">
            {t(
              picks
                ? 'session.cancellation.sheet.ifTeacherAgrees'
                : 'session.cancellation.sheet.ifStudentAgrees',
              { gender },
            )}
          </Text>
          {options.data === undefined ? null : (
            <Text variant="caption" tone="muted">
              {t('session.cancellation.sheet.rules', {
                hours: options.data.noticeHours,
                perWeek: options.data.perWeek,
              })}
            </Text>
          )}
        </View>
        {failure === undefined ? null : <Text tone="danger">{t(failure.key, failure.values)}</Text>}
        <Button
          label={t('session.cancellation.form.send')}
          layout="block"
          loading={busy}
          disabled={!ready}
          onPress={() => void send()}
        />
      </View>
    </Sheet>
  );
}
