// T059 (FR-153, FR-ISNAD-1, FR-ISNAD-5, ADR 0017 D1): «إجازاتي», the credentials oldest first, as
// `teacher.credentials.list` answers them. Dates are in the account's zone.
// 002:T209 (FR-153 as amended): each ijazah named by its riwaya; the add action once the cap is read
// and only while the held ijazahs are under it (`teacher_ijazahs_max`; hidden at it).
// 002:T209 (the owner's «Approve all six», 1): «مساراتك» under the ijazahs, from the profile's read
// (`teacher.profile.get`'s `tracks`, through the profile editor's own hook).
// 002:T240 (diff E G8; frames te66, te67): one list of rows, each opening its ijazah's page
// (`Credential`) with the chain and the PDF; the tracks «متاح»; «إجازة» floating at the bottom end.
import { router } from 'expo-router';
import { View } from 'react-native';

import { Fab, List, NavHeader, Skeleton } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { openPage } from '../../../../lib/navigate';
import { StackScreen } from '../../../shared/screen';
import { NotLoaded, OfflineNotice } from '../../../shared/states';
import { useTeacherProfile } from '../../profile/api';
import { useCredentials, useRiwayat } from '../api';
import { CredentialRow } from '../components/CredentialRow';
import { TeacherTracks } from '../components/TeacherTracks';
import { useCredentialDate } from '../date';
import { canAddIjazah, heldIjazahs } from '../ijazahs';

export function TeacherCredentials() {
  const t = useT();
  const credentials = useCredentials();
  const riwayat = useRiwayat();
  const profile = useTeacherProfile();
  const dated = useCredentialDate();
  const ijazahsMax = riwayat.data?.ijazahsMax;
  const addable =
    credentials.data !== undefined &&
    ijazahsMax !== undefined &&
    canAddIjazah(heldIjazahs(credentials.data), ijazahsMax);
  const available = t('teacher.credentials.trackAvailable');

  return (
    <View style={{ flex: 1 }}>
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
            {credentials.data.length === 0 ? null : (
              <List>
                {credentials.data.map((credential) => (
                  <CredentialRow
                    key={credential.credentialId}
                    credential={credential}
                    dated={dated}
                    onPress={() =>
                      openPage({
                        pathname: '/(teacher)/credentials/[id]',
                        params: { id: credential.credentialId },
                      })
                    }
                  />
                ))}
              </List>
            )}
            <TeacherTracks
              tracks={profile.data?.tracks}
              values={{ ijazah_track: available, recitation: available }}
            />
            {/* The last row scrolls clear of the floating button. */}
            {addable ? <View style={{ height: tokens.size.button }} /> : null}
          </>
        )}
      </StackScreen>
      {addable ? (
        <Fab
          label={t('teacher.credentials.fab')}
          onPress={() => openPage('/(teacher)/credentials/add')}
        />
      ) : null}
    </View>
  );
}
