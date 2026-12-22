// 002:T240 (diff E G8; frame te66): one ijazah of «إجازاتي» as a row that opens its page: the icon of
// where it stands (`award` approved, `file` waiting on a document, `file-text` otherwise), its name by
// its riwaya, the line under it, and its status but on an approved one, whose line dates it.
import type { CredentialSummary } from '@ijazah/contracts';
import { View } from 'react-native';

import { Badge, IconTile, ListRow, Text } from '../../../../design/primitives';
import type { BadgeProps, IconTileProps } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useT } from '../../../../i18n';
import { useIjazahName } from '../ijazahs';

const DRAWN: Readonly<
  Record<
    CredentialSummary['status'],
    {
      readonly icon: IconTileProps['icon']['name'];
      readonly badge?: { readonly label: MessageKey; readonly tone: BadgeProps['tone'] };
    }
  >
> = {
  approved: { icon: 'award' },
  pending: { icon: 'file-text', badge: { label: 'status.credential.pending', tone: 'warning' } },
  needs_document: {
    icon: 'file',
    badge: { label: 'teacher.credentials.needsFile', tone: 'warning' },
  },
  rejected: { icon: 'file-text', badge: { label: 'status.credential.rejected', tone: 'danger' } },
};

export function CredentialRow({
  credential,
  dated,
  onPress,
}: {
  readonly credential: CredentialSummary;
  readonly dated: (instant: string) => string;
  readonly onPress: () => void;
}) {
  const t = useT();
  const nameOf = useIjazahName();
  const lineOf = useCredentialLine(dated);
  const { name, byRiwaya } = nameOf(credential);
  const { icon, badge } = DRAWN[credential.status];
  return (
    <ListRow
      leading={
        <IconTile
          icon={{ name: icon, size: 'sm' }}
          tone={credential.status === 'approved' ? 'accent' : 'default'}
          size="sm"
          round
        />
      }
      label={
        <View style={{ flex: 1, minWidth: 0, gap: tokens.space.half }}>
          <Text weight="medium">
            {byRiwaya ? t('common.format.ijazahIn', { riwaya: name }) : name}
          </Text>
          <Text variant="caption" tone="muted">
            {lineOf(credential)}
          </Text>
        </View>
      }
      {...(badge === undefined
        ? {}
        : { value: <Badge label={t(badge.label)} tone={badge.tone} /> })}
      onPress={onPress}
    />
  );
}

/**
 * «من طريق … · وُثّقت … · السند … جيلًا», what the reviewer asked for, a rejection's reason (T110), or
 * the day it was sent.
 */
function useCredentialLine(
  dated: (instant: string) => string,
): (credential: CredentialSummary) => string {
  const t = useT();
  return (credential) => {
    if (credential.status === 'needs_document') return t('teacher.credentials.credential.heading');
    if (credential.status === 'rejected' && credential.note !== undefined) return credential.note;
    if (credential.status !== 'approved' || credential.reviewedAt === undefined) {
      return t('teacher.credentials.submittedOn', { date: dated(credential.submittedAt) });
    }
    const verified = t('teacher.credentials.verifiedOn', {
      date: dated(credential.reviewedAt),
      count: credential.chain?.length ?? 0,
    });
    return credential.tariq === undefined
      ? verified
      : t('teacher.credentials.approvedLine', {
          tariq: t('teacher.credentials.tariqLine', { tariq: credential.tariq }),
          verified,
        });
  };
}
