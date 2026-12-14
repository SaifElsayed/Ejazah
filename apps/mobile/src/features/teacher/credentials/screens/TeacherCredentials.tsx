// T059 (FR-153, FR-ISNAD-1, FR-ISNAD-5, ADR 0017 D1): «إجازاتي». One card per credential, oldest
// first, as `teacher.credentials.list` answers them; a credential waiting on a document opens its
// request; «إضافة مادة» adds a subject (FR-PROFILE-11). Dates are in the account's zone.
// 002:T209 (FR-153 as amended): each ijazah named by its riwaya; «إضافة إجازة» once the cap is read
// and only while the held ijazahs are under it (`teacher_ijazahs_max`; hidden at it).
// 002:T209 (the owner's «Approve all six», 1): «مساراتك» under the ijazahs, from the profile's read
// (`teacher.profile.get`'s `tracks`, through the profile editor's own hook).
import { router } from 'expo-router';
import * as Linking from 'expo-linking';
import { useState } from 'react';

import { Banner, Button, NavHeader, Skeleton } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { useFormatters } from '../../../../lib/formatters';
import { StackScreen } from '../../../shared/screen';
import { NotLoaded, OfflineNotice } from '../../../shared/states';
import { useTeacherProfile } from '../../profile/api';
import { useCredentialActions, useCredentials, useRiwayat } from '../api';
import { CredentialCard } from '../components/CredentialCard';
import { TeacherTracks } from '../components/TeacherTracks';
import { canAddIjazah, heldIjazahs } from '../ijazahs';

/** An instant as the credentials date it: the full date in the account's zone. */
export function useCredentialDate(): (instant: string) => string {
  const me = useMe();
  const format = useFormatters();
  return (instant) => format.fullDate(instant, me.data?.timezone ?? 'UTC');
}

export function TeacherCredentials() {
  const t = useT();
  const credentials = useCredentials();
  const riwayat = useRiwayat();
  const profile = useTeacherProfile();
  const actions = useCredentialActions();
  const dated = useCredentialDate();
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const ijazahsMax = riwayat.data?.ijazahsMax;
  const addable =
    credentials.data !== undefined &&
    ijazahsMax !== undefined &&
    canAddIjazah(heldIjazahs(credentials.data), ijazahsMax);

  async function openFile(credentialId: string): Promise<void> {
    setFailure(null);
    try {
      const { url } = await actions.documentLink(credentialId);
      await Linking.openURL(url);
    } catch (caught: unknown) {
      setFailure(genericErrorKey(caught, 'common.state.actionError'));
    }
  }

  return (
    <StackScreen
      header={
        <NavHeader
          title={t('teacher.credentials.title')}
          back={{ kind: 'back', onPress: () => router.back() }}
        />
      }
    >
      {credentials.data === undefined ? (
        <NotLoaded
          failed={credentials.isError}
          error={credentials.error}
          onRetry={() => void credentials.refetch()}
          loading={<Skeleton shape="block" />}
        />
      ) : (
        <>
          <OfflineNotice onRetry={() => void credentials.refetch()} />
          {credentials.data.map((credential) => (
            <CredentialCard
              key={credential.credentialId}
              credential={credential}
              dated={dated}
              onOpenRequest={() =>
                router.push({
                  pathname: '/(teacher)/credentials/[id]',
                  params: { id: credential.credentialId },
                })
              }
              onOpenFile={() => void openFile(credential.credentialId)}
            />
          ))}
          <TeacherTracks tracks={profile.data?.tracks} />
          {failure !== null ? (
            <Banner icon={{ name: 'alert-circle' }} tone="danger">
              {t(failure.key, failure.values)}
            </Banner>
          ) : null}
          {addable ? (
            <Button
              label={t('teacher.credentials.addIjazah')}
              variant="add"
              icon={{ name: 'plus' }}
              layout="block"
              onPress={() => router.push('/(teacher)/credentials/add')}
            />
          ) : null}
        </>
      )}
    </StackScreen>
  );
}
