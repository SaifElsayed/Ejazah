// T158 (FR-PROFILE-1, FR-310): the teacher's public profile (ProfileEditor), at `(teacher)/profile`,
// opened by the account tab's «الملف العام». «الاسم الظاهر» is saved by «حفظ» through
// `account.updateProfile`, refused here as the contract refuses it; an unchanged name saves nothing.
//
// T023 (FR-310, FR-PROFILE-1, FR-PROFILE-7, FR-GENDER-5, R-GENDER-6; screens.md §12): the profile
// `teacher.profile.get` answers. The avatar with «تغيير الصورة»: a photo of the gallery or the
// camera (T193, `ProfilePhoto`), uploaded at once (`POST /uploads/photos`).
// «نبذة» and «نوع المؤهل» are saved by «حفظ» through `teacher.profile.update`, only when one of
// them changed; a bio over BIO_MAX_LENGTH characters or an empty qualification keeps «حفظ»
// disabled, the bio's bound said under it (and the qualification's: deep review 3, L7-11). The gender is shown locked with «للتغيير تواصل مع
// الدعم.», and no input of it exists. The board's subjects are not in the contract, so they are left
// out (the owner's rule); `published` is not drawn here.
//
// 002:T248 (frame te69; the owner's round 1, 19): «سنوات التدريس», optional, a whole number the
// contract bounds; sent only when it changed, and `null` clears it. 002:T246: «مساراتك» under it, read
// only, the ijazah track beside the riwaya of each approved ijazah.
import {
  BIO_MAX_LENGTH,
  displayName as displayNameSchema,
  QUALIFICATION_MAX_LENGTH,
  teacherProfileUpdateInput,
  YEARS_TEACHING_MAX,
  yearsTeaching,
} from '@ijazah/contracts';
import { useState } from 'react';

import {
  ActionBar,
  Banner,
  Button,
  Field,
  Input,
  NavHeader,
  Skeleton,
} from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { initialsOf, ProfilePhoto } from '../../../shared/account';
import { StackScreen } from '../../../shared/screen';
import { NotLoaded } from '../../../shared/states';
import { useCredentials } from '../../credentials/api';
import { TeacherTracks } from '../../credentials/components/TeacherTracks';
import { useIjazahName } from '../../credentials/ijazahs';
import { useProfileActions, useTeacherProfile } from '../api';
import { leaveToAccount } from '../navigation';

const YEARS_TEACHING_MIN = 0;

/** The years typed, in either language's digits: null for an empty field, undefined out of bounds. */
function yearsOf(typed: string): number | null | undefined {
  const digits = typed.trim().replace(/[٠-٩]/g, (digit) => String(digit.charCodeAt(0) - 0x0660));
  if (digits === '') return null;
  if (!/^\d+$/.test(digits)) return undefined;
  const parsed = yearsTeaching.safeParse(Number(digits));
  return parsed.success ? parsed.data : undefined;
}

