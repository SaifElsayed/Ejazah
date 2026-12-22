// 002:T250 (SRS §3.14, DEC-165; the top switches' rule, 006 FR-763): the one switch of every new
// booking, `new_bookings_enabled`, and its refusal.
//
// Three bookings start an enrollment: the paid assessment (`checkout.pay`), the free one
// (`booking.assessment.bookFree`) and a package booked again (`booking.programme.bookAgain`). Each
// places a hold first (`checkout.hold`) and is written by `enrollOnHold`. While the switch is off
// `checkout.hold` places none, `checkout.pay` asks nothing of the gateway, and `enrollOnHold` writes
// none: it reads the switch under its locks, so one turned off between the hold and Pay is honoured.
// A programme's payments and renewals, a failed order's retry and an order already open at the
// gateway start no enrollment, so none of them asks here.
//
// The refusal is `CONFLICT` with the switches' own cause, `feature_off`, and `switch: new_bookings`,
// which tells it from the switch of a package booked again (FR-763) on the same call.
import { DomainError } from '../../platform/errors/domain-error.js';
import { programmeEnabled } from '../../platform/settings/registry.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';

/** SRS §3.14's row: 0 or 1, on by default; the first of the panel's top switches. */
export const NEW_BOOKINGS_SETTING = 'new_bookings_enabled';

/** Whether a new booking may start now; no lock, as every settings read. */
export async function newBookingsOn(settings: SettingsReader): Promise<boolean> {
  return (await settings.read(NEW_BOOKINGS_SETTING, programmeEnabled)) === 1;
}

/** The refusal of a new booking while the switch is off (this file's head). */
export function newBookingsOff(): DomainError {
  return new DomainError('CONFLICT', undefined, {
    details: [
      { path: 'cause', code: 'feature_off' },
      { path: 'switch', code: 'new_bookings' },
    ],
  });
}
