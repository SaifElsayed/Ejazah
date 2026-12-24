// T073 (FR-175, FR-176): how the panel names a log entry, for the audit and the home. The stored
// action (`teacher.suspend`) by the catalogue's sentence, the board's own where it draws the action
// (T067's note: the keys were named for the board's rows; the mapping is the page's); an action the
// panel does not know yet is shown as stored. The target by its type and its current name, the type
// alone when it has none (ADR 0021: the stored label is not shown in place of the name), and a link
// to its page where this phase has one. 002:T219 (V10): a setting by its name on the settings page, or
// by the stored label for a key the panel no longer names.
import { type MessageKey, MissingMessageError, type useT } from '../../i18n';
import type { AdminClient } from '../../lib/client';
import { labelKey } from '../settings/words';

export type AuditRow = Awaited<
  ReturnType<AdminClient['api']['audit']['list']['query']>
>['rows'][number];

export const ACTION_TEXT: Readonly<Record<string, MessageKey>> = {
  'admin.add': 'admin.audit.actions.adminAdd',
  'admin.disable': 'admin.audit.actions.adminDisable',
  // 003:T148: a new invitation to an administrator who never finished theirs.
  'admin.reinvite': 'admin.audit.actions.adminReinvite',
  'admin.reset_mfa': 'admin.audit.actions.adminResetMfa',
  'admin.regenerate_recovery_codes': 'admin.audit.actions.adminRegenerateRecoveryCodes',
  'admin.sign_out': 'admin.audit.actions.adminSignOut',
  // 002:T149: the sign-in's own, on the administrator's account.
  'admin.locked_out': 'admin.audit.actions.adminLockedOut',
  'admin.mfa_enrolled': 'admin.audit.actions.adminMfaEnrolled',
  'admin.password_set': 'admin.audit.actions.adminPasswordSet',
  'admin.recovery_code_used': 'admin.audit.actions.adminRecoveryCodeUsed',
  'admin.sign_in_failed': 'admin.audit.actions.adminSignInFailed',
  // 002:T178 (R2, Q-4 (a)): `scripts/ops/first-admin.ts`, under the seeded administrator.
  'admin.bootstrap': 'admin.audit.actions.adminBootstrap',
  'admin.recover': 'admin.audit.actions.adminRecover',
  'application.approve': 'admin.audit.actions.applicationApprove',
  'application.ban': 'admin.audit.actions.applicationBan',
  'application.reject': 'admin.audit.actions.rejectApplication',
  'application.request_info': 'admin.audit.actions.requestMoreInfo',
  'application.record_call': 'admin.audit.actions.recordVerificationCall',
  'credential.approve': 'admin.audit.actions.approveTeacherCredential',
  'credential.reject': 'admin.audit.actions.credentialReject',
  'credential.request_document': 'admin.audit.actions.credentialRequestDocument',
  'credential.correct': 'admin.audit.actions.credentialCorrect',
  'document.view': 'admin.audit.actions.documentView',
  'payments.listed': 'admin.audit.actions.paymentsListed',
  'payments.viewed': 'admin.audit.actions.paymentsViewed',
  'teacher.approve': 'admin.audit.actions.teacherApprove',
  'teacher.ban': 'admin.audit.actions.teacherBan',
  'teacher.reinstate': 'admin.audit.actions.teacherReinstate',
  'teacher.revoke': 'admin.audit.actions.teacherRevoke',
  'teacher.suspend': 'admin.audit.actions.teacherSuspend',
  'user.require_identity': 'admin.audit.actions.userRequireIdentity',
  'verification_request.accept': 'admin.audit.actions.verificationRequestAccept',
  'verification_request.request_another': 'admin.audit.actions.verificationRequestRequestAnother',
  // Phase 3's T002 (specs/004-sessions/contracts/admin-surface.md, "The audit actions' names";
  // the owner's decision of 2026-11-06, M3): the twenty-eight actions the phase records.
  'sessions.monitor.listed': 'admin.audit.actions.sessionsMonitorListed',
  'sessions.monitor.viewed': 'admin.audit.actions.sessionsMonitorViewed',
  'sessions.review.listed': 'admin.audit.actions.sessionsReviewListed',
  'sessions.review.viewed': 'admin.audit.actions.sessionsReviewViewed',
  'provider_outages.listed': 'admin.audit.actions.providerOutagesListed',
  'disputes.listed': 'admin.audit.actions.disputesListed',
  'dispute.viewed': 'admin.audit.actions.disputeViewed',
  'cases.listed': 'admin.audit.actions.casesListed',
  'case.viewed': 'admin.audit.actions.caseViewed',
  'users.listed': 'admin.audit.actions.usersListed',
  'user.viewed': 'admin.audit.actions.userViewed',
  'chat.read': 'admin.audit.actions.chatRead',
  // T088 of specs/004-sessions.
  'chat.file_view': 'admin.audit.actions.chatFileView',
  'dispute.held_files_listed': 'admin.audit.actions.disputeHeldFilesListed',
  'held_file.view': 'admin.audit.actions.heldFileView',
  'session.cancelled': 'admin.audit.actions.sessionCancelled',
  'enrollment.restored': 'admin.audit.actions.enrollmentRestored',
  'session.review_resolved': 'admin.audit.actions.sessionReviewResolved',
  'session.outcome_corrected': 'admin.audit.actions.sessionOutcomeCorrected',
  'provider_outage.recorded': 'admin.audit.actions.providerOutageRecorded',
  'dispute.resolved': 'admin.audit.actions.disputeResolved',
  'dispute.revised': 'admin.audit.actions.disputeRevised',
  'case.resolved': 'admin.audit.actions.caseResolved',
  'case.dismissed': 'admin.audit.actions.caseDismissed',
  'case.opened_manually': 'admin.audit.actions.caseOpenedManually',
  'complaint.decided': 'admin.audit.actions.complaintDecided',
  'student.suspend': 'admin.audit.actions.studentSuspend',
  'student.ban': 'admin.audit.actions.studentBan',
  'student.reinstate': 'admin.audit.actions.studentReinstate',
  // B42b, T075 of specs/004-sessions (the follow-ups under T070 and T072): T070's release and
  // T072's three lifts.
  'enrollment.slot_released': 'admin.audit.actions.enrollmentSlotReleased',
  'student.ban_lifted': 'admin.audit.actions.studentBanLifted',
  'teacher.ban_lifted': 'admin.audit.actions.teacherBanLifted',
  'teacher.revocation_lifted': 'admin.audit.actions.teacherRevocationLifted',
  // B42c, T083 of specs/004-sessions (Q-R7 (a)): T082's direct end, T077's kept document opened and
  // its erase date set, cleared and carried out, and T081's deletion at the owner's request.
  'enrollment.ended_by_admin': 'admin.audit.actions.enrollmentEndedByAdmin',
  'kept_document.view': 'admin.audit.actions.keptDocumentView',
  // 005:T031 of specs/005-certification (Q-D2 (a)): a deleted teacher's kept signature opened.
  'kept_signature.view': 'admin.audit.actions.keptSignatureView',
  'teacher.kept_data.erase_date_set': 'admin.audit.actions.teacherKeptDataEraseDateSet',
  'teacher.kept_data.erase_date_cleared': 'admin.audit.actions.teacherKeptDataEraseDateCleared',
  'teacher.kept_data.erased': 'admin.audit.actions.teacherKeptDataErased',
  'user.deleted_by_admin': 'admin.audit.actions.userDeletedByAdmin',
  // R1 T206: an administrator cancels a pending deletion.
  'user.deletion_cancelled_by_admin': 'admin.audit.actions.userDeletionCancelledByAdmin',
  // R1 T207: an administrator removes a linked sign-in.
  'user.sign_in_identity_removed': 'admin.audit.actions.userSignInIdentityRemoved',
  // 002:T285: an administrator signs a person out of every device.
  'user.signed_out_everywhere': 'admin.audit.actions.userSignedOutEverywhere',
  // L3-2 of the third review: an administrator opens a profile photo, or takes it off.
  'user.photo_viewed': 'admin.audit.actions.userPhotoViewed',
  'user.photo_removed': 'admin.audit.actions.userPhotoRemoved',
  // 002:T219: an administrator corrects the name the ijazah prints.
  'user.certificate_name_set': 'admin.audit.actions.certificateNameSet',
  // 005:T007 of B46 (Q-C3 (a)): the administrators' review of an ijazah request.
  'ijazah_requests.listed': 'admin.audit.actions.ijazahReview.listed',
  'ijazah_request.viewed': 'admin.audit.actions.ijazahReview.viewed',
  'ijazah.issued': 'admin.audit.actions.ijazahReview.issued',
  'ijazah_request.rejected': 'admin.audit.actions.ijazahReview.rejected',
  // 005:T010 of B46 (Q-E4 (a)): an administrator's ijazahs, their revocation and the bar.
  'ijazahs.listed': 'admin.audit.actions.ijazahReview.ijazahsListed',
  'ijazah.viewed': 'admin.audit.actions.ijazahReview.ijazahViewed',
  'ijazah.revoked': 'admin.audit.actions.ijazahReview.ijazahRevoked',
  'ijazah_bar.set': 'admin.audit.actions.ijazahReview.barSet',
  'ijazah_bar.lifted': 'admin.audit.actions.ijazahReview.barLifted',
  // 005:T022 of B49 (Q-P2 (b)): the barred list, in the ijazahs' own words.
  'ijazah_bars.listed': 'admin.ijazahs.audit.barsListed',
  // 005:T032 of B46 (Q-E4 (a)): the sign-off and the re-render.
  'ijazah.signed_off': 'admin.audit.actions.ijazahReview.ijazahSignedOff',
  'ijazah.rerendered': 'admin.audit.actions.ijazahReview.ijazahRerendered',
  // 005:T011 (B47; FR-612): the reports queue.
  'reports.listed': 'admin.audit.actions.reports.listed',
  'report.viewed': 'admin.audit.actions.reports.viewed',
  'report.resolved': 'admin.audit.actions.reports.resolved',
  // 005:T013 (B47; FR-614, FR-615): the gender-flag queue, audited on the flagged person.
  'gender_flags.listed': 'admin.audit.actions.genderFlags.listed',
  'gender_flag.viewed': 'admin.audit.actions.genderFlags.viewed',
  'gender_flag.raised': 'admin.audit.actions.genderFlags.raised',
  'gender_flag.dismissed': 'admin.audit.actions.genderFlags.dismissed',
  // 005:T014 (B47; FR-616): the correction.
  'gender.corrected': 'admin.audit.actions.genderFlags.corrected',
  // 005:T015 (B47; FR-617): the fraud ban.
  'gender.fraud_banned': 'admin.audit.actions.genderFlags.fraudBanned',
  // 005:T024 (B49; FR-624): the settings page's read, on the reader, and its change, on the key.
  'settings.listed': 'admin.audit.actions.settings.listed',
  'setting.changed': 'admin.audit.actions.settings.changed',
  // 006:T002 (SRS DEC-110, Q-3 (a)(a)): the programme's switch turned on deactivated the old ijazah
  // packages, its own entry on the switch's key, so no new target type. PR #165 r1 nit 2: T034
  // removed that write; the label stays for the rows already in the append-only log.
  'packages.retired_by_switch': 'admin.audit.actions.settings.retiredBySwitch',
  // 003:T105 (track 2, B-M2; SRS DEC-89): «تحويلات المعلمين», its two reads and the mark «تم الصرف»,
  // each on the reader or the teacher (`admin`, `user`), so no new target type.
  'payouts.listed': 'admin.money.audit.payoutsListed',
  'payouts.viewed': 'admin.money.audit.payoutsViewed',
  'payout_release.marked': 'admin.money.audit.payoutReleaseMarked',
  // 006:T065 (FR-813): what a paid order brought in pounds, recorded and corrected, on the order.
  'payment.received_recorded': 'admin.audit.actions.paymentReceivedRecorded',
  'payment.received_corrected': 'admin.audit.actions.paymentReceivedCorrected',
  // The undo of a mark made in error (the owner, 2026-11-18).
  'payout_release.unmarked': 'admin.money.audit.payoutReleaseUnmarked',
  // 003:T110 (track 2, B-M2; ADR 0025 D4; Q-C5): what a compensation case shows, audited on the case.
  'payments.case_amount_viewed': 'admin.money.audit.caseAmountViewed',
  // 006:T008 (SRS DEC-112; the owner's labels as proposed): `programmes.decide`'s three entries, on
  // the enrollment. `.declined` is a stop's (006:T017), the refusal request being gone.
  'programme_request.approved': 'admin.audit.actions.programmeRequestApproved',
  'programme_request.declined': 'admin.audit.actions.programmeRequestDeclined',
  'programme_request.extended': 'admin.audit.actions.programmeRequestExtended',
  // 006:T017 (B-P3 lane e, Q-e5 (a), the owner's labels, 2026-11-24): `programmes.reopen`'s entry,
  // on the enrollment.
  'programme.reopened': 'admin.audit.actions.programmeReopened',
  // 006:T049 (the owner's answer 4, 2026-12-15): `programmes.hideNotes` and its undo, on the
  // enrollment.
  'programme.notes_hidden': 'admin.audit.actions.programmeNotesHidden',
  'programme.notes_shown': 'admin.audit.actions.programmeNotesShown',
  // 006:T021 (T018's follow-up (3); Q-f4 (a)): the queue's and the programme's reads, on the reader
  // and on the enrollment.
  'programmes.listed': 'admin.audit.actions.programmesListed',
  'programmes.viewed': 'admin.audit.actions.programmesViewed',
  // 006:T031 (B-FA; FR-759): the free offers' list, switch and end on its date (by the administrator
  // who set it, Q-f4), on the reader (`admin`); the two corrections of a student's free assessment,
  // on the enrollment.
  'free_offers.listed': 'admin.audit.actions.freeOffers.listed',
  'free_offer.started': 'admin.audit.actions.freeOffers.started',
  'free_offer.ended': 'admin.audit.actions.freeOffers.ended',
  'free_offer.ended_on_date': 'admin.audit.actions.freeOffers.endedOnDate',
  'free_offer.allowance_returned': 'admin.audit.actions.freeOffers.allowanceReturned',
  'free_offer.allowance_counted_again': 'admin.audit.actions.freeOffers.allowanceCountedAgain',
  // 006:T032 (B-FA; SRS DEC-120, FR-762): the excused release's add and cancel, on the teacher.
  'payout_release.excused_added': 'admin.money.audit.payoutReleaseExcusedAdded',
  'payout_release.excused_cancelled': 'admin.money.audit.payoutReleaseExcusedCancelled',
  // 006:T045 (B-MW lane g; Q-e1-4, Q-g3; FR-785): on the enrollment, lane e1's cancel and return of
  // a time request, and the read of its times and requests.
  'time_request.cancelled': 'admin.audit.actions.timeRequests.cancelled',
  'time_request.returned': 'admin.audit.actions.timeRequests.excluded',
  'time_requests.viewed': 'admin.audit.actions.timeRequests.viewed',
  // R3 004:T094 (SRS DEC-137, FR-ADMIN-4 as amended; Q-E4): the reads of a user's or an
  // enrollment's chat blocks, and the administrator's lift, on the enrollment.
  'chat_blocks.viewed': 'admin.audit.actions.chatBlocks.viewed',
  'chat_block.lifted': 'admin.audit.actions.chatBlocks.lifted',
  // 004:T090 (R3; the owner's B1 (a1) of 2026-12-14): a move request's withdrawal and its return to
  // the weekly count, on the enrollment.
  'move_request.withdrawn': 'admin.audit.actions.moveRequests.withdrawn',
  'move_request.returned': 'admin.audit.actions.moveRequests.excluded',
  // 006:T065 (FR-817): the pricing acts and reads (006:T055 to T057), on the reader (`admin`); a
  // user's own country, on the user.
  'pricing_countries.listed': 'admin.audit.actions.pricing.countriesListed',
  'pricing_country.turned_on': 'admin.audit.actions.pricing.countryTurnedOn',
  'pricing_country.turned_off': 'admin.audit.actions.pricing.countryTurnedOff',
  'pricing_country.user_read': 'admin.audit.actions.pricing.userCountryRead',
  'pricing_country.user_set': 'admin.audit.actions.pricing.userCountrySet',
  'pricing_country.user_lifted': 'admin.audit.actions.pricing.userCountryLifted',
  'exchange_rates.listed': 'admin.audit.actions.pricing.ratesListed',
  'exchange_rate.accepted': 'admin.audit.actions.pricing.rateAccepted',
  'exchange_rate.refused': 'admin.audit.actions.pricing.rateRefused',
  'exchange_rate.set_by_hand': 'admin.audit.actions.pricing.rateSetByHand',
  'exchange_rate.returned_to_source': 'admin.audit.actions.pricing.rateReturned',
  'discounts.listed': 'admin.audit.actions.pricing.discountsListed',
  'discounts.previewed': 'admin.audit.actions.pricing.discountsPreviewed',
  'discount.created': 'admin.audit.actions.pricing.discountCreated',
  'discount.replaced': 'admin.audit.actions.pricing.discountReplaced',
  'discount.ended': 'admin.audit.actions.pricing.discountEnded',
  'discount.turned_on': 'admin.audit.actions.pricing.discountTurnedOn',
  'discount.turned_off': 'admin.audit.actions.pricing.discountTurnedOff',
};