export function ProfileEditor() {
  const t = useT();
  const profile = useTeacherProfile();
  const actions = useProfileActions();
  const credentials = useCredentials();
  const nameOf = useIjazahName();
  const approved = (credentials.data ?? [])
    .filter(({ status }) => status === 'approved')
    .map(nameOf)
    .flatMap(({ name: riwaya, byRiwaya }) => (byRiwaya ? [riwaya] : []))
    .join(t('teacher.credentials.chainNamesSeparator'));
  const [name, setName] = useState<string | null>(null);
  const [bio, setBio] = useState<string | null>(null);
  const [qualification, setQualification] = useState<string | null>(null);
  const [years, setYears] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const current = profile.data;
  const typedName = name ?? current?.displayName ?? '';
  const typedBio = bio ?? current?.bio ?? '';
  const typedQualification = qualification ?? current?.qualificationSummary ?? '';
  const description = teacherProfileUpdateInput.safeParse({
    bio: typedBio,
    qualificationSummary: typedQualification,
  });
  const typedYears = years ?? String(current?.yearsTeaching ?? '');
  const nextYears = yearsOf(typedYears);
  const valid =
    displayNameSchema.safeParse(typedName).success &&
    description.success &&
    nextYears !== undefined;
  const bioTooLong = typedBio.trim().length > BIO_MAX_LENGTH;
  const qualificationTooLong = typedQualification.trim().length > QUALIFICATION_MAX_LENGTH;

  async function save(): Promise<void> {
    if (current === undefined || !description.success || nextYears === undefined) return;
    const nextName = typedName.trim();
    const next = description.data;
    const writes: Promise<void>[] = [];
    if (nextName !== current.displayName) writes.push(actions.rename(nextName));
    const yearsChanged = nextYears !== (current.yearsTeaching ?? null);
    if (
      next.bio !== current.bio ||
      next.qualificationSummary !== current.qualificationSummary ||
      yearsChanged
    ) {
      writes.push(
        actions.describe({ ...next, ...(yearsChanged ? { yearsTeaching: nextYears } : {}) }),
      );
    }
    if (writes.length === 0) {
      leaveToAccount();
      return;
    }
    setFailure(null);
    setSaving(true);
    try {
      await Promise.all(writes);
      leaveToAccount();
    } catch (caught: unknown) {
      setFailure(genericErrorKey(caught, 'common.state.actionError'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <StackScreen
      header={
        <NavHeader
          title={t('teacher.profile.title')}
          back={{ kind: 'back', onPress: leaveToAccount }}
        />
      }
      footer={
        <ActionBar>
          <Button
            label={t('common.action.save')}
            layout="block"
            loading={saving}
            disabled={current === undefined || !valid || saving || uploading}
            onPress={() => void save()}
          />
        </ActionBar>
      }
    >
      {current === undefined ? (
        <NotLoaded
          failed={profile.isError}
          error={profile.error}
          onRetry={() => void profile.refetch()}
          loading={<Skeleton shape="block" />}
        />
      ) : (
        <>
          {failure !== null ? (
            <Banner icon={{ name: 'alert-circle' }} tone="danger">
              {t(failure.key, failure.values)}
            </Banner>
          ) : null}
          <ProfilePhoto
            label={t('teacher.profile.changePhoto')}
            initials={initialsOf(typedName === '' ? current.displayName : typedName)}
            imageUri={current.photoUrl}
            upload={(photo) => actions.uploadPhoto(photo)}
            refresh={() => void profile.refetch()}
            remove={() => actions.removePhoto()}
            uploading={uploading}
            onUploading={setUploading}
            onFailure={setFailure}
          />
          <Field label={t('teacher.profile.displayName')}>
            <Input value={typedName} onChangeText={setName} />
          </Field>
          <Field label={t('teacher.profile.gender')} hint={t('teacher.profile.genderHint')}>
            <Input
              value={t(
                current.gender === 'female' ? 'account.genders.female' : 'account.genders.male',
              )}
              onChangeText={noop}
              disabled
            />
          </Field>
          <Field
            label={t('teacher.profile.bio')}
            {...(bioTooLong
              ? { error: t('teacher.profile.bioTooLong', { max: BIO_MAX_LENGTH }) }
              : {})}
          >
            <Input value={typedBio} onChangeText={setBio} multiline />
          </Field>
          <Field
            label={t('teacher.profile.qualificationType')}
            {...(qualificationTooLong
              ? {
                  error: t('teacher.profile.qualificationTooLong', {
                    max: QUALIFICATION_MAX_LENGTH,
                  }),
                }
              : {})}
          >
            <Input value={typedQualification} onChangeText={setQualification} multiline />
          </Field>
          <Field
            label={t('teacher.profile.yearsTeaching')}
            {...(nextYears === undefined
              ? {
                  error: t('teacher.profile.yearsTeachingRange', {
                    min: YEARS_TEACHING_MIN,
                    max: YEARS_TEACHING_MAX,
                  }),
                }
              : {})}
          >
            <Input value={typedYears} onChangeText={setYears} keyboard="numeric" />
          </Field>
          <TeacherTracks
            tracks={current.tracks}
            values={approved === '' ? {} : { ijazah_track: approved }}
          />
        </>
      )}
    </StackScreen>
  );
}

/** A locked field takes no text. */
function noop(): void {}
