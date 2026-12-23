// T021 (FR-311, FR-315): what every state of the packages tab shares (screens.md §13): the header
// with «باقة», its one primary action; over cached data the offline banner (002:T138); and
// while the teacher is not published the warning to the payout (`UnpublishedBanner`, which the
// availability tab draws too since T069).
// 006:T034 (B-FA; FR-764): with both tracks' creation off, «باقة جديدة» is disabled before any press,
// with the owner's line for each track.
// 002:T246 (diff E G6; frames te55, te58, te88): the back arrow to the account, and «باقة» floating at
// the bottom end; with both creations off a disabled button stands in its place.
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Banner, Button, Fab, NavHeader, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { openPage } from '../../../../lib/navigate';
import { TabScreen } from '../../../shared/screen';
import { OfflineNotice } from '../../../shared/states';
import { leaveToAccount } from '../../account/navigation';
import { CREATION_OFF_LINE, creationOffIn, usePackageCreation } from '../api';
import { UnpublishedBanner } from './Unpublished';

/** The editor of package `id`, or of a new one (`new`). */
export function openPackageEditor(id: string): void {
  openPage({ pathname: '/(teacher)/packages/[id]', params: { id } });
}

export function PackagesFrame({
  published,
  onRetry,
  children,
}: {
  /** Whether students see the teacher's packages; the warning shows while they do not (FR-315). */
  readonly published: boolean;
  /** With cached data, the offline banner's retry. */
  readonly onRetry?: () => void;
  readonly children: ReactNode;
}) {
  const t = useT();
  const creation = usePackageCreation();
  const allOff = creationOffIn(creation, 'recitation') && creationOffIn(creation, 'ijazah_track');
  return (
    <View style={{ flex: 1 }}>
      <TabScreen
        header={
          <NavHeader
            title={t('teacher.packages.title')}
            back={{ kind: 'back', onPress: leaveToAccount }}
          />
        }
      >
        {onRetry === undefined ? null : <OfflineNotice onRetry={onRetry} />}
        {published ? null : <UnpublishedBanner text={t('teacher.packages.lockedBanner')} />}
        {allOff ? (
          <Banner icon={{ name: 'info' }} tone="info">
            <Text>{t(CREATION_OFF_LINE.recitation)}</Text>
            <Text>{t(CREATION_OFF_LINE.ijazah_track)}</Text>
          </Banner>
        ) : null}
        {children}
        {/* The last card scrolls clear of the floating button. */}
        <View style={{ height: tokens.size.button }} />
      </TabScreen>
      {allOff ? (
        <View style={{ position: 'absolute', end: tokens.space['4'], bottom: tokens.space['4'] }}>
          <Button
            label={t('teacher.packages.new')}
            icon={{ name: 'plus' }}
            disabled
            onPress={() => undefined}
          />
        </View>
      ) : (
        <Fab label={t('teacher.packages.new')} onPress={() => openPackageEditor('new')} />
      )}
    </View>
  );
}
