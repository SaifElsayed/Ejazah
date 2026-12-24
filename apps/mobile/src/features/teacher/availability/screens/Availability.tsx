// T022 (FR-313, FR-317, FR-318; screens.md §13 Availability): the teacher's weekly times, one row per
// day from Saturday, each slot in its state; any slot opens the editor, a booked one with its fields
// fixed (FR-318). With no slot at all, `AvailabilityEmpty`. While nothing is read, the shared states;
// over the cached week, the offline notice (the `MainOffline` pattern). While the teacher is not
// published (`published` false: the payout account not verified, or the account suspended), the
// packages tab's warning to the payout and «غير منشورة» on each day with an active slot (T069,
// FR-315); drafting goes on as before.
// 003:T132 (SRS DEC-111, FR-PROFILE-4 as amended; B-MK's conflict check §2.5, Q-7 (a)): the
// make-up times are read beside the slots; while fewer than the minimum are kept, the warning says
// how many are missing on both tabs (gone once it is met).
// 003:T156 (SRS DEC-195): the minimum kept, a quiet line says where an open weekly time has too few
// make-up times at least as long as itself; it stands as it is.
// 002:T245 (diff E G1, G2; frames te47, te48, te51): «أساسي» and «تعويض», two tabs with their counts;
// on «أساسي» how many are booked and free, the week, the days without a time on one line, and the
// times the teacher stopped under one row that opens; «موعد» floats over both and opens one sheet,
// its kind the tab's, which closes on the tab of what it added.
import type { MakeupTime, TeacherSlot } from '@ijazah/contracts';
import { useState } from 'react';
import { View } from 'react-native';

import {
  Banner,
  CategoryTabs,
  Fab,
  FoldRow,
  List,
  Note,
  Skeleton,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useFormatters, weekdayIn } from '../../../../lib/formatters';
import { TabScreen } from '../../../shared/screen';
import { NotLoaded, OfflineNotice } from '../../../shared/states';
import { UnpublishedBanner } from '../../packages';
import { useMakeupTimes, useSlots } from '../api';
import { AvailabilityHeader } from '../components/AvailabilityHeader';
import { DayBlock, SlotCounts } from '../components/DayBlock';
import { MakeupTimeDeleteSheet } from '../components/MakeupTimeDeleteSheet';
import { MakeupTimesList } from '../components/MakeupTimesList';
import { NewTimeSheet, TIME_KINDS, type TimeKind } from '../components/NewTimeSheet';
import { SlotEditor } from '../components/SlotEditor';
import { makeupTimesMissing, weeklyLengthShort } from '../makeup-times';
import { weekOf } from '../week';
import { AvailabilityEmpty } from './AvailabilityEmpty';

/** What is open over the screen: a new time, a slot's editor, or a make-up time's delete. */
type Open =
  | { readonly kind: 'add' }
  | { readonly kind: 'edit'; readonly slot: TeacherSlot }
  | { readonly kind: 'delete'; readonly time: MakeupTime }
  | null;

