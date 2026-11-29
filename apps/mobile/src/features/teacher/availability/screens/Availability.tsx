// T022 (FR-313, FR-317, FR-318; screens.md §13 Availability): the teacher's weekly slots, one block
// per day from Saturday, today's on the surface colour, each slot in its state (free, booked with
// the dot, disabled), the days without slots on one line and the legend. The header names the
// teacher's city and «موعد» opens the editor for a new slot; any slot opens it for that slot, a
// booked one with its fields fixed (FR-318). With no slot at all, `AvailabilityEmpty`. While nothing is read,
// the shared states; over the cached week, the offline notice (the `MainOffline` pattern). While the
// teacher is not published (`published` false: the payout account not verified, or the account
// suspended), the packages tab's warning to the payout over the week or the empty state, and
// «غير منشورة» on each day with an active slot (T069, FR-315); drafting goes on as before.
// 003:T132 (SRS DEC-111, FR-PROFILE-4 as amended; B-MK's conflict check §2.5, Q-7 (a)): the
// make-up times are read beside the slots and drawn above the weekly times, over the week and over
// the empty state alike (`MakeupTimesSection`), with their editor and their delete sheet. While the
// teacher keeps fewer than the minimum, «موعد» opens no slot editor: it says why a weekly slot is
// refused, the server's `makeup_times_required` in words (display only: the server refuses it too,
// and the slot editor says that refusal in place).
import type { MakeupTime, TeacherSlot } from '@ijazah/contracts';
import { cityOf } from '@ijazah/time/cities';
import { useState } from 'react';
import { View } from 'react-native';

import { Dialog, Skeleton, Text } from '../../../../design/primitives';
import { useLocale, useT } from '../../../../i18n';
import { useFormatters, weekdayIn } from '../../../../lib/formatters';
import { TabScreen } from '../../../shared/screen';
import { NotLoaded, OfflineNotice } from '../../../shared/states';
import { UnpublishedBanner } from '../../packages';
import { useMakeupTimes, useSlots } from '../api';
import { AvailabilityHeader } from '../components/AvailabilityHeader';
import { DayBlock, SlotLegend } from '../components/DayBlock';
import { MakeupTimeDeleteSheet } from '../components/MakeupTimeDeleteSheet';
import { MakeupTimeEditor } from '../components/MakeupTimeEditor';
import { MakeupTimesSection } from '../components/MakeupTimesSection';
import { SlotEditor } from '../components/SlotEditor';
import { makeupTimesMissing } from '../makeup-times';
import { weekOf } from '../week';
import { AvailabilityEmpty } from './AvailabilityEmpty';

/** The editor open on a new slot (`{}`) or on one of the teacher's. */
type Editing = { readonly slot?: TeacherSlot } | null;

/** What is open over the screen for the make-up times: the editor, a delete, or «موعد»'s refusal. */
type MakeupOpen =
  | { readonly kind: 'add' }
  | { readonly kind: 'delete'; readonly time: MakeupTime }
  | { readonly kind: 'required' }
  | null;

export function Availability() {
  const t = useT();
  const locale = useLocale();
  const format = useFormatters();
  const slots = useSlots();
  const makeupTimes = useMakeupTimes();
  const [editing, setEditing] = useState<Editing>(null);
  const [makeupOpen, setMakeupOpen] = useState<MakeupOpen>(null);
  const answer = slots.data;
  const kept = makeupTimes.data;
  const retry = () => {
    void slots.refetch();
    void makeupTimes.refetch();
  };

  if (answer === undefined || kept === undefined) {
    return (
      <TabScreen header={<AvailabilityHeader />}>
        <NotLoaded
          failed={slots.isError || makeupTimes.isError}
          error={slots.error ?? makeupTimes.error}
          onRetry={retry}
          loading={<Skeleton shape="block" />}
        />
      </TabScreen>
    );
  }

  const city = cityOf(answer.timezone, locale) ?? answer.timezone;
  const banner = answer.published ? null : (
    <UnpublishedBanner text={t('teacher.availability.lockedBanner')} />
  );
  const editor =
    editing === null ? null : (
      <SlotEditor
        {...(editing.slot === undefined ? {} : { slot: editing.slot })}
        timezone={answer.timezone}
        onClose={() => setEditing(null)}
      />
    );
  const addSlot = () =>
    makeupTimesMissing(kept) > 0 ? setMakeupOpen({ kind: 'required' }) : setEditing({});
  const closeMakeup = () => setMakeupOpen(null);
  const section = (
    <MakeupTimesSection
      list={kept}
      onAdd={() => setMakeupOpen({ kind: 'add' })}
      onDelete={(time) => setMakeupOpen({ kind: 'delete', time })}
    />
  );
  const makeupOverlay =
    makeupOpen === null ? null : makeupOpen.kind === 'add' ? (
      <MakeupTimeEditor timezone={answer.timezone} onClose={closeMakeup} />
    ) : makeupOpen.kind === 'delete' ? (
      <MakeupTimeDeleteSheet
        time={makeupOpen.time}
        minimum={kept.minimum}
        onCancel={closeMakeup}
        onDone={closeMakeup}
      />
    ) : (
      <Dialog
        open
        title={t('teacher.makeupTimes.required.title')}
        actions={[{ label: t('common.action.close'), variant: 'secondary', onPress: closeMakeup }]}
      >
        {t('teacher.makeupTimes.required.text')}
      </Dialog>
    );

  if (answer.slots.length === 0) {
    return (
      <>
        <AvailabilityEmpty
          city={city}
          onAdd={addSlot}
          notice={
            <>
              <OfflineNotice onRetry={retry} />
              {banner}
              {section}
            </>
          }
        />
        {editor}
        {makeupOverlay}
      </>
    );
  }

  const week = weekOf(answer.slots);
  const today = weekdayIn(new Date().toISOString(), answer.timezone);
  return (
    <TabScreen header={<AvailabilityHeader city={city} onAdd={addSlot} />}>
      <OfflineNotice onRetry={retry} />
      {banner}
      {section}
      <View>
        {week.days.map(({ dayOfWeek, slots: ofDay }) => (
          <DayBlock
            key={dayOfWeek}
            dayOfWeek={dayOfWeek}
            slots={ofDay}
            today={dayOfWeek === today}
            unpublished={!answer.published && ofDay.some(({ isActive }) => isActive)}
            onOpen={(slot) => setEditing({ slot })}
          />
        ))}
      </View>
      {week.withoutSlots.length === 0 ? null : (
        <Text variant="caption" tone="muted">
          {t('teacher.availability.noSlotsOn', {
            days: week.withoutSlots
              .map((dayOfWeek) => format.weekday(dayOfWeek))
              .join(t('teacher.availability.daysSeparator')),
          })}
        </Text>
      )}
      <SlotLegend />
      {editor}
      {makeupOverlay}
    </TabScreen>
  );
}
