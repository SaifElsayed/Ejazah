// 004:T093 (SRS DEC-144; FR-517; the note item 50هـ): the room's five buttons: the microphone, the
// camera, the screen share (FR-500's warning first, every time), the chat over the room, and
// leaving. Audio is on at every join; muting it is the participant's own (FR-433).
import { View } from 'react-native';

import { Button, IconButton } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import type { RoomControls } from '../use-room';

export function RoomBar({
  room,
  connected,
  onChat,
  onLeave,
}: {
  readonly room: RoomControls;
  readonly connected: boolean;
  /** Undefined until the session is read. */
  readonly onChat: (() => void) | undefined;
  readonly onLeave: () => void;
}) {
  const t = useT();
  const microphoneOn = room.view?.microphoneOn === true;
  const cameraOn = room.view?.cameraOn === true;
  const sharing = room.view?.sharing === true;
  const busy = room.view?.startingShare === true || room.view?.stoppingShare === true;
  return (
    <View
      style={{
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: tokens.space['3'],
        paddingHorizontal: tokens.layout.gutter,
        paddingVertical: tokens.space['3'],
      }}
    >
      <IconButton
        icon={{ name: microphoneOn ? 'mic' : 'mic-off' }}
        variant={microphoneOn ? 'surface' : 'primary'}
        accessibilityLabel={t(microphoneOn ? 'session.room.micOff' : 'session.room.micOn')}
        disabled={!connected}
        onPress={room.toggleMicrophone}
      />
      <IconButton
        icon={{ name: cameraOn ? 'video' : 'video-off' }}
        variant="surface"
        accessibilityLabel={t(cameraOn ? 'session.room.cameraOff' : 'session.room.cameraOn')}
        disabled={!connected}
        onPress={room.toggleCamera}
      />
      <IconButton
        icon={{ name: 'share' }}
        variant={sharing ? 'primary' : 'surface'}
        accessibilityLabel={t(sharing ? 'session.room.stopShare' : 'session.room.shareScreen')}
        disabled={!connected || busy}
        onPress={sharing ? room.stopShare : room.askToShare}
      />
      <IconButton
        icon={{ name: 'message-square' }}
        variant="surface"
        accessibilityLabel={t('session.room.a11y.chat')}
        disabled={onChat === undefined}
        onPress={() => onChat?.()}
      />
      <Button
        label={t('session.room.leave')}
        variant="danger"
        icon={{ name: 'phone-off' }}
        onPress={onLeave}
      />
    </View>
  );
}
