// 004:T093 (SRS DEC-144; FR-517; the note item 50هـ): the room's five buttons: the microphone, the
// camera, the screen share (FR-500's warning first, every time), the chat over the room, and
// leaving. Audio is on at every join; muting it is the participant's own (FR-433). 002:T241 (frames
// st84, te0; the owner's round 1, 10): five round buttons, each captioned with what stands; the
// microphone and the camera inverted while off, the share green while on, leaving red and last; the
// dot on «المحادثة» for a message not yet seen.
import type { ReactNode } from 'react';
import { View } from 'react-native';

import { CallButton } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import type { RoomControls } from '../use-room';

export function RoomBar({
  room,
  connected,
  unread,
  onChat,
  onLeave,
}: {
  readonly room: RoomControls;
  readonly connected: boolean;
  /** 002:T241: a message came while the chat's sheet was closed. */
  readonly unread: boolean;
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
    <Bar>
      <CallButton
        icon={microphoneOn ? 'mic' : 'mic-off'}
        state={microphoneOn ? 'normal' : 'off'}
        label={t(microphoneOn ? 'session.room.bar.microphone' : 'session.room.bar.muted')}
        disabled={!connected}
        onPress={room.toggleMicrophone}
      />
      <CallButton
        icon={cameraOn ? 'video' : 'video-off'}
        state={cameraOn ? 'normal' : 'off'}
        label={t(cameraOn ? 'session.room.bar.camera' : 'session.room.bar.cameraOff')}
        disabled={!connected}
        onPress={room.toggleCamera}
      />
      <CallButton
        icon={sharing ? 'screen-share-off' : 'screen-share'}
        state={sharing ? 'on' : 'normal'}
        label={t(sharing ? 'session.room.stopSharing' : 'session.room.shareScreen')}
        disabled={!connected || busy}
        onPress={sharing ? room.stopShare : room.askToShare}
      />
      <CallButton
        icon="message-square"
        label={t('session.room.a11y.chat')}
        dot={unread}
        disabled={onChat === undefined}
        onPress={() => onChat?.()}
      />
      <Leave onLeave={onLeave} />
    </Bar>
  );
}

/** The bar of a state of the room: leaving alone. */
export function LeaveBar({ onLeave }: { readonly onLeave: () => void }) {
  return (
    <Bar>
      <Leave onLeave={onLeave} />
    </Bar>
  );
}

function Leave({ onLeave }: { readonly onLeave: () => void }) {
  const t = useT();
  return (
    <CallButton
      icon="phone-off"
      state="end"
      label={t('session.room.bar.leave')}
      onPress={onLeave}
    />
  );
}

function Bar({ children }: { readonly children: ReactNode }) {
  return (
    <View
      testID="room-bar"
      style={{
        flexDirection: 'row',
        justifyContent: 'space-around',
        paddingHorizontal: tokens.space['2'],
        paddingVertical: tokens.space['3'],
      }}
    >
      {children}
    </View>
  );
}
