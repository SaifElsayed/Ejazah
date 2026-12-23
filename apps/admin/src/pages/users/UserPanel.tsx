// B42, T058 (FR-481, FR-459, FR-486, FR-451, FR-426; SRS FR-ADMIN-4; contracts/admin-surface.md
// "`users`"): a user's record beside the directory, as `users.get` answers it, and exactly its fields:
// - the profile: the name or its stand-in, the email, the sign-up instant in the panel's zone, whether
//   the account is deleted, and a teacher's bio and qualification;
// - the role, the declared gender, the minor flag (derived by the server), the teacher profile's
//   verification status (none shown for an account with no teacher profile), the account status;
// - the cancellation requests the user made, all and recent (FR-459);
// - a teacher's marked enrollments (FR-451), each with its student, status and Teacher-No-Show count,
//   linking to `/sessions?enrollment=`.
// On a student's record, the suspend, ban and reinstate buttons open T051's dialogs; which show is the
// account status the server answered, never a rule of the panel's, and the server's refusal is the
// enforcement: suspend and ban while the account is neither suspended nor banned, reinstate while it
// is suspended. After one is done the record and the list are read again.
// B42b, T075 of specs/004-sessions (FR-502; SRS FR-ADMIN-5 as amended, DEC-66, DEC-69): «رفع الحظر»
// on a banned student's or teacher's record and «إلغاء سحب الاعتماد» on a revoked teacher's, at any
// time, opening `UserLiftDialog` with the record's `enrollmentsSlotHeldUntil` and
// `banRestoreWindowDays`. A deleted account offers
// none, as the server answers it `NOT_FOUND`. None of the board's date of birth, sign-in method,
// time zone, enrollments' summary, identity requests, «require an identity proof», «bar from
// ijazahs» or a teacher's standing actions (the note under T058, Q2).
// R1 T206 (SRS DEC-136; lane B6's Q2): a pending deletion's section has «إلغاء الحذف», opening a dialog
// on what it does with a mandatory reason and the key minted when it opens (reused on a retry), sent as
// `users.cancelDeletion` (audited by the server); a refusal is said in place, «no deletion pending»
// in its own words; once done the record and the list are read again.
// R1 T207 (SRS DEC-138; the owner's Q4 of 2026-12-13): each linked sign-in, its provider and when it
// was linked, with «إزالة» opening the same kind of dialog (`users.removeSignInIdentity`, audited by
// the server, which refuses the last way to sign in and signs the person out everywhere).
// 003:T105 (DEC-89): a teacher's record links to his «تحويلات المعلمين» (`/payouts?teacher=`).
// 003:T134 (SRS DEC-111, Q-9 (a)): a teacher's record shows his make-up times and their fallbacks.
// R1 T205 (SRS DEC-135, DEC-143; the owner's «موافق» on T205 Q2 (a)): every record shows each Terms
// acceptance, its version and its instant in the panel's zone, newest first as the server answers.
// R1 T206 (SRS DEC-136): a record with a deletion pending shows it, the instant asked and the
// instant of the erasure; cancelling it waits for `users.cancelDeletion`'s wiring.
// R3 004:T094 (SRS DEC-137, FR-ADMIN-4 as amended; the owner's Q-E8): below the record, the chat
// blocks the user placed or received, with the lift of a standing one (`ChatBlocksSection`).
// 006:T065 (FR-804, FR-817): the country an administrator set for the user, set, changed and cleared
// here (`PricingCountrySection`); not on a deleted account, which is priced for no more.
// 005:T042 (V8; FR-602): a student's record shows the name on the ijazah and corrects it
// (`CertificateNameDialog`); not a deleted one.
// 002:T223 (decision 31): «حذف الحساب» alone at the end of a student's or a teacher's record, not a
// deleted one's, whatever the account's status (`DeleteUserDialog`) ⚠️ irreversible.
// R3 integration, the owner's «Approve all six» item 4 (002:T209, 003:T135; FR-ADMIN-19 as amended):
// a teacher's record shows the tracks the teacher is shown on and each ijazah by its riwaya of the
// list («إجازة برواية …», or that none is set yet) with its status (`TeachingSection`); a student's
// record answers neither and shows nothing of it.
// L3-2 of the third review: a live account with a profile photo has «الصورة الشخصية» with «عرض», which
// opens one short-lived link after a written reason, and «إزالة», which takes the photo off after one
// (`PhotoSection`); the photo is never drawn here.
import { useMutation } from '@tanstack/react-query';
import { useState } from 'react';
import { useNavigate } from 'react-router';

import {
  Badge,
  Banner,
  Button,
  Dialog,
  Field,
  IconTile,
  Input,
  KeyValue,
  Panel,
  Skeleton,
  TextLink,
} from '../../design/components';
import type { IconName } from '../../design/icons';
import { type MessageKey, useLocale, useT } from '../../i18n';
import { UserText } from '../../i18n/UserText';
import { useAdmin } from '../../lib/admin-context';
import { errorCodeOf, errorDetailsOf } from '../../lib/client';
import { errorMessageKey } from '../../lib/error-message';
import { dayMonthYear, timeOfDay } from '../../lib/format';
import { panelTimeZone } from '../../lib/zone';
import { NoShowMark, PartyName } from '../_shared';
import { mintIdempotencyKey } from '../_shared/idempotency-key';
// R3 004:T094 (Q-E8): the user's chat blocks.
import { ChatBlocksSection } from '../chat-blocks/ChatBlocksSection';
import { ENROLLMENT_STATUS, REMEDY_FALLBACK } from '../sessions/words';
import { type UserRecord, useRereadUsers, useUserRecord } from './queries';
import { CertificateNameDialog } from './CertificateNameDialog';
import { DeleteUserDialog } from './DeleteUserDialog';
import { PricingCountrySection } from './PricingCountrySection';
import { UserLiftDialog, type UserLiftKind } from './LiftDialogs';
import { StudentStandingDialog, type StudentStandingKind } from './StudentStandingDialogs';
import { userLabel } from './UserName';
import { ACCOUNT_STATUS, roleLabel, VERIFICATION_STATUS } from './words';

