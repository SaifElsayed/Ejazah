// 004:T093 (SRS DEC-144; FR-517; the notes items 33, 34, 50هـ): the room's middle. The counterparty
// centred: their shared screen, else their camera, else their initials with their name, or the line
// that the room waits for them. The participant's own video a small tile in the top corner only
// while the camera is on; its swap button exchanges the two, and a camera turned off ends the swap
// (`RoomScreen`). While the participant shares their screen, the middle says so. 004:T084: a
// counterparty track not encrypted, or not decryptable, is not drawn and is said to be unavailable.
import { type TrackReference, VideoTrack } from '@livekit/react-native';
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { Avatar, Button, IconButton, Text } from '../../../../design/primitives';
import { useTheme } from '../../../../design/theme';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import type { RoomView } from '../connection';

export function RoomStage({
  view,
  name,
  avatar,
  waitingLine,
  swapped,
  onSwap,
  onStopSharing,
}: {
  readonly view: RoomView | undefined;
  readonly name: string;
  readonly avatar: string;
  readonly waitingLine: string;
  readonly swapped: boolean;
  readonly onSwap: () => void;
  readonly onStopSharing: () => void;
}) {
  const { color } = useTheme();
  const own = view?.ownCamera;
  const counterparty = (
    <Counterparty view={view} name={name} avatar={avatar} waitingLine={waitingLine} />
  );
  const middle =
    view?.sharing === true ? (
      <Sharing onStop={onStopSharing} />
    ) : own !== undefined && swapped ? (
      <Video track={own} mirror />
    ) : (
      counterparty
    );
  return (
    <View
      testID="room-stage"
      style={{
        flex: 1,
        justifyContent: 'center',
        backgroundColor: color.surface,
        borderRadius: tokens.radius.lg,
        overflow: 'hidden',
      }}
    >
      {middle}
      {own === undefined ? null : (
        <SelfTile onSwap={onSwap}>{swapped ? counterparty : <Video track={own} mirror />}</SelfTile>
      )}
    </View>
  );
}

function SelfTile({
  children,
  onSwap,
}: {
  readonly children: ReactNode;
  readonly onSwap: () => void;
}) {
  const t = useT();
  const { color } = useTheme();
  return (
    <View
      testID="room-self-tile"
      style={{
        position: 'absolute',
        top: tokens.space['3'],
        end: tokens.space['3'],
        width: tokens.size['self-view'],
        aspectRatio: 3 / 4,
        borderRadius: tokens.radius.md,
        borderWidth: 1,
        borderColor: color.border,
        backgroundColor: color['surface-raised'],
        overflow: 'hidden',
        justifyContent: 'center',
      }}
    >
      {children}
      <View style={{ position: 'absolute', bottom: 0, end: 0 }}>
        <IconButton
          icon={{ name: 'refresh-cw' }}
          variant="plain"
          accessibilityLabel={t('session.room.swap')}
          onPress={onSwap}
        />
      </View>
    </View>
  );
}

function Video({
  track,
  mirror = false,
}: {
  readonly track: TrackReference;
  readonly mirror?: boolean;
}) {
  return (
    <VideoTrack
      trackRef={track}
      mirror={mirror}
      objectFit={track.source === 'screen_share' ? 'contain' : 'cover'}
      style={{ flex: 1 }}
    />
  );
}

function Counterparty({
  view,
  name,
  avatar,
  waitingLine,
}: {
  readonly view: RoomView | undefined;
  readonly name: string;
  readonly avatar: string;
  readonly waitingLine: string;
}) {
  const shown = view?.counterpartyScreen ?? view?.counterpartyCamera;
  if (shown !== undefined) {
    return (
      <View style={{ flex: 1 }}>
        <Video track={shown} />
        <CounterpartyEncryption view={view} />
      </View>
    );
  }
  return (
    <View style={{ alignItems: 'center', gap: tokens.space['2'], padding: tokens.space['3'] }}>
      <Avatar initials={avatar} size="xl" />
      {view?.counterpartyPresent === true ? (
        <Text variant="headline">{name}</Text>
      ) : (
        <Text tone="muted">{waitingLine}</Text>
      )}
      <CounterpartyEncryption view={view} />
    </View>
  );
}

/**
 * 004:T084 (R-HONEST, DEC-107): the counterparty's audio and video, not played because a track came
 * unencrypted or cannot be decrypted, said to be unavailable, in words that do not name the cause.
 */
function CounterpartyEncryption({ view }: { readonly view: RoomView | undefined }) {
  const t = useT();
  const unavailable =
    view?.counterpartyUnencrypted === true || view?.counterpartyUndecryptable === true;
  return unavailable ? (
    <Text variant="caption" tone="danger">
      {t('session.room.counterpartyUnavailable')}
    </Text>
  ) : null;
}

function Sharing({ onStop }: { readonly onStop: () => void }) {
  const t = useT();
  return (
    <View style={{ alignItems: 'center', gap: tokens.space['3'], padding: tokens.space['4'] }}>
      <Text variant="headline">{t('session.room.youAreSharing')}</Text>
      <Button label={t('session.room.stopSharing')} variant="secondary" onPress={onStop} />
    </View>
  );
}
