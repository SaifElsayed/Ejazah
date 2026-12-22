// 002:T240 (diff E G8; the owner's «موافق عالكل» of 2026-12-22): the page a row of «إجازاتي» opens. One
// waiting on another file is the reviewer's request (`CredentialNeedsDocument`); any other is what its
// card showed on the list: the status, the tariq and the day, the chain, and the PDF, which opens by a
// signed link once approved.
import { router, useLocalSearchParams } from 'expo-router';
import * as Linking from 'expo-linking';
import { useState } from 'react';

import { Banner, NavHeader, Skeleton } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { StackScreen } from '../../../shared/screen';
import { NotLoaded } from '../../../shared/states';
import { useCredentialActions, useCredentials } from '../api';
import { CredentialCard } from '../components/CredentialCard';
import { useCredentialDate } from '../date';
import { CredentialNeedsDocument } from './CredentialNeedsDocument';

export function Credential() {
  const t = useT();
  const { id } = useLocalSearchParams<{ id: string }>();
  const credentials = useCredentials();
  const actions = useCredentialActions();
  const dated = useCredentialDate();
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const credential = credentials.data?.find(({ credentialId }) => credentialId === id);
  if (credential?.status === 'needs_document') {
    return <CredentialNeedsDocument credential={credential} />;
  }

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
      {credential === undefined ? (
        <NotLoaded
          // T154: a list that was read and does not hold the id (an old link) is said too.
          failed={credentials.isError || (credentials.isSuccess && !credentials.isFetching)}
          error={credentials.error}
          onRetry={() => void credentials.refetch()}
          loading={<Skeleton shape="block" />}
        />
      ) : (
        <>
          <CredentialCard
            credential={credential}
            dated={dated}
            onOpenFile={() => void openFile(credential.credentialId)}
          />
          {failure !== null ? (
            <Banner icon={{ name: 'alert-circle' }} tone="danger">
              {t(failure.key, failure.values)}
            </Banner>
          ) : null}
        </>
      )}
    </StackScreen>
  );
}
