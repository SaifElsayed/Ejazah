// 002:T219: the words of an audit entry's fields, apart from the entry's drawing so that
// `tests/admin-i18n/audit-fields.spec.ts` asks them for every field the API writes.
import type { MessageKey } from '../../i18n';
import { isPricingEntry, PRICING_FIELD_TEXT } from './pricing-entries';

const FIELD_TEXT: Readonly<Record<string, MessageKey>> = {
  accountStatus: 'admin.audit.fields.accountStatus',
  isActive: 'admin.audit.fields.isActive',
  status: 'admin.audit.fields.status',
  verificationStatus: 'admin.audit.fields.verificationStatus',
  completedOn: 'admin.audit.fields.completedOn',
  outcome: 'admin.audit.fields.outcome',
  holderName: 'admin.audit.fields.holderName',
  riwaya: 'admin.audit.fields.riwaya',
  tariq: 'admin.audit.fields.tariq',
  chain: 'admin.audit.fields.chain',
  reasonChoice: 'admin.audit.fields.reasonChoice',
  needed: 'admin.audit.fields.needed',
  applicationStatus: 'admin.audit.fields.applicationStatus',
  subjectIds: 'admin.audit.fields.subjectIds',
  requestId: 'admin.audit.fields.requestId',
  documentId: 'admin.audit.fields.documentId',
  // 003:T126: the release a mark or an unmark touched.
  releaseId: 'admin.audit.fields.releaseId',
  enrollmentId: 'admin.audit.fields.enrollmentId',
  milestone: 'admin.audit.fields.milestone',
  amount_piasters: 'admin.audit.fields.amount',
  // 002:T186: the application history row a recorded call wrote (`call_replaced`).
  historyId: 'admin.audit.fields.historyId',
  // 006:T032: the cap an excused release was added under.
  cap_piasters: 'admin.audit.fields.cap',
  // 006:T065 (FR-813): the order, what it brought, and the figure a correction replaced.
  paymentId: 'admin.audit.fields.paymentId',
  received_piasters: 'admin.audit.fields.received',
  previous_piasters: 'admin.audit.fields.previousReceived',
};

/** 006:T031: a free offer's entries' fields (`free_offer.*`), named only on those entries. */
const FREE_OFFER_FIELD_TEXT: Readonly<Record<string, MessageKey>> = {
  offerId: 'admin.audit.fields.offerId',
  track: 'admin.freeOffers.list.columns.track',
  periodMode: 'admin.freeOffers.list.columns.period',
  periodDays: 'admin.audit.fields.periodDays',
  endsAt: 'admin.freeOffers.list.columns.endDate',
  endedAt: 'admin.audit.fields.endedAt',
  endReason: 'admin.audit.fields.endReason',
  count: 'admin.audit.fields.count',
  everyDays: 'admin.audit.fields.everyDays',
  dailyCap: 'admin.audit.fields.dailyCap',
  startedWith: 'admin.freeOffers.list.columns.numbers',
  freeReturnedAt: 'admin.audit.fields.freeReturnedAt',
  freeReturnReason: 'admin.audit.fields.freeReturnReason',
};

/** 002:T149: the sign-in's entries' fields, named only on those entries. */
const SIGN_IN_FIELD_TEXT: Readonly<Record<string, Readonly<Record<string, MessageKey>>>> = {
  'admin.locked_out': { lockedUntilAt: 'admin.audit.fields.lockedUntilAt' },
  'admin.recovery_code_used': { remainingCodes: 'admin.audit.fields.remainingCodes' },
  'admin.sign_in_failed': { cause: 'admin.audit.fields.cause' },
};

/**
 * 002:T219: an action's own fields, by the action or the prefix its family shares, read before the
 * names every entry shares: an ended subscription's `status` is the subscription's.
 */
const ACTION_FIELD_TEXT: Readonly<Record<string, Readonly<Record<string, MessageKey>>>> = {
  'setting.changed': { value: 'admin.audit.fields.value' },
  'provider_outage.': {
    startsAt: 'admin.audit.fields.outageStart',
    endsAt: 'admin.audit.fields.outageEnd',
    reclassified: 'admin.audit.fields.reclassified',
  },
  'session.': { sessionStatus: 'admin.audit.fields.sessionStatus' },
  'dispute.': {
    sessionStatus: 'admin.audit.fields.sessionStatus',
    resolution: 'admin.audit.fields.resolution',
    party: 'admin.audit.fields.party',
  },
  'case.': {
    party: 'admin.audit.fields.party',
    joined: 'admin.audit.fields.joined',
    handedRemedy: 'admin.audit.fields.handedRemedy',
    generatedMonths: 'admin.audit.fields.generatedMonths',
  },
  'complaint.': { decision: 'admin.audit.fields.decision' },
  'enrollment.ended_by_admin': {
    status: 'admin.audit.fields.enrollmentStatus',
    slot: 'admin.audit.fields.slot',
    cause: 'admin.audit.fields.endCause',
    internalNote: 'admin.audit.fields.internalNote',
  },
  'gender.': { gender: 'admin.audit.fields.gender', flagId: 'admin.audit.fields.flagId' },
  'gender_flag.': { flagId: 'admin.audit.fields.flagId' },
  'teacher.kept_data.': {
    eraseAt: 'admin.audit.fields.eraseAt',
    documents: 'admin.audit.fields.documents',
    payout: 'admin.audit.fields.payout',
  },
  'student.ban_lifted': { enrollments: 'admin.audit.fields.enrollments' },
  'teacher.ban_lifted': { enrollments: 'admin.audit.fields.enrollments' },
  'teacher.revocation_lifted': { enrollments: 'admin.audit.fields.enrollments' },
  'chat_block.lifted': {
    blockId: 'admin.audit.fields.blockId',
    liftedAt: 'admin.audit.fields.liftedAt',
  },
  'chat.file_view': { messageId: 'admin.audit.fields.messageId' },
  'held_file.view': { fileRef: 'admin.audit.fields.fileRef' },
  'kept_document.view': { teacherUserId: 'admin.audit.fields.teacherUserId' },
  'user.sign_in_identity_removed': {
    identityId: 'admin.audit.fields.identityId',
    provider: 'admin.audit.fields.provider',
    linkedAt: 'admin.audit.fields.linkedAt',
  },
  'credential.': {
    chainLength: 'admin.audit.fields.chainLength',
    holderNameChanged: 'admin.audit.fields.holderNameChanged',
  },
  // 003:T148: a new invitation, and whether a password was set before it.
  'admin.reinvite': { passwordSet: 'admin.audit.fields.passwordSet' },
};

/** `field`'s own of the family `action` is in, from a table keyed by an action or its prefix. */
export function ownOf<Own>(
  table: Readonly<Record<string, Readonly<Record<string, Own>>>>,
  action: string,
  field: string,
): Own | undefined {
  return Object.entries(table).find(
    ([family, fields]) => action.startsWith(family) && Object.hasOwn(fields, field),
  )?.[1][field];
}

export const isFreeOfferEntry = (action: string) => action.startsWith('free_offer.');

/** The field's label on an entry of `action`, or the field as stored when the panel has none. */
export function fieldLabel(action: string, field: string): MessageKey | undefined {
  return (
    ownOf(ACTION_FIELD_TEXT, action, field) ??
    (isFreeOfferEntry(action) ? FREE_OFFER_FIELD_TEXT[field] : undefined) ??
    (isPricingEntry(action) ? PRICING_FIELD_TEXT[field] : undefined) ??
    SIGN_IN_FIELD_TEXT[action]?.[field] ??
    FIELD_TEXT[field]
  );
}
