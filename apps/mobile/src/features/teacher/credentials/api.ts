// T059 (FR-153, FR-ISNAD-5): the `teacher.credentials` procedures of T057 as the screens call them.
// The list is one query, read by the credentials page, the account tab's badge and the
// application's request for a document; a change sends its call and reads the list again.
// 002:T209: the riwayat list and the cap (`teacher.credentials.riwayat`, which an applicant may read
// too), and an ijazah added by its riwaya.
import type { CredentialSummary, CredentialsRiwayatOutput } from '@ijazah/contracts';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';

import { useApi } from '../../../lib/api';

export const CREDENTIALS_QUERY_KEY = ['teacher', 'credentials'] as const;
export const RIWAYAT_QUERY_KEY = ['teacher', 'credentials', 'riwayat'] as const;

export function useCredentials() {
  const { client } = useApi();
  return useQuery<CredentialSummary[]>({
    queryKey: CREDENTIALS_QUERY_KEY,
    queryFn: () => client.api.teacher.credentials.list.query(),
  });
}

/** 002:T209: the seeded riwayat, in the list's order, and `teacher_ijazahs_max`. */
export function useRiwayat() {
  const { client } = useApi();
  return useQuery<CredentialsRiwayatOutput>({
    queryKey: RIWAYAT_QUERY_KEY,
    queryFn: () => client.api.teacher.credentials.riwayat.query(),
  });
}

export function useCredentialActions() {
  const { client } = useApi();
  const queries = useQueryClient();
  return useMemo(() => {
    const refreshed = () => queries.invalidateQueries({ queryKey: CREDENTIALS_QUERY_KEY });
    return {
      /** 002:T209: an ijazah by its riwaya of the list and its one PDF. */
      async add(riwayaId: string, documentId: string): Promise<void> {
        await client.api.teacher.credentials.add.mutate({ riwayaId, documentId });
        await refreshed();
      },

      async replaceDocument(credentialId: string, documentId: string): Promise<void> {
        await client.api.teacher.credentials.replaceDocument.mutate({ credentialId, documentId });
        await refreshed();
      },

      /** A signed link to the teacher's own PDF, minted on demand (NFR-SEC-3). */
      documentLink(credentialId: string): Promise<{ url: string }> {
        return client.api.teacher.credentials.documentLink.query({ credentialId });
      },
    };
  }, [client, queries]);
}
