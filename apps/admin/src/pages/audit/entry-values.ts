// 002:T219 (V10): what an entry's own fields hold, in words: a result, a ruling, a party, a decision,
// why a subscription ended and what became of its weekly time, a gender, a sign-in's service; a
// setting's value in its unit; an instant as a day and a time; a lift's subscriptions by their count;
// an approval's subjects by name. A value with no word is left to the page, which shows it as stored.
import type { MessageKey } from '../../i18n';
import { dayMonthYear, timeOfDay } from '../../lib/format';
import { DECISION } from '../cases/words';
import { ROLE, RULING, SESSION_STATUS } from '../disputes/labels';
import { ENROLLMENT_STATUS } from '../sessions/words';
import { valueText } from '../settings/words';
import { ownOf } from './entry-fields';
import type { AuditEntry } from './queries';

type Translate = Parameters<typeof valueText>[0];
type Locale = Parameters<typeof valueText>[1];

const labelsOf = <Value extends string>(
  drawn: Readonly<Record<Value, { readonly label: MessageKey }>>,
): Readonly<Record<string, MessageKey>> =>
  Object.fromEntries(
    Object.entries<{ readonly label: MessageKey }>(drawn).map(([value, { label }]) => [
      value,
      label,
    ]),
  );

/** The words of a field's values, by the action or the prefix its family shares. */
const WORDS: Readonly<
  Record<string, Readonly<Record<string, Readonly<Record<string, MessageKey>>>>>
> = {
  'session.': { sessionStatus: SESSION_STATUS },
  'dispute.': { sessionStatus: SESSION_STATUS, resolution: RULING, party: ROLE },
  'case.': { party: ROLE },
  'complaint.': { decision: labelsOf(DECISION) },
  'enrollment.ended_by_admin': {
    status: labelsOf(ENROLLMENT_STATUS),
    slot: { hold: 'admin.audit.values.slot.hold', release: 'admin.audit.values.slot.release' },
    cause: {
      admin_ended: 'admin.sessions.endCause.adminEnded',
      student_complaint_ended: 'admin.sessions.endCause.studentComplaintEnded',
      teacher_ended: 'admin.sessions.endCause.teacherEnded',
    },
  },
  'gender.': { gender: { male: 'admin.common.gender.male', female: 'admin.common.gender.female' } },
  'user.sign_in_identity_removed': {
    provider: {
      google: 'admin.users.record.signInIdentities.provider.google',
      apple: 'admin.users.record.signInIdentities.provider.apple',
    },
  },
};

/** The fields that hold an instant. */
const INSTANTS: Readonly<Record<string, Readonly<Record<string, true>>>> = {
  'provider_outage.': { startsAt: true, endsAt: true },
  'teacher.kept_data.': { eraseAt: true },
  'chat_block.lifted': { liftedAt: true },
  'user.sign_in_identity_removed': { linkedAt: true },
};

/** The word an action's own field has for `value`, if it has one. */
export function ownWordOf(action: string, field: string, value: string): MessageKey | undefined {
  const words = ownOf(WORDS, action, field);
  return words !== undefined && Object.hasOwn(words, value) ? words[value] : undefined;
}

/** An action's own field's value as text, or undefined where the page shows it as any other. */
export function ownText(
  entry: Pick<AuditEntry, 'action' | 'settingUnit' | 'subjectNames'>,
  field: string,
  value: AuditEntry['after'],
  t: Translate,
  locale: Locale,
  zone: string,
): string | undefined {
  if (value === undefined) return undefined;
  if (entry.action === 'setting.changed' && field === 'value') {
    return entry.settingUnit === undefined
      ? undefined
      : valueText(t, locale, { value, unit: entry.settingUnit });
  }
  if (ownOf(INSTANTS, entry.action, field) === true && typeof value === 'string') {
    return t('admin.common.dateTime', {
      date: dayMonthYear(value, locale, zone),
      time: timeOfDay(value, locale, zone),
    });
  }
  if (!Array.isArray(value)) return undefined;
  if (field === 'enrollments') return String(value.length);
  if (field === 'subjectIds') {
    return value
      .map((id) => (typeof id === 'string' ? (entry.subjectNames?.[id] ?? id) : JSON.stringify(id)))
      .join(locale === 'ar' ? '، ' : ', ');
  }
  return undefined;
}
