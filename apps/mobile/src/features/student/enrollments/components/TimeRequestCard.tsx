// 006:T043 (B-MW lane f; SRS DEC-123, DEC-125; FR-774, FR-782 to FR-784, FR-790; owner-decisions §C3,
// §E 32): the enrollment's open time request as the student sees it (`programme.timeRequests.get`).
// What it asks: «تبديل [القديم] بـ [الجديد]», or the next month's swap or add. His own request: waiting
// until when (in his zone; a request with no window, the next month's, just waiting), within the grace
// minutes edit and withdraw uncounted, then withdraw. The teacher's: accept and refuse. A proposed time
// no longer active: «الموعد لم يعد متاحًا». Each refusal in its words, the rate limit's line
// «حاولت عدة مرات، حاول بعد قليل» among them. Nothing while no request is open or the read fails.
// §H 67 (R3): a return reads «الرجوع إلى [القديم] بدل [الجديد] في الشهر القادم», with no edit.
import type { TimeRequestView } from '@ijazah/contracts';
import { secondsUntil } from '@ijazah/time/calendar';
import { useState } from 'react';
import { View } from 'react-native';

import { Banner, Button, Card, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import type { ErrorMessage } from '../../../../lib/error-message';
import { useFormatters } from '../../../../lib/formatters';
import {
  type OptionsOf,
  requestRefusalOf,
  useTimeOptions,
  useTimeRequest,
  useTimeRequestActions,
} from '../time-requests';
import { TimeOptions, useTimeLabel } from './TimeOptions';

const SECONDS_PER_MINUTE = 60;

/** The options an edit of `request` reads: its own kind, the same replaced time. */
function editOptionsOf(request: TimeRequestView): OptionsOf | null {
  if (request.kind === 'next_add') return { kind: 'next_add' };
  // §H 67: a return proposes only the swap's old time; there is nothing to edit it to.
  if (request.kind === 'next_return' || request.replaced === null) return null;
  return { kind: request.kind, replacedSlotId: request.replaced.slotId };
}

export function TimeRequestCard({
  enrollmentId,
  zone,
}: {
  readonly enrollmentId: string;
  /** The student's zone, for the window's end. */
  readonly zone: string;
}) {
  const open = useTimeRequest(enrollmentId, true).data?.open ?? null;
  if (open === null) return null;
  return <OpenRequest key={open.id} request={open} zone={zone} />;
}

function OpenRequest({ request, zone }: { readonly request: TimeRequestView; readonly zone: string }) {
  const t = useT();
  const format = useFormatters();
  const label = useTimeLabel();
  const actions = useTimeRequestActions(request.enrollmentId);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const options = useTimeOptions(request.enrollmentId, editing ? editOptionsOf(request) : null);
  const when = (instant: string) =>
    t('common.format.dateTime', { date: format.date(instant, zone), time: format.time(instant, zone) });
  const mine = request.sentBy === 'student';
  const graceLeft = Math.ceil(secondsUntil(request.graceEndsAt, new Date()) / SECONDS_PER_MINUTE);
  const proposed = label(request.proposed);
  const freed = request.freed ?? null;
  const asked =
    request.kind === 'next_return' && freed !== null
      ? t('weeklyTimes.nextMonth.returnLine', { old: proposed, new: label(freed) })
      : request.kind === 'next_add' || request.replaced === null
      ? t('weeklyTimes.request.nextAdd', { new: proposed })
      : t(request.kind === 'swap' ? 'weeklyTimes.request.swap' : 'weeklyTimes.request.nextSwap', {
          old: label(request.replaced),
          new: proposed,
        });

  async function act(send: () => Promise<unknown>): Promise<void> {
    setBusy(true);
    setFailure(null);
    try {
      await send();
      setEditing(false);
    } catch (caught: unknown) {
      setFailure(requestRefusalOf(caught, (instant) => format.date(instant, zone)));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card variant="surface">
      <Text variant="headline">{t('weeklyTimes.request.title')}</Text>
      <Text variant="callout">{asked}</Text>
      {request.proposedActive ? null : (
        <Text variant="callout" tone="warning">
          {t('weeklyTimes.request.unavailable')}
        </Text>
      )}
      {mine ? (
        <Text variant="callout" tone="muted">
          {request.answerDueAt === null
            ? t('weeklyTimes.request.waiting')
            : t('weeklyTimes.request.waitingUntil', { when: when(request.answerDueAt) })}
        </Text>
      ) : null}
      {mine && graceLeft > 0 ? (
        <Text variant="caption" tone="muted">
          {t('weeklyTimes.request.grace', { count: graceLeft })}
        </Text>
      ) : null}
      {failure === null ? null : (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      )}
      {editing && options.data !== undefined ? (
        <TimeOptions
          times={options.data.times}
          onChoose={(slotId) => void act(() => actions.edit(request.id, slotId))}
        />
      ) : null}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space['2'] }}>
        {mine ? (
          <>
            {graceLeft > 0 && editOptionsOf(request) !== null ? (
              <Button
                label={t('weeklyTimes.request.edit')}
                variant="secondary"
                layout="grow"
                disabled={busy}
                onPress={() => setEditing(!editing)}
              />
            ) : null}
            <Button
              label={t('weeklyTimes.request.withdraw')}
              variant="danger"
              layout="grow"
              loading={busy}
              onPress={() => void act(() => actions.withdraw(request.id))}
            />
          </>
        ) : (
          <>
            <Button
              label={t('weeklyTimes.request.accept')}
              layout="grow"
              loading={busy}
              disabled={!request.proposedActive}
              onPress={() => void act(() => actions.accept(request.id))}
            />
            <Button
              label={t('weeklyTimes.request.refuse')}
              variant="secondary"
              layout="grow"
              disabled={busy}
              onPress={() => void act(() => actions.refuse(request.id))}
            />
          </>
        )}
      </View>
    </Card>
  );
}