const TARGET_TEXT: Readonly<Record<AuditRow['targetType'], MessageKey>> = {
  user: 'admin.audit.targets.user',
  teacher_application: 'admin.audit.targets.teacherApplication',
  credential: 'admin.audit.targets.credential',
  document: 'admin.audit.targets.document',
  verification_request: 'admin.audit.targets.verificationRequest',
  admin: 'admin.audit.targets.admin',
  setting: 'admin.audit.targets.setting',
  payment: 'admin.audit.targets.payment',
  enrollment: 'admin.audit.targets.enrollment',
  dispute: 'admin.audit.targets.dispute',
  session: 'admin.audit.targets.session',
  provider_outage: 'admin.audit.targets.providerOutage',
  // 005:T007 of B46 (Q-C3 (a)).
  ijazah_request: 'admin.audit.targets.ijazahReview.request',
  ijazah: 'admin.audit.targets.ijazahReview.ijazah',
  // 005:T011 (B47; FR-612).
  user_report: 'admin.audit.targets.report',
};

type Translate = ReturnType<typeof useT>;

/** The action as the panel names it; as stored when the panel names it not. */
export function actionText(action: string, t: Translate): string {
  const key = ACTION_TEXT[action];
  return key === undefined ? action : t(key);
}

/** A setting's name on the settings page, or undefined for a key the panel no longer names. */
function settingName(key: string, t: Translate): string | undefined {
  try {
    return t(labelKey(key));
  } catch (error: unknown) {
    if (error instanceof MissingMessageError) return undefined;
    throw error;
  }
}