export function Availability() {
  const t = useT();
  const slots = useSlots();
  const makeupTimes = useMakeupTimes();
  const [tab, setTab] = useState<TimeKind>('weekly');
  const [open, setOpen] = useState<Open>(null);
  const answer = slots.data;
  const kept = makeupTimes.data;
  const close = () => setOpen(null);
  const retry = () => {
    void slots.refetch();
    void makeupTimes.refetch();
  };

  if (answer === undefined || kept === undefined) {
    return (
      <TabScreen pull header={<AvailabilityHeader read={false} />}>
        <NotLoaded
          failed={slots.isError || makeupTimes.isError}
          error={slots.error ?? makeupTimes.error}
          onRetry={retry}
          loading={<Skeleton shape="block" />}
        />
      </TabScreen>
    );
  }

  const missing = makeupTimesMissing(kept);
  const short = missing > 0 ? undefined : weeklyLengthShort(answer.slots, kept);
  const counts: Readonly<Record<TimeKind, number>> = {
    weekly: answer.slots.filter(({ isActive }) => isActive).length,
    makeup: kept.times.length,
  };
  const above = (
    <>
      <OfflineNotice onRetry={retry} />
      <CategoryTabs
        accessibilityLabel={t('teacher.availability.a11y.tabs')}
        tabs={TIME_KINDS.map((value) => ({
          value,
          label: t(`teacher.availability.tabs.${value}`),
          count: counts[value],
        }))}
        value={tab}
        onChange={(value) => setTab(TIME_KINDS.find((one) => one === value) ?? tab)}
      />
      {answer.published ? null : (
        <UnpublishedBanner text={t('teacher.availability.lockedBanner')} />
      )}
      {missing > 0 ? (
        <Banner icon={{ name: 'triangle-alert' }} tone="warning">
          {t('teacher.makeupTimes.warning', { count: missing })}
        </Banner>
      ) : null}
      {short === undefined ? null : (
        <Note>{t('teacher.makeupTimes.shortWarning', { minutes: short })}</Note>
      )}
    </>
  );
  return (
    <View style={{ flex: 1 }}>
      {tab === 'weekly' && answer.slots.length === 0 ? (
        <AvailabilityEmpty notice={above} />
      ) : (
        <TabScreen pull header={<AvailabilityHeader />}>
          {above}
          {tab === 'weekly' ? (
            <Week
              slots={answer.slots}
              timezone={answer.timezone}
              published={answer.published}
              onOpen={(slot) => setOpen({ kind: 'edit', slot })}
            />
          ) : (
            <MakeupTimesList list={kept} onDelete={(time) => setOpen({ kind: 'delete', time })} />
          )}
          {/* The last line scrolls clear of the floating button. */}
          <View style={{ height: tokens.size.button }} />
        </TabScreen>
      )}
      <Fab label={t('teacher.availability.addSlot')} onPress={() => setOpen({ kind: 'add' })} />
      {open === null ? null : open.kind === 'add' ? (
        <NewTimeSheet
          kind={tab}
          weeklyAllowed={missing === 0}
          onClose={close}
          onAdded={(kind) => {
            setTab(kind);
            close();
          }}
        />
      ) : open.kind === 'edit' ? (
        <SlotEditor slot={open.slot} onClose={close} />
      ) : (
        <MakeupTimeDeleteSheet
          time={open.time}
          minimum={kept.minimum}
          onCancel={close}
          onDone={close}
        />
      )}
    </View>
  );
}

/** «أساسي»: the counts, the days with an open time, the days without, and the stopped times. */
function Week({
  slots,
  timezone,
  published,
  onOpen,
}: {
  readonly slots: readonly TeacherSlot[];
  /** The teacher's zone, today's day read in it. */
  readonly timezone: string;
  readonly published: boolean;
  readonly onOpen: (slot: TeacherSlot) => void;
}) {
  const t = useT();
  const format = useFormatters();
  const [showStopped, setShowStopped] = useState(false);
  const stopped = slots.filter(({ isActive }) => !isActive);
  const week = weekOf(slots.filter(({ isActive }) => isActive));
  const today = weekdayIn(new Date().toISOString(), timezone);
  const rows = (days: typeof week.days, unpublished: boolean) =>
    days.map(({ dayOfWeek, slots: ofDay }) => (
      <DayBlock
        key={dayOfWeek}
        dayOfWeek={dayOfWeek}
        slots={ofDay}
        today={dayOfWeek === today}
        unpublished={unpublished}
        onOpen={onOpen}
      />
    ));
  return (
    <>
      <SlotCounts slots={slots} />
      {week.days.length === 0 ? null : <List>{rows(week.days, !published)}</List>}
      {week.withoutSlots.length === 0 ? null : (
        <Note>
          {t('teacher.availability.noSlotsOn', {
            days: week.withoutSlots
              .map((dayOfWeek) => format.weekday(dayOfWeek))
              .join(t('teacher.availability.daysSeparator')),
          })}
        </Note>
      )}
      {stopped.length === 0 ? null : (
        <List>
          <FoldRow
            label={t('teacher.availability.stopped')}
            count={stopped.length}
            open={showStopped}
            onToggle={() => setShowStopped((shown) => !shown)}
          />
          {showStopped ? rows(weekOf(stopped).days, false) : null}
        </List>
      )}
    </>
  );
}
