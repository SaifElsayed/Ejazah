// 002:T245 (diff E G2; frame te49, `OV.slotn`): «موعد جديد», one sheet for a weekly slot and a make-up
// time. «نوع الموعد» starts on the tab open under it; the day, the start and the length are the same
// for both, and «إضافة الموعد» sends `teacher.slots.create` or `teacher.makeupTimes.create`, keyed,
// one key per opening (FR-106). Each kind's refusals are said in place in its own words and the
// sheet stays open: 003:T132's `makeup_times_required` (read by the server; T156: with the length
// asked, the make-up times counted being at least that long), `SLOT_OVERLAP`, and
// 006:T077's closed time still held.
// 003:T132 (SRS DEC-111; Q-7 (a)): while the teacher keeps fewer make-up times than the minimum,
// «أساسي» is not chosen: «أضف مواعيد التعويض أولًا» says why (display only, the server refuses it too),
// and closing it leaves the sheet on «تعويض», the time that is missing.
import * as Crypto from 'expo-crypto';
import { useState } from 'react';

import { Banner, Button, Dialog, Field, Segmented, Sheet } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import type { ErrorMessage } from '../../../../lib/error-message';
import { useMakeupTimeActions, useSlotActions } from '../api';
import { makeupCreateRefusal, slotRefusal } from '../makeup-times';
import { SlotChoices, SlotFields, useSlotFields } from './SlotFields';

/** The two kinds of time, the screen's two tabs. */
export const TIME_KINDS = ['weekly', 'makeup'] as const;
export type TimeKind = (typeof TIME_KINDS)[number];

export function NewTimeSheet({
  kind: opened,
  weeklyAllowed,
  onClose,
  onAdded,
}: {
  /** The tab open under it. */
  readonly kind: TimeKind;
  /** The minimum of make-up times is kept. */
  readonly weeklyAllowed: boolean;
  readonly onClose: () => void;
  /** Closes the sheet on the added time's tab. */
  readonly onAdded: (kind: TimeKind) => void;
}) {
  const t = useT();
  const slots = useSlotActions();
  const makeupTimes = useMakeupTimeActions();
  const [idempotencyKey] = useState(() => Crypto.randomUUID());
  const [kind, setKind] = useState<TimeKind>(weeklyAllowed ? opened : 'makeup');
  const [required, setRequired] = useState(opened === 'weekly' && !weeklyAllowed);
  const fields = useSlotFields();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<ErrorMessage | null>(null);
  const { dayOfWeek, start, length } = fields.draft;

  function choose(value: string): void {
    const chosen = TIME_KINDS.find((one) => one === value);
    if (chosen === undefined) return;
    setProblem(null);
    if (chosen === 'weekly' && !weeklyAllowed) setRequired(true);
    else setKind(chosen);
  }

  async function add(): Promise<void> {
    if (dayOfWeek === undefined || start === undefined || length === undefined) return;
    const time = {
      dayOfWeek,
      startTimeLocal: start,
      durationMinutes: length,
      idempotencyKey,
    };
    setBusy(true);
    setProblem(null);
    try {
      await (kind === 'weekly' ? slots.create(time) : makeupTimes.create(time));
      onAdded(kind);
    } catch (caught: unknown) {
      setProblem(kind === 'weekly' ? slotRefusal(caught, length) : makeupCreateRefusal(caught));
    } finally {
      setBusy(false);
    }
  }

  if (required) {
    return (
      <Dialog
        open
        title={t('teacher.makeupTimes.required.title')}
        actions={[
          {
            label: t('common.action.close'),
            variant: 'secondary',
            onPress: () => setRequired(false),
          },
        ]}
      >
        {t('teacher.makeupTimes.required.text')}
      </Dialog>
    );
  }
  return (
    <Sheet open onClose={onClose} title={t('teacher.availability.editor.newTitle')}>
      {fields.step !== 'form' ? (
        <SlotChoices fields={fields} />
      ) : (
        <>
          {problem === null ? null : (
            <Banner icon={{ name: 'alert-circle' }} tone="danger">
              {t(problem.key, problem.values)}
            </Banner>
          )}
          <Field label={t('teacher.availability.editor.kind')}>
            <Segmented
              accessibilityLabel={t('teacher.availability.editor.kind')}
              options={TIME_KINDS.map((value) => ({
                value,
                label: t(`teacher.availability.tabs.${value}`),
              }))}
              value={kind}
              onChange={choose}
            />
          </Field>
          <SlotFields fields={fields} />
          <Button
            label={t('teacher.availability.editor.add')}
            layout="block"
            loading={busy}
            disabled={
              busy || dayOfWeek === undefined || start === undefined || length === undefined
            }
            onPress={() => void add()}
          />
        </>
      )}
    </Sheet>
  );
}