export function UserPanel({ targetUserId }: { readonly targetUserId: string }) {
  const t = useT();
  const read = useUserRecord(targetUserId);
  if (read.data !== undefined) return <UserRecordPanel record={read.data} />;
  if (read.isError) {
    const failure = errorMessageKey(read.error, 'admin.common.loadError.text');
    return (
      <Banner icon={{ name: 'alert-circle' }} tone="danger">
        {t(failure.key, failure.values)}
      </Banner>
    );
  }
  return <Skeleton shape="block" />;
}

const STANDING_LABEL = {
  suspend: 'admin.users.detail.suspend',
  ban: 'admin.users.detail.ban',
  reinstate: 'admin.users.reactivate',
} as const;

/** The standing actions a student's account status offers; a teacher's record offers none here, and
 *  neither does a deleted account, which the server answers `NOT_FOUND` (PR #137 r1, Minor 1). */
function standingActions(record: UserRecord): readonly StudentStandingKind[] {
  if (record.role !== 'student' || record.profile.deleted) return [];
  switch (record.accountStatus) {
    case 'suspended':
      // 004:T100: banned in one step, as the server takes it.
      return ['reinstate', 'ban'];
    case 'banned':
      return [];
    default:
      return ['suspend', 'ban'];
  }
}

const LIFT_LABEL: Readonly<
  Record<UserLiftKind, 'admin.users.detail.liftBan' | 'admin.users.detail.liftRevocation'>
> = {
  studentBan: 'admin.users.detail.liftBan',
  teacherBan: 'admin.users.detail.liftBan',
  revocation: 'admin.users.detail.liftRevocation',
};

/** T075: the lift a record's statuses offer: a banned student's or teacher's ban, a revoked teacher's
 *  revocation (a banned one's ban is lifted first, then its revocation); none on a deleted account. */
function liftActions(record: UserRecord): readonly UserLiftKind[] {
  if (record.profile.deleted) return [];
  if (record.accountStatus === 'banned') {
    if (record.role === 'student') return ['studentBan'];
    return record.role === 'teacher' ? ['teacherBan'] : [];
  }
  return record.role === 'teacher' && record.verificationStatus === 'revoked' ? ['revocation'] : [];
}

/** The dialog open on the record, if any. */
type Opened =
  | { readonly action: 'standing'; readonly kind: StudentStandingKind }
  | { readonly action: 'lift'; readonly kind: UserLiftKind }
  // 005:T042: «تصحيح الاسم على الإجازة».
  | { readonly action: 'certificateName' }
  // 002:T223: «حذف الحساب».
  | { readonly action: 'deleteUser' }
  // R1 T206: «إلغاء الحذف».
  | { readonly action: 'cancelDeletion' }
  // R1 T207: «إزالة» on a linked sign-in.
  | { readonly action: 'removeIdentity'; readonly identity: SignInIdentity }
  // 002:T285: «تسجيل الخروج من كل الأجهزة».
  | { readonly action: 'signOutEverywhere' }
  // L3-2: «عرض» and «إزالة» on the profile photo.
  | { readonly action: 'viewPhoto' }
  | { readonly action: 'removePhoto' };

