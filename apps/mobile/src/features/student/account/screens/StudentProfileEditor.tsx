// T084 (FR-AUTH-8, FR-PROFILE-1, R-GENDER-6; decision 46): the student's profile editor
// (StudentProfileEditor), at `(student)/account/profile`. The avatar with «تغيير الصورة»: a photo
// of the gallery or the camera (T193, `ProfilePhoto`), uploaded at once (`POST /uploads/photos`).
// «الاسم الظاهر» is saved by «حفظ» through `account.updateProfile`, refused here as the contract
// refuses it; an unchanged name saves nothing. The date of birth and the gender are
// shown locked with «للتغيير تواصل مع الدعم.», and no input of either exists. The board's name hint
// speaks of the certificate name at the first ijazah request, a later phase, so it is left out
// (R-HONEST; the key stays in the catalogue).
// R2 T210 (SRS DEC-134; frame «الملف الشخصي»; the design notes' item 28): the editor holds the photo
// and the name, «يراه معلموك.» under it; the date of birth and the gender moved to «إعدادات الحساب».
import { displayName as displayNameSchema } from '@ijazah/contracts';
import { useState } from 'react';

import { ActionBar, Banner, Button, Field, Input, NavHeader } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { AccountLoading, initialsOf, ProfilePhoto } from '../../../shared/account';
import { StackScreen } from '../../../shared/screen';
import { NotLoaded } from '../../../shared/states';
import { useProfileActions } from '../api';
import { leaveToAccount } from '../navigation';

export function StudentProfileEditor() {
  const t = useT();
  const me = useMe();
  const actions = useProfileActions();
  const [name, setName] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const account = me.data;
  const typed = name ?? account?.displayName ?? '';
  const valid = displayNameSchema.safeParse(typed).success;

  async function save(): Promise<void> {
    const next = typed.trim();
    if (next === account?.displayName) {
      leaveToAccount();
      return;
    }
    setFailure(null);
    setSaving(true);
    try {
      await actions.rename(next);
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
          title={t('student.profile.title')}
          back={{ kind: 'back', onPress: leaveToAccount }}
        />
      }
      footer={
        <ActionBar>
          <Button
            label={t('student.profile.save')}
            layout="block"
            loading={saving}
            disabled={account === undefined || !valid || saving || uploading}
            onPress={() => void save()}
          />
        </ActionBar>
      }
    >
      {account === undefined ? (
        <NotLoaded
          failed={me.isError}
          error={me.error}
          onRetry={() => void me.refetch()}
          loading={<AccountLoading />}
        />
      ) : (
        <>
          {failure !== null ? (
            <Banner icon={{ name: 'alert-circle' }} tone="danger">
              {t(failure.key, failure.values)}
            </Banner>
          ) : null}
          <ProfilePhoto
            beside
            label={t('student.profile.changePhoto')}
            initials={initialsOf(typed === '' ? account.displayName : typed)}
            imageUri={account.photoUrl}
            upload={(photo) => actions.uploadPhoto(photo)}
            refresh={() => void me.refetch()}
            remove={() => actions.removePhoto()}
            uploading={uploading}
            onUploading={setUploading}
            onFailure={setFailure}
          />
          <Field label={t('student.profile.name')} hint={t('student.profile.nameSeen')}>
            <Input value={typed} onChangeText={setName} />
          </Field>
        </>
      )}
    </StackScreen>
  );
}
