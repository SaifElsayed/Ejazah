// T038: `platform.publicConfig` (app-surface.md "`platform` and `catalog`"; FR-145, ADR 0021 D4).
//
// One public, rate-limited query answering the support address and the current Terms version,
// the two values every app needs before anyone signs in. The address is `SUPPORT_EMAIL` from the
// configuration, never an admin setting (an admin account taken over must not point people at
// another mailbox); the version is the `terms_version` setting, read on every call (FR-034). Both
// reach the handler through the services the request context carries (`AppServices`), so this
// router is a static value the contract snapshot reads. It is a query, so an HTTP cache may hold
// its answer; the apps cache the last value and never block start-up on it.
//
// T002 (FR-383, FR-412): it also answers the four numbers the phone reads a pending checkout by,
// each from its setting on every call, so an administrator's change reaches the phone without a
// release. The keys are named here because nothing else on the server reads them.
//
// The file lives beside the surfaces, not under `platform/`, because a procedure is built from the
// surface's caller kinds and the kernel depends on nothing above it (ARCHITECTURE §4; PR #79
// review, finding 1).
//
// 003:T104 (Q-A3 (a), ADR 0025 D1): it also answers the teacher's share rate, read on every call
// from the setting the checkout reads when it creates an order, so the package editor shows the
// teacher's share as the price is typed. The rate is not secret: the Terms state the commission.
//
// 003:T109 (SRS DEC-87): it answers the payment mode the server runs in, so every app shows
// «نسخة تجريبية» in test mode. A surface that wired no mode fails closed rather than answer one.
//
// B-P4 round 2 (the owner's delegation to the review session, 2026-11-25; Q-B1 (a)): it answers
// whether the programme is turned on, `programme_enabled` read on every call (0 off, 1 on), so the
// phone shows the programme's entries only while it is on; a missing or invalid row fails closed.
//
// 006:T034 (B-FA lane k; FR-764; the owner's «ايوة صح» and the review session's decision, 2026-12-01):
// every package is a programme one, so `programmeEnabled` is always true, and the two switches are
// each track's «creating new packages»: `packageCreation` (`ijazah`, `recitation`), read on every call
// by catalog's own `switchOnOf` (a missing or invalid row fails closed), so the phone disables
// «create package» before a press. It replaces lane x's unreleased `recitationProgrammeEnabled`.
// B-FA lane r2 (006:T028 amended; the review session's rule, 2026-12-01): and `renewal_pay_days`, so
// the phone says «محجوزًا له {days}» under a renewal.
//
// 006:T043/T044 (B-MW lane h, Q-f5; owner-decisions §H 63, «off = hide in the app + the server
// refuses»): the weekly times' four switches, each read on every call (0 off, 1 on; a missing or
// invalid row fails closed), so the phone hides an action the server would refuse. The keys are
// named here: booking reads them where it decides and exports none of them.
//
// 004:T086 (FR-SESS-7 as amended on 2026-12-08): `upload_max_bytes`, the key the kernel's upload guard
// reads, so the phone refuses a larger file before it reads it. 004:T089 (DEC-129): and whether the
// chat's files are turned on, by chat's own read of `chat_attachments_enabled`. 004:T090 (DEC-132):
// and whether the move request is, by sessions' own read of `move_request_enabled`. 004:T093 (DEC-144,
// FR-517): `room_end_warning_minutes`, so the room's timer turns into the warning in its last minutes.
// 002:T250 (DEC-165): and whether a new booking may start, by booking's own read of
// `new_bookings_enabled`.
import {
  checkoutPolling,
  publicConfigOutput,
  teacherSharePercent,
  termsVersion,
} from '@ijazah/contracts';
import { z } from 'zod';
import { newBookingsOn, RENEWAL_PAY_DAYS_SETTING } from '../modules/booking/index.js';
import { switchOnOf } from '../modules/catalog/index.js';
import { chatAttachmentsOn } from '../modules/chat/index.js';
import { TEACHER_SHARE_SETTING } from '../modules/payments/index.js';
import { notificationCentreOn } from '../modules/notifications/index.js';
import { moveRequestOn, postponementOn } from '../modules/sessions/index.js';
import { UPLOAD_MAX_BYTES_SETTING, uploadMaxBytes } from '../platform/guards/upload.middleware.js';
import { TERMS_VERSION_SETTING } from '../platform/settings/keys.js';
import {
  positiveWhole,
  programmeEnabled,
  wholeNonNegative,
} from '../platform/settings/registry.js';
import { PUBLIC_PAGE_RATE_LIMIT } from '../platform/web/route.js';
import { createAppRouter, publicProcedure } from './procedures.js';