function UserRecordPanel({ record }: { readonly record: UserRecord }) {
  const t = useT();
  const locale = useLocale();
  const navigate = useNavigate();
  const reread = useRereadUsers();
  const [opened, setOpened] = useState<Opened | null>(null);
  const { profile } = record;
  const name = userLabel({ userId: record.userId, ...profile }, record.role, t);
  const status = ACCOUNT_STATUS[record.accountStatus];
  const yesNo = (value: boolean) => t(value ? 'admin.common.yes' : 'admin.common.no');
  const actions = standingActions(record);
  const lifts = liftActions(record);
  // 005:T042: a live student's name on the ijazah, held or not.
  const named = record.role === 'student' && !profile.deleted;
  const payoutsHref = `/payouts?teacher=${record.userId}`;
  // L7-8: a live teacher's standing is changed on his page of `/applications`.
  const teacherHref =
    record.role === 'teacher' && record.verificationStatus !== null && !profile.deleted
      ? `/applications?teacher=${record.userId}`
      : undefined;

  return (
    <>
      <Panel
        header={
          <span className="stack grow gap-1">
            <strong className="text-title-3">
              {profile.deleted || profile.displayName === null ? (
                <span className="tone-muted">{name}</span>
              ) : (
                <UserText>{name}</UserText>
              )}
            </strong>
            <span className="row wrap gap-2">
              <span className="text-caption tone-muted">
                {t('admin.users.roleWithStatus', {
                  role: t(roleLabel(record.role)),
                  status: t(status.label),
                })}
              </span>
              {/* 003:T105 (DEC-89): a teacher's record links to his «تحويلات المعلمين». */}
              {record.role === 'teacher' ? (
                <TextLink
                  label={t('admin.money.payouts.userLink')}
                  href={payoutsHref}
                  onPress={() => void navigate(payoutsHref)}
                />
              ) : null}
            </span>
          </span>
        }
        {...(actions.length === 0 && lifts.length === 0
          ? {}
          : {
              actions: (
                <span className="row wrap gap-2">
                  {actions.map((kind) => (
                    <Button
                      key={kind}
                      label={t(STANDING_LABEL[kind])}
                      variant={kind === 'reinstate' ? 'primary' : 'secondary'}
                      onPress={() => setOpened({ action: 'standing', kind })}
                    />
                  ))}
                  {lifts.map((kind) => (
                    <Button
                      key={kind}
                      label={t(LIFT_LABEL[kind])}
                      variant="primary"
                      onPress={() => setOpened({ action: 'lift', kind })}
                    />
                  ))}
                </span>
              ),
            })}
      >
        <section className="section">
          <h2 className="group-label">{t('admin.users.detail.profile')}</h2>
          <KeyValue
            items={[
              {
                label: t('admin.users.record.email'),
                value: profile.email === null ? t('admin.common.none') : <bdi>{profile.email}</bdi>,
              },
              {
                label: t('admin.users.detail.joined'),
                value: dayMonthYear(profile.joinedAt, locale, panelTimeZone()),
              },
              { label: t('admin.users.record.deleted'), value: yesNo(profile.deleted) },
              ...(named && record.certificateName !== undefined
                ? [
                    {
                      label: t('admin.users.record.certificateName'),
                      value:
                        record.certificateName === null ? (
                          t('admin.dialogs.certificateName.currentNone')
                        ) : (
                          <UserText>{record.certificateName}</UserText>
                        ),
                    },
                  ]
                : []),
              ...(profile.teacher === undefined
                ? []
                : [
                    {
                      label: t('admin.users.record.bio'),
                      value: <UserText>{profile.teacher.bio}</UserText>,
                    },
                    {
                      label: t('admin.users.record.qualification'),
                      value: <UserText>{profile.teacher.qualification}</UserText>,
                    },
                  ]),
            ]}
          />
          {named ? (
            <span className="self-start">
              <Button
                label={t('admin.dialogs.certificateName.button')}
                variant="secondary"
                onPress={() => setOpened({ action: 'certificateName' })}
              />
            </span>
          ) : null}
        </section>
        {profile.hasPhoto === true ? (
          <PhotoSection
            onView={() => setOpened({ action: 'viewPhoto' })}
            onRemove={() => setOpened({ action: 'removePhoto' })}
          />
        ) : null}
        <section className="section">
          <h2 className="group-label">{t('admin.users.detail.account')}</h2>
          <KeyValue
            items={[
              { label: t('admin.users.columns.role'), value: t(roleLabel(record.role)) },
              {
                label: t('admin.users.detail.gender'),
                value: t(`admin.common.gender.${record.gender}`),
              },
              {
                label: t('admin.users.detail.minor'),
                // Erasure nulled a deleted account's date of birth, so its flag says nothing (PR #137
                // r1, Minor 2): the dash, as `pages/sessions/words.ts:196` reads another page's key.
                value: profile.deleted ? t('admin.payments.dash') : yesNo(record.isMinor),
              },
              ...(record.verificationStatus === null
                ? []
                : [
                    {
                      label: t('admin.users.record.verification'),
                      value: t(VERIFICATION_STATUS[record.verificationStatus]),
                    },
                  ]),
              {
                label: t('admin.users.columns.status'),
                value: <Badge label={t(status.label)} tone={status.tone} />,
              },
            ]}
          />
        </section>
        {teacherHref === undefined ? null : (
          <section className="section">
            <p className="text-callout">{t('admin.users.record.teacherPageNote')}</p>
            <span className="self-start">
              <TextLink
                label={t('admin.users.record.teacherPageLink')}
                href={teacherHref}
                icon={{ name: 'chevron-right' }}
                onPress={() => void navigate(teacherHref)}
              />
            </span>
          </section>
        )}
        {record.tracks === undefined && record.ijazahs === undefined ? null : (
          <TeachingSection tracks={record.tracks ?? []} ijazahs={record.ijazahs ?? []} />
        )}
        <section className="section">
          <h2 className="group-label">{t('admin.users.detail.cancelRequests')}</h2>
          <KeyValue
            items={[
              {
                label: t('admin.users.record.cancellationsTotal'),
                value: String(record.cancellationRequests.total),
              },
              {
                label: t('admin.users.record.cancellationsRecent'),
                value: String(record.cancellationRequests.recent),
              },
            ]}
          />
        </section>
        {record.pendingDeletion === undefined || record.pendingDeletion === null ? null : (
          <PendingDeletionSection
            pending={record.pendingDeletion}
            onCancel={() => setOpened({ action: 'cancelDeletion' })}
          />
        )}
        {record.termsAcceptances === undefined ? null : (
          <TermsAcceptancesSection
            acceptances={record.termsAcceptances}
            notice={record.termsNotice}
          />
        )}
        {record.signInIdentities === undefined ? null : (
          <SignInIdentitiesSection
            identities={record.signInIdentities}
            onRemove={(identity) => setOpened({ action: 'removeIdentity', identity })}
          />
        )}
        {profile.deleted ? null : (
          <SignOutEverywhereSection onSignOut={() => setOpened({ action: 'signOutEverywhere' })} />
        )}
        {record.repeatedAbsences === undefined ? null : (
          <section className="section" aria-label={t('admin.users.record.repeatedAbsences')}>
            <h2 className="group-label">{t('admin.users.record.repeatedAbsences')}</h2>
            {record.repeatedAbsences.length === 0 ? (
              <p className="text-callout tone-muted">
                {t('admin.users.record.noRepeatedAbsences')}
              </p>
            ) : (
              <ul className="stack gap-2">
                {record.repeatedAbsences.map((marked) => {
                  const href = `/sessions?enrollment=${marked.enrollmentId}`;
                  const enrollment = ENROLLMENT_STATUS[marked.status];
                  return (
                    <li key={marked.enrollmentId} className="row wrap gap-2 text-callout">
                      <PartyName party={marked.student} role="student" />
                      <Badge label={t(enrollment.label)} tone={enrollment.tone} />
                      <NoShowMark teacherNoShows={marked.teacherNoShows} repeatedAbsence />
                      <TextLink
                        label={t('admin.users.record.openEnrollment')}
                        href={href}
                        onPress={() => void navigate(href)}
                      />
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        )}
        {record.makeupTimes === undefined ? null : (
          <MakeupTimesSection makeupTimes={record.makeupTimes} />
        )}
        {record.role === null || profile.deleted ? null : (
          <section className="section">
            <span className="self-start">
              <Button
                label={t('admin.dialogs.deleteUser.button')}
                variant="danger"
                icon={{ name: 'trash' }}
                onPress={() => setOpened({ action: 'deleteUser' })}
              />
            </span>
          </section>
        )}
      </Panel>
      {profile.deleted ? null : <PricingCountrySection userId={record.userId} />}
      <ChatBlocksSection kind="user" userId={record.userId} />
      {opened?.action === 'lift' ? (
        <UserLiftDialog
          kind={opened.kind}
          person={{ userId: record.userId, displayName: name }}
          heldUntil={record.enrollmentsSlotHeldUntil}
          days={record.banRestoreWindowDays}
          onLifted={() => void reread()}
          onClose={() => setOpened(null)}
        />
      ) : null}
      {opened?.action === 'removeIdentity' ? (
        <RemoveSignInIdentityDialog
          person={{ userId: record.userId, displayName: name }}
          identity={opened.identity}
          onRemoved={() => void reread()}
          onClose={() => setOpened(null)}
        />
      ) : null}
      {opened?.action === 'signOutEverywhere' ? (
        <SignOutEverywhereDialog
          person={{ userId: record.userId, displayName: name }}
          onSignedOut={() => void reread()}
          onClose={() => setOpened(null)}
        />
      ) : null}
      {opened?.action === 'viewPhoto' ? (
        <ViewPhotoDialog
          person={{ userId: record.userId, displayName: name }}
          onClose={() => setOpened(null)}
        />
      ) : null}
      {opened?.action === 'removePhoto' ? (
        <RemovePhotoDialog
          person={{ userId: record.userId, displayName: name }}
          onRemoved={() => void reread()}
          onClose={() => setOpened(null)}
        />
      ) : null}
      {opened?.action === 'deleteUser' ? (
        <DeleteUserDialog record={record} name={name} onClose={() => setOpened(null)} />
      ) : null}
      {opened?.action === 'certificateName' ? (
        <CertificateNameDialog
          student={{ userId: record.userId, displayName: name }}
          current={record.certificateName ?? null}
          onClose={() => setOpened(null)}
        />
      ) : null}
      {opened?.action === 'cancelDeletion' ? (
        <CancelDeletionDialog
          person={{ userId: record.userId, displayName: name }}
          onCancelled={() => void reread()}
          onClose={() => setOpened(null)}
        />
      ) : null}
      {opened?.action !== 'standing' ? null : (
        <StudentStandingDialog
          kind={opened.kind}
          student={{ studentUserId: record.userId, displayName: name }}
          onClose={() => setOpened(null)}
          onDone={() => {
            setOpened(null);
            void reread();
          }}
        />
      )}
    </>
  );
}

/**
 * R1 T206 (SRS DEC-136): a deletion the person confirmed, pending on the record: what it means, the
 * instant asked and the instant of the erasure, both in the panel's zone.
 */
function PendingDeletionSection({
  pending,
  onCancel,
}: {
  readonly pending: NonNullable<UserRecord['pendingDeletion']>;
  /** R1 T206: opens «إلغاء الحذف». */
  readonly onCancel: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const zone = panelTimeZone();
  const at = (instant: string) =>
    t('admin.users.record.pendingDeletionAt', {
      date: dayMonthYear(instant, locale, zone),
      time: timeOfDay(instant, locale, zone),
    });
  return (
    <section className="section" aria-label={t('admin.users.record.pendingDeletion')}>
      <h2 className="group-label">{t('admin.users.record.pendingDeletion')}</h2>
      <p className="text-caption tone-muted">{t('admin.users.record.pendingDeletionNote')}</p>
      <KeyValue
        items={[
          {
            label: t('admin.users.record.deletionRequestedAt'),
            value: at(pending.requestedAt),
          },
          { label: t('admin.users.record.deletionErasesAt'), value: at(pending.erasesAt) },
        ]}
      />
      <span className="self-start">
        <Button
          label={t('admin.users.record.cancelDeletion.button')}
          variant="secondary"
          onPress={onCancel}
        />
      </span>
    </section>
  );
}

/** A refused action's words: the detail `path`/`code` it names in its own, anything else as the panel says it. */
function refusalWords(
  error: unknown,
  own: Readonly<Record<string, MessageKey>>,
): ReturnType<typeof errorMessageKey> {
  const code = errorCodeOf(error);
  for (const { path, code: detail } of errorDetailsOf(error)) {
    const key = own[`${code ?? ''}:${path}:${detail}`];
    if (key !== undefined) return { key };
  }
  const plain = own[code ?? ''];
  return plain === undefined ? errorMessageKey(error, 'admin.dialogs.submitError') : { key: plain };
}

/**
 * R1 T206, T207: an administrator's action on the record that takes a mandatory reason and answers
 * nothing, as `LiftDialogs` does a lift: what it does, the reason, the key minted when the dialog
 * opens and reused on its retry (a lost answer is never a second action), the refusal said in place;
 * once the server acted, it says so and the caller reads again (`onDone`).
 */
function ReasonDialog({
  title,
  icon = 'rotate-ccw',
  effect,
  reasonLabel,
  confirm,
  done,
  close,
  send,
  own,
  onDone,
  onClose,
}: {
  readonly title: string;
  readonly icon?: IconName;
  readonly effect: string;
  readonly reasonLabel: string;
  readonly confirm: string;
  readonly done: string;
  readonly close: string;
  readonly send: (reason: string, idempotencyKey: string) => Promise<void>;
  /** The refusals said in their own words, by `CODE:path:detail` or `CODE`. */
  readonly own: Readonly<Record<string, MessageKey>>;
  readonly onDone: () => void;
  readonly onClose: () => void;
}) {
  const t = useT();
  const [idempotencyKey] = useState(mintIdempotencyKey);
  const [reason, setReason] = useState('');
  const [failure, setFailure] = useState<ReturnType<typeof errorMessageKey> | undefined>(undefined);
  const action = useMutation({ mutationFn: (trimmed: string) => send(trimmed, idempotencyKey) });
  const trimmed = reason.trim();
  const leading = <IconTile icon={{ name: icon }} tone="primary" />;

  if (action.isSuccess) {
    return (
      <Dialog
        open
        title={title}
        leading={leading}
        actions={[{ label: close, variant: 'secondary', onPress: onClose }]}
      >
        <Banner icon={{ name: 'circle-check' }} tone="success">
          {done}
        </Banner>
      </Dialog>
    );
  }

  return (
    <Dialog
      open
      title={title}
      leading={leading}
      note={t('admin.dialogs.confirm.common.footer')}
      actions={[
        {
          label: t('admin.dialogs.confirm.common.cancel'),
          variant: 'secondary',
          disabled: action.isPending,
          onPress: onClose,
        },
        {
          label: confirm,
          disabled: trimmed === '',
          loading: action.isPending,
          onPress: () => {
            if (trimmed === '') return;
            setFailure(undefined);
            action.mutate(trimmed, {
              onSuccess: onDone,
              onError: (error) => setFailure(refusalWords(error, own)),
            });
          },
        },
      ]}
    >
      <section className="section">
        <h3 className="group-label">{t('admin.dialogs.confirm.common.effectsTitle')}</h3>
        <p className="row row--top gap-2 text-callout">
          <span>{effect}</span>
        </p>
      </section>
      <Field label={reasonLabel}>
        <Input
          value={reason}
          onChangeText={setReason}
          multiline
          placeholder={t('admin.dialogs.confirm.common.reasonPlaceholder')}
        />
      </Field>
      {failure === undefined ? null : (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      )}
    </Dialog>
  );
}

/** R1 T206 (SRS DEC-136; lane B6's Q2): «إلغاء الحذف» on a pending deletion (`users.cancelDeletion`). */
function CancelDeletionDialog({
  person,
  onCancelled,
  onClose,
}: {
  readonly person: { readonly userId: string; readonly displayName: string };
  readonly onCancelled: () => void;
  readonly onClose: () => void;
}) {
  const t = useT();
  const { client } = useAdmin();
  return (
    <ReasonDialog
      title={t('admin.users.record.cancelDeletion.title', { name: person.displayName })}
      effect={t('admin.users.record.cancelDeletion.effect')}
      reasonLabel={t('admin.users.record.cancelDeletion.reasonLabel')}
      confirm={t('admin.users.record.cancelDeletion.confirm')}
      done={t('admin.users.record.cancelDeletion.done')}
      close={t('admin.users.record.cancelDeletion.close')}
      send={(reason, idempotencyKey) =>
        client.api.users.cancelDeletion.mutate({
          targetUserId: person.userId,
          reason,
          idempotencyKey,
        })
      }
      own={{ 'CONFLICT:deletion:not_pending': 'admin.users.record.cancelDeletion.notPending' }}
      onDone={onCancelled}
      onClose={onClose}
    />
  );
}

/** R1 T207: a provider's name in the panel's language. */
const PROVIDER: Readonly<Record<'google' | 'apple', MessageKey>> = {
  google: 'admin.users.record.signInIdentities.provider.google',
  apple: 'admin.users.record.signInIdentities.provider.apple',
};

type SignInIdentity = NonNullable<UserRecord['signInIdentities']>[number];

/**
 * R1 T207 (SRS DEC-138; the owner's Q4 of 2026-12-13): each linked sign-in on the person's record,
 * its provider and the instant it was linked in the panel's zone, oldest first as the server answers
 * them, each with «إزالة»; none, said so. Which one may go is the server's: the last way to sign in
 * is refused there.
 */
function SignInIdentitiesSection({
  identities,
  onRemove,
}: {
  readonly identities: readonly SignInIdentity[];
  readonly onRemove: (identity: SignInIdentity) => void;
}) {
  const t = useT();
  const locale = useLocale();
  const zone = panelTimeZone();
  const title = t('admin.users.record.signInIdentities.title');
  return (
    <section className="section" aria-label={title}>
      <h2 className="group-label">{title}</h2>
      <p className="text-caption tone-muted">{t('admin.users.record.signInIdentities.note')}</p>
      {identities.length === 0 ? (
        <p className="text-callout tone-muted">{t('admin.users.record.signInIdentities.none')}</p>
      ) : (
        <ul className="stack gap-2">
          {identities.map((identity) => {
            const provider = t(PROVIDER[identity.provider]);
            return (
              <li key={identity.identityId} className="row wrap gap-2 text-callout">
                <span>{provider}</span>
                <span className="text-caption tone-muted">
                  {t('admin.users.record.signInIdentities.linkedAt', {
                    date: dayMonthYear(identity.linkedAt, locale, zone),
                    time: timeOfDay(identity.linkedAt, locale, zone),
                  })}
                </span>
                <Button
                  label={t('admin.users.record.signInIdentities.remove')}
                  accessibilityLabel={t('admin.users.record.signInIdentities.removeA11y', {
                    provider,
                  })}
                  variant="secondary"
                  onPress={() => onRemove(identity)}
                />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/** R1 T207: «إزالة» on a linked sign-in (`users.removeSignInIdentity`). */
function RemoveSignInIdentityDialog({
  person,
  identity,
  onRemoved,
  onClose,
}: {
  readonly person: { readonly userId: string; readonly displayName: string };
  readonly identity: SignInIdentity;
  readonly onRemoved: () => void;
  readonly onClose: () => void;
}) {
  const t = useT();
  const { client } = useAdmin();
  const provider = t(PROVIDER[identity.provider]);
  return (
    <ReasonDialog
      title={t('admin.users.record.signInIdentities.dialogTitle', {
        provider,
        name: person.displayName,
      })}
      effect={t('admin.users.record.signInIdentities.effect')}
      reasonLabel={t('admin.users.record.signInIdentities.reasonLabel')}
      confirm={t('admin.users.record.signInIdentities.confirm')}
      done={t('admin.users.record.signInIdentities.done')}
      close={t('admin.users.record.signInIdentities.close')}
      send={(reason, idempotencyKey) =>
        client.api.users.removeSignInIdentity.mutate({
          targetUserId: person.userId,
          identityId: identity.identityId,
          reason,
          idempotencyKey,
        })
      }
      own={{
        'CONFLICT:identityId:only_sign_in_method': 'admin.users.record.signInIdentities.onlyMethod',
        NOT_FOUND: 'admin.users.record.signInIdentities.notFound',
      }}
      onDone={onRemoved}
      onClose={onClose}
    />
  );
}

/**
 * 002:T285 (SRS FR-ADMIN-23, DEC-190; the owner, 2026-12-24): «تسجيل الخروج من كل الأجهزة» on any account
 * that is not deleted, with whom it is for: a person whose sign-in another device refused and who has
 * no password to reset, or whose device is lost.
 */
function SignOutEverywhereSection({ onSignOut }: { readonly onSignOut: () => void }) {
  const t = useT();
  const title = t('admin.users.record.signOutEverywhere.title');
  return (
    <section className="section" aria-label={title}>
      <h2 className="group-label">{title}</h2>
      <p className="text-caption tone-muted">{t('admin.users.record.signOutEverywhere.note')}</p>
      <span className="self-start">
        <Button
          label={t('admin.users.record.signOutEverywhere.button')}
          variant="secondary"
          icon={{ name: 'log-out' }}
          onPress={onSignOut}
        />
      </span>
    </section>
  );
}

/** 002:T285: its dialog (`users.signOutEverywhere`). */
function SignOutEverywhereDialog({
  person,
  onSignedOut,
  onClose,
}: {
  readonly person: { readonly userId: string; readonly displayName: string };
  readonly onSignedOut: () => void;
  readonly onClose: () => void;
}) {
  const t = useT();
  const { client } = useAdmin();
  return (
    <ReasonDialog
      title={t('admin.users.record.signOutEverywhere.dialogTitle', { name: person.displayName })}
      icon="log-out"
      effect={t('admin.users.record.signOutEverywhere.effect')}
      reasonLabel={t('admin.users.record.signOutEverywhere.reasonLabel')}
      confirm={t('admin.users.record.signOutEverywhere.confirm')}
      done={t('admin.users.record.signOutEverywhere.done')}
      close={t('admin.users.record.signOutEverywhere.close')}
      send={(reason, idempotencyKey) =>
        client.api.users.signOutEverywhere.mutate({
          targetUserId: person.userId,
          reason,
          idempotencyKey,
        })
      }
      own={{ NOT_FOUND: 'admin.users.record.signOutEverywhere.notFound' }}
      onDone={onSignedOut}
      onClose={onClose}
    />
  );
}

/** L3-2: that the account has a photo, with «عرض» and «إزالة»; the photo itself is not drawn. */
function PhotoSection({
  onView,
  onRemove,
}: {
  readonly onView: () => void;
  readonly onRemove: () => void;
}) {
  const t = useT();
  const title = t('admin.users.record.photo.title');
  return (
    <section className="section" aria-label={title}>
      <h2 className="group-label">{title}</h2>
      <p className="text-caption tone-muted">{t('admin.users.record.photo.note')}</p>
      <span className="row wrap gap-2">
        <Button
          label={t('admin.users.record.photo.view.button')}
          accessibilityLabel={t('admin.users.record.photo.view.a11y')}
          variant="secondary"
          icon={{ name: 'eye' }}
          onPress={onView}
        />
        <Button
          label={t('admin.users.record.photo.remove.button')}
          accessibilityLabel={t('admin.users.record.photo.remove.a11y')}
          variant="secondary"
          icon={{ name: 'trash' }}
          onPress={onRemove}
        />
      </span>
    </section>
  );
}

/** L3-2: the refusals both acts on a photo say in their own words. */
const PHOTO_REFUSALS: Readonly<Record<string, MessageKey>> = {
  'CONFLICT:photo:no_photo': 'admin.users.record.photo.none',
  NOT_FOUND: 'admin.users.record.photo.notFound',
};

/** L3-2: «عرض» (`users.photoLink`): the link opens in its own tab, as a held file's does, and is not kept. */
function ViewPhotoDialog({
  person,
  onClose,
}: {
  readonly person: { readonly userId: string; readonly displayName: string };
  readonly onClose: () => void;
}) {
  const t = useT();
  const { client } = useAdmin();
  return (
    <ReasonDialog
      title={t('admin.users.record.photo.view.title', { name: person.displayName })}
      icon="eye"
      effect={t('admin.users.record.photo.view.effect')}
      reasonLabel={t('admin.users.record.photo.view.reasonLabel')}
      confirm={t('admin.users.record.photo.view.confirm')}
      done={t('admin.users.record.photo.view.done')}
      close={t('admin.users.record.photo.close')}
      send={async (reason) => {
        const { url } = await client.api.users.photoLink.mutate({
          targetUserId: person.userId,
          reason,
        });
        window.open(url, '_blank', 'noopener,noreferrer');
      }}
      own={PHOTO_REFUSALS}
      onDone={() => undefined}
      onClose={onClose}
    />
  );
}

/** L3-2: «إزالة» (`users.removePhoto`). */
function RemovePhotoDialog({
  person,
  onRemoved,
  onClose,
}: {
  readonly person: { readonly userId: string; readonly displayName: string };
  readonly onRemoved: () => void;
  readonly onClose: () => void;
}) {
  const t = useT();
  const { client } = useAdmin();
  return (
    <ReasonDialog
      title={t('admin.users.record.photo.remove.title', { name: person.displayName })}
      icon="trash"
      effect={t('admin.users.record.photo.remove.effect')}
      reasonLabel={t('admin.users.record.photo.remove.reasonLabel')}
      confirm={t('admin.users.record.photo.remove.confirm')}
      done={t('admin.users.record.photo.remove.done')}
      close={t('admin.users.record.photo.close')}
      send={(reason, idempotencyKey) =>
        client.api.users.removePhoto.mutate({
          targetUserId: person.userId,
          reason,
          idempotencyKey,
        })
      }
      own={PHOTO_REFUSALS}
      onDone={onRemoved}
      onClose={onClose}
    />
  );
}

/**
 * R1 T205 (SRS DEC-135, DEC-143; the owner's «موافق» on T205 Q2 (a)): each Terms acceptance on the
 * person's record, its version and its instant in the panel's zone, newest first as the server
 * answers them; none, said so. R1 T205 as amended (the reviewer's refinements (2)): above them, when
 * the Terms notice was mailed and for which version, or that none was.
 */
function TermsAcceptancesSection({
  acceptances,
  notice,
}: {
  readonly acceptances: NonNullable<UserRecord['termsAcceptances']>;
  /** R1 T205 as amended: the Terms notice last mailed; null for none, undefined when not answered. */
  readonly notice: UserRecord['termsNotice'];
}) {
  const t = useT();
  const locale = useLocale();
  const zone = panelTimeZone();
  return (
    <section className="section" aria-label={t('admin.users.record.termsAcceptances')}>
      <h2 className="group-label">{t('admin.users.record.termsAcceptances')}</h2>
      <p className="text-caption tone-muted">{t('admin.users.record.termsAcceptancesNote')}</p>
      {notice === undefined ? null : (
        <p className="text-callout">
          {notice === null
            ? t('admin.users.record.termsNoticeNone')
            : t('admin.users.record.termsNoticeMailed', {
                version: notice.version,
                date: dayMonthYear(notice.mailedAt, locale, zone),
                time: timeOfDay(notice.mailedAt, locale, zone),
              })}
        </p>
      )}
      {acceptances.length === 0 ? (
        <p className="text-callout tone-muted">{t('admin.users.record.noTermsAcceptances')}</p>
      ) : (
        <ul className="stack gap-2">
          {acceptances.map(({ version, acceptedAt }) => (
            <li key={`${version} ${acceptedAt}`} className="row wrap gap-2 text-callout">
              <span>{t('admin.users.record.termsVersion', { version })}</span>
              <span className="text-caption tone-muted">
                {t('admin.users.record.termsAcceptedAt', {
                  date: dayMonthYear(acceptedAt, locale, zone),
                  time: timeOfDay(acceptedAt, locale, zone),
                })}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

/** R3, item 4: each track by its name, as the application's detail names it. */
const TRACK_TEXT: Readonly<Record<NonNullable<UserRecord['tracks']>[number], MessageKey>> = {
  ijazah_track: 'admin.applications.detail.track.ijazahTrack',
  recitation: 'admin.applications.detail.track.recitation',
};

/** R3, item 4: an ijazah's status, in the words and tones the credentials' pages use. */
const IJAZAH_STATUS: Readonly<
  Record<
    NonNullable<UserRecord['ijazahs']>[number]['status'],
    { readonly label: MessageKey; readonly tone: 'warning' | 'success' | 'danger' }
  >
> = {
  pending: { label: 'admin.status.credential.inReview', tone: 'warning' },
  needs_document: { label: 'admin.status.credential.anotherFileNeeded', tone: 'warning' },
  approved: { label: 'admin.status.credential.verified', tone: 'success' },
  rejected: { label: 'admin.status.credential.rejected', tone: 'danger' },
};

/**
 * R3 integration, the owner's «Approve all six» item 4 (002:T209, 003:T135): a teacher's tracks
 * shown, with what decides them, and each ijazah oldest first by its riwaya of the list with its
 * status; an old row not linked says its riwaya is not set yet.
 */
function TeachingSection({
  tracks,
  ijazahs,
}: {
  readonly tracks: NonNullable<UserRecord['tracks']>;
  readonly ijazahs: NonNullable<UserRecord['ijazahs']>;
}) {
  const t = useT();
  const locale = useLocale();
  return (
    <section className="section" aria-label={t('admin.users.record.teaching')}>
      <h2 className="group-label">{t('admin.users.record.teaching')}</h2>
      {tracks.length === 0 ? (
        <p className="text-callout tone-muted">{t('admin.users.record.noTracks')}</p>
      ) : (
        <div className="row wrap gap-2">
          {tracks.map((track) => (
            <Badge key={track} label={t(TRACK_TEXT[track])} tone="accent" />
          ))}
        </div>
      )}
      <p className="text-caption tone-muted">{t('admin.users.record.tracksNote')}</p>
      {ijazahs.length === 0 ? (
        <p className="text-callout tone-muted">{t('admin.users.record.noIjazahs')}</p>
      ) : (
        <ul className="stack gap-2">
          {ijazahs.map(({ credentialId, riwaya, status }) => {
            const shown = IJAZAH_STATUS[status];
            return (
              <li key={credentialId} className="row wrap gap-2 text-callout">
                <span>
                  {riwaya === undefined
                    ? t('admin.users.record.ijazahUnlisted')
                    : t('admin.payments.detail.packageName.riwaya', {
                        riwaya: locale === 'ar' ? riwaya.nameAr : riwaya.nameEn,
                      })}
                </span>
                <Badge label={t(shown.label)} tone={shown.tone} />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/**
 * 003:T134 (SRS DEC-111, Q-9 (a); the owner's Q-p-3 (a)): a teacher's make-up times against
 * `makeup_times_minimum`, and the remedies of his sessions that fell back to the proposal since
 * `since`, each linking to its enrollment on `/sessions`. The count is the server's `total`, every
 * fallback since `since`; the list may be shorter (a list page).
 */
function MakeupTimesSection({
  makeupTimes,
}: {
  readonly makeupTimes: NonNullable<UserRecord['makeupTimes']>;
}) {
  const t = useT();
  const locale = useLocale();
  const navigate = useNavigate();
  const zone = panelTimeZone();
  const { kept, minimum, fallbacks } = makeupTimes;
  return (
    <section className="section" aria-label={t('admin.users.record.makeupTimes')}>
      <h2 className="group-label">{t('admin.users.record.makeupTimes')}</h2>
      <KeyValue
        items={[
          {
            label: t('admin.users.record.makeupTimesKept'),
            value: t('admin.users.record.makeupTimesKeptValue', { kept, minimum }),
          },
          {
            label: t('admin.users.record.makeupFallbacks', {
              since: dayMonthYear(fallbacks.since, locale, zone),
            }),
            value: String(fallbacks.total),
          },
        ]}
      />
      <p className="text-caption tone-muted">{t('admin.users.record.makeupFallbacksNote')}</p>
      {fallbacks.items.length === 0 ? (
        <p className="text-callout tone-muted">{t('admin.users.record.noMakeupFallbacks')}</p>
      ) : (
        <ul className="stack gap-2">
          {fallbacks.items.map((fallback) => {
            const href = `/sessions?enrollment=${fallback.enrollmentId}`;
            return (
              <li key={fallback.remedyId} className="row wrap gap-2 text-callout">
                <span>{t(REMEDY_FALLBACK[fallback.reason])}</span>
                <span className="text-caption tone-muted">
                  {t('admin.sessions.remedy.offeredAt', {
                    when: dayMonthYear(fallback.offeredAt, locale, zone),
                  })}
                </span>
                <TextLink
                  label={t('admin.users.record.makeupFallbackLink')}
                  href={href}
                  onPress={() => void navigate(href)}
                />
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
