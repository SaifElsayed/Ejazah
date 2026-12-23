// 006:T043 (B-MW lane f; SRS DEC-123, DEC-125; FR-774, FR-782 to FR-784, FR-790; owner-decisions §C3,
// §E 32): the enrollment's open time request as the student sees it (`programme.timeRequests.get`).
// What it asks: «تبديل [القديم] بـ [الجديد]», or the next month's swap or add. His own request: waiting
// until when (in his zone; a request with no window, the next month's, just waiting), within the grace
// minutes edit and withdraw uncounted, then withdraw. The teacher's: accept and refuse. A proposed time
// no longer active: «الموعد لم يعد متاحًا». Each refusal in its words, the rate limit's line
// «حاولت عدة مرات، حاول بعد قليل» among them. Nothing while no request is open or the read fails.
// §H 67 (R3): a return reads «الرجوع إلى [القديم] بدل [الجديد] في الشهر القادم», with no edit.
// 002:T238 (diff B #48; frame st81): the teacher's request is a row that opens its answer sheet
// (`WeeklyAnswerSheet`), «قبول التغيير» / «رفض، يبقى الموعد كما هو» there.
// 002:T266 (PR #185 r1 M11): the teacher's city once, while the student's clock differs.
import type { TimeRequestView } from '@ijazah/contracts';
import { secondsUntil } from '@ijazah/time/calendar';
import { useState } from 'react';
import { View } from 'react-native';

import { Badge, Banner, Button, Card, ListRow, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import type { ErrorMessage } from '../../../../lib/error-message';
import { useFormatters } from '../../../../lib/formatters';
import { WeeklyAnswerSheet } from '../../../shared/postponement';
import { type TeacherClock, ZoneNote } from '../../../shared/room/components/ZoneLines';
import { NotLoaded } from '../../../shared/states';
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
  clock,
  name,
}: {
  readonly enrollmentId: string;
  /** The student's zone, for the window's end. */
  readonly zone: string;
  /** 002:T266: a session of the enrollment, which carries the teacher's zone the times are in. */
  readonly clock?: TeacherClock | undefined;
  /** The teacher's name, titled, for the answer sheet. */
  readonly name: string;
}) {
  const open = useTimeRequest(enrollmentId, true).data?.open ?? null;
  if (open === null) return null;
  return <OpenRequest key={open.id} request={open} zone={zone} clock={clock} name={name} />;
}

function OpenRequest({
  request,
  zone,
  clock,
  name,
}: {
  readonly request: TimeRequestView;
  readonly zone: string;
  readonly clock: TeacherClock | undefined;
  readonly name: string;
}) {
  const t = useT();
  const format = useFormatters();
  const label = useTimeLabel();
  const actions = useTimeRequestActions(request.enrollmentId);
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const [answering, setAnswering] = useState(false);
  const options = useTimeOptions(request.enrollmentId, editing ? editOptionsOf(request) : null);
  const when = (instant: string) =>
    t('common.format.dateTime', {
      date: format.date(instant, zone),
      time: format.time(instant, zone),
    });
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
      setAnswering(false);
    } catch (caught: unknown) {
      setFailure(requestRefusalOf(caught, (instant) => format.date(instant, zone)));
    } finally {
      setBusy(false);
    }
  }

  if (!mine) {
    return (
      <Card variant="surface">
        <ListRow
          label={
            <View style={{ gap: tokens.space['1'] }}>
              <Text variant="headline">{t('weeklyTimes.request.title')}</Text>
              <Text variant="callout">{asked}</Text>
              <ZoneNote clock={clock} viewerZone={zone} />
            </View>
          }
          trailing={<Badge label={t('weeklyTimes.request.awaitingYou')} tone="warning" />}
          onPress={() => {
            setFailure(null);
            setAnswering(true);
          }}
        />
        {answering ? (
          <WeeklyAnswerSheet
            request={request}
            asked={asked}
            name={name}
            zone={zone}
            clock={clock}
            busy={busy}
            failure={failure}
            onAnswer={(accept) =>
              void act(() => (accept ? actions.accept(request.id) : actions.refuse(request.id)))
            }
            onClose={() => setAnswering(false)}
          />
        ) : null}
      </Card>
    );
  }
  return (
    <Card variant="surface">
      <Text variant="headline">{t('weeklyTimes.request.title')}</Text>
      <Text variant="callout">{asked}</Text>
      <ZoneNote clock={clock} viewerZone={zone} />
      {request.proposedActive ? null : (
        <Text variant="callout" tone="warning">
          {t('weeklyTimes.request.unavailable')}
        </Text>
      )}
      <Text variant="callout" tone="muted">
        {request.answerDueAt === null
          ? t('weeklyTimes.request.waiting')
          : t('weeklyTimes.request.waitingUntil', { when: when(request.answerDueAt) })}
      </Text>
      {graceLeft > 0 ? (
        <Text variant="caption" tone="muted">
          {t('weeklyTimes.request.grace', { count: graceLeft })}
        </Text>
      ) : null}
      {failure === null ? null : (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      )}
      {!editing ? null : options.data === undefined ? (
        <NotLoaded
          failed={options.isError}
          error={options.error}
          onRetry={() => void options.refetch()}
        />
      ) : (
        <TimeOptions
          times={options.data.times}
          onChoose={(slotId) => void act(() => actions.edit(request.id, slotId))}
        />
      )}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space['2'] }}>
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
      </View>
    </Card>
  );
}