/** The target by its type and its current name, or its type alone; a retired setting by its label. */
export function targetText(
  row: Pick<AuditRow, 'targetType' | 'targetName' | 'targetId' | 'targetLabel'>,
  t: Translate,
): string {
  const type = t(TARGET_TEXT[row.targetType]);
  const isSetting = row.targetType === 'setting';
  const name = isSetting ? settingName(row.targetId, t) : row.targetName;
  if (name !== undefined) return t('admin.audit.targetNamed', { type, name });
  return isSetting ? row.targetLabel : type;
}

/** The actions on a `disputes` row that is a case or a complaint, not a session dispute. */
const ON_A_CASE = /^(?:case\.|complaint\.|payments\.case_amount_viewed$)/;

/**
 * The target's page: an application's, a credential's, a payment order's, an enrollment's or a
 * person's; a `disputes` row's by the action, the stored type naming both its pages.
 */
export function targetHref(
  row: Pick<AuditRow, 'action' | 'targetType' | 'targetId'>,
): string | undefined {
  switch (row.targetType) {
    case 'teacher_application':
      return `/applications?teacher=${row.targetId}`;
    case 'credential':
      return `/credentials?credential=${row.targetId}`;
    case 'payment':
      return `/payments?payment=${row.targetId}`;
    case 'enrollment':
      return `/sessions?enrollment=${row.targetId}`;
    case 'user':
      return `/users?user=${row.targetId}`;
    case 'dispute':
      return ON_A_CASE.test(row.action)
        ? `/cases?case=${row.targetId}`
        : `/disputes?dispute=${row.targetId}`;
    default:
      return undefined;
  }
}