/** 006:T043/T044 (Q-f5): each weekly-times switch's setting (SRS §3.14, DEC-121, DEC-124). */
const WEEKLY_TIMES_SETTINGS = {
  multiple: 'multiple_weekly_times_enabled',
  add: 'time_change_add_enabled',
  swap: 'time_change_swap_enabled',
  remove: 'time_change_remove_enabled',
} as const;

/** 004:T093 (SRS §3.14, DEC-144): the room's end warning, in minutes before the scheduled end. */
const ROOM_END_WARNING_SETTING = 'room_end_warning_minutes';

/** Each checkout number's setting (specs/003-booking/data-model.md §4; SRS §3.14). */
const CHECKOUT_SETTINGS = {
  confirmationTimeoutSeconds: 'checkout_confirmation_timeout_seconds',
  processingPollSeconds: 'checkout_processing_poll_seconds',
  confirmingPollSeconds: 'checkout_confirming_poll_seconds',
  confirmingPollWindowMinutes: 'checkout_confirming_poll_window_minutes',
} as const;

export const platformRouter = createAppRouter({
  publicConfig: publicProcedure({
    input: z.void(),
    output: publicConfigOutput,
    rateLimit: { key: PUBLIC_PAGE_RATE_LIMIT, subjectOf: ({ ctx }) => ctx.clientAddress },
  }).query(async ({ ctx }) => {
    const { settings } = ctx.services;
    const read = (field: keyof typeof CHECKOUT_SETTINGS) =>
      settings.read(CHECKOUT_SETTINGS[field], checkoutPolling.shape[field]);
    const on = async (field: keyof typeof WEEKLY_TIMES_SETTINGS) =>
      (await settings.read(WEEKLY_TIMES_SETTINGS[field], programmeEnabled)) === 1;
    const [
      version,
      confirmationTimeoutSeconds,
      processingPollSeconds,
      confirmingPollSeconds,
      confirmingPollWindowMinutes,
      sharePercent,
      ijazahCreation,
      recitationCreation,
      renewalPayDays,
      multiple,
      add,
      swap,
      remove,
      largestUpload,
      chatAttachments,
      moveRequest,
      postponement,
      notificationCentre,
      roomEndWarningMinutes,
      newBookings,
    ] = await Promise.all([
      settings.read(TERMS_VERSION_SETTING, termsVersion),
      read('confirmationTimeoutSeconds'),
      read('processingPollSeconds'),
      read('confirmingPollSeconds'),
      read('confirmingPollWindowMinutes'),
      settings.read(TEACHER_SHARE_SETTING, teacherSharePercent),
      // 006:T034 (FR-764): each track's creation switch, catalog's own read of it.
      switchOnOf(settings, 'ijazah_track'),
      switchOnOf(settings, 'recitation'),
      // B-FA lane r2 (006:T028 amended): a recitation renewal's days to pay, from its opening.
      settings.read(RENEWAL_PAY_DAYS_SETTING, positiveWhole),
      // 006:T043/T044 (Q-f5): the weekly times' four switches.
      on('multiple'),
      on('add'),
      on('swap'),
      on('remove'),
      // 004:T086: the largest file an upload takes.
      settings.read(UPLOAD_MAX_BYTES_SETTING, uploadMaxBytes),
      // 004:T089: the chat's files turned on.
      chatAttachmentsOn(settings),
      // 004:T090: the move request turned on.
      moveRequestOn(settings),
      // 003:T138: the postponement without consent turned on.
      postponementOn(settings),
      // 005:T029: the notification centre turned on.
      notificationCentreOn(settings),
      // 004:T093: the room's end warning.
      settings.read(ROOM_END_WARNING_SETTING, wholeNonNegative),
      // 002:T250: new bookings turned on.
      newBookingsOn(settings),
    ]);
    const { paymentMode } = ctx.services.publicConfig;
    if (paymentMode === undefined) {
      throw new Error('platform.publicConfig: no payment mode is wired (003:T109)');
    }
    return {
      supportEmail: ctx.services.publicConfig.supportEmail,
      termsVersion: version,
      checkout: {
        confirmationTimeoutSeconds,
        processingPollSeconds,
        confirmingPollSeconds,
        confirmingPollWindowMinutes,
      },
      teacherSharePercent: sharePercent,
      paymentMode,
      // 006:T034 (FR-764): every package is a programme one.
      programmeEnabled: true,
      packageCreation: { ijazah: ijazahCreation, recitation: recitationCreation },
      renewalPayDays,
      weeklyTimes: { multiple, add, swap, remove },
      uploadMaxBytes: largestUpload,
      chatAttachments,
      moveRequest,
      postponement,
      notificationCentre,
      roomEndWarningMinutes,
      newBookings,
    };
  }),
});
