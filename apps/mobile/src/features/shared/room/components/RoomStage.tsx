// 004:T093 (SRS DEC-144; FR-517; the notes items 33, 34, 50هـ): the room's middle. The counterparty
// centred: their shared screen, else their camera, else their initials with their name, or the line
// that the room waits for them. The participant's own video a small tile in the top corner only
// while the camera is on; a tap on it exchanges the two, and a camera turned off ends the swap
// (`RoomScreen`). 004:T084: a counterparty track not encrypted, or not decryptable, is not drawn and
// is said to be unavailable.
//
// 002:T241 (frames st84 to st90, st93 to st96, te1; the owner's round 1, 10): the whole tile is the
// swap's button, with a red mark while the microphone is off. While either party shares, the corner
// is the counterparty's tile: «أنت تشارك شاشتك» with who sees it (the bar alone stops it), or their
// screen under a tag naming them. One dark notice at the foot, the rest faded while the connection is
// being rejoined.
import { type TrackReference, VideoTrack } from '@livekit/react-native';
import type { ReactNode } from 'react';
import { View, type ViewStyle } from 'react-native';

import {
  Avatar,
  Icon,
  PressArea,
  RoomNotice,
  type RoomNoticeProps,
  RoomStateHero,
  StageTag,
  Text,
} from '../../../../design/primitives';
import { useTheme } from '../../../../design/theme';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import type { PartyRole } from '../../../../lib/party';
import type { RoomView } from '../connection';

/** Who is on the other side, as the stage's words name them. */
export interface StageParty {
  readonly name: string;
  readonly avatar: string;
  readonly role: PartyRole;
  /** The viewer's gender, so the counterparty's too (same-gender, SRS §3.7.1). */
  readonly gender: 'male' | 'female';
}

export function RoomStage({
  view,
  party,
  swapped,
  onSwap,
  notice,
  faded,
}: {
  readonly view: RoomView | undefined;
  readonly party: StageParty;
  readonly swapped: boolean;
  readonly onSwap: () => void;
  readonly notice: RoomNoticeProps | undefined;
  /** The connection is being rejoined: the stage is drawn faded under its notice. */
  readonly faded: boolean;
}) {
  return (
    <StageSurface>
      <View
        testID="room-stage-content"
        style={{
          flex: 1,
          justifyContent: 'center',
          ...(faded ? { opacity: tokens.opacity.disabled } : {}),
        }}
      >
        <Content view={view} party={party} swapped={swapped} onSwap={onSwap} />
      </View>
      {notice === undefined ? null : (
        <View testID="room-notice" pointerEvents="box-none" style={FILL}>
          <RoomNotice {...notice} />
        </View>
      )}
    </StageSurface>
  );
}

const FILL: ViewStyle = { position: 'absolute', top: 0, bottom: 0, start: 0, end: 0 };

/** The stage's own surface, which a state of the room is drawn on too. */
export function StageSurface({ children }: { readonly children: ReactNode }) {
  const { color } = useTheme();
  return (
    <View
      testID="room-stage"
      style={{
        flex: 1,
        justifyContent: 'center',
        backgroundColor: color.surface,
        borderRadius: tokens.radius.field,
        overflow: 'hidden',
      }}
    >
      {children}
    </View>
  );
}

function Content({
  view,
  party,
  swapped,
  onSwap,
}: {
  readonly view: RoomView | undefined;
  readonly party: StageParty;
  readonly swapped: boolean;
  readonly onSwap: () => void;
}) {
  const t = useT();
  const { role, gender } = party;
  if (view?.sharing === true) {
    return (
      <>
        <RoomStateHero
          icon="screen-share"
          title={t('session.room.youAreSharing')}
          line={t('session.room.sharedWith', { role, gender })}
        />
        <Tile testID="room-counterparty-tile">
          <CounterpartyTile view={view} avatar={party.avatar} said />
        </Tile>
      </>
    );
  }
  if (view?.counterpartyScreen !== undefined) {
    return (
      <>
        <Video track={view.counterpartyScreen} />
        <Unavailable view={view} />
        <StageTag label={t('session.room.counterpartyShares', { role, gender })} />
        <Tile testID="room-counterparty-tile">
          <CounterpartyTile view={view} avatar={party.avatar} said={false} />
        </Tile>
      </>
    );
  }
  const own = view?.ownCamera;
  if (own === undefined) return <Counterparty view={view} party={party} />;
  return (
    <>
      {swapped ? <Video track={own} mirror /> : <Counterparty view={view} party={party} />}
      <Tile testID="room-self-tile" onSwap={onSwap}>
        {swapped ? (
          <CounterpartyTile view={view} avatar={party.avatar} said />
        ) : (
          <>
            <Video track={own} mirror />
            {view?.microphoneOn === false ? <MutedMark /> : null}
          </>
        )}
      </Tile>
    </>
  );
}

/** The corner tile; the swap's button when `onSwap` is given. */
function Tile({
  testID,
  children,
  onSwap,
}: {
  readonly testID: string;
  readonly children: ReactNode;
  readonly onSwap?: () => void;
}) {
  const t = useT();
  const { color } = useTheme();
  const style: ViewStyle = {
    position: 'absolute',
    top: tokens.space['3'],
    end: tokens.space['3'],
    width: tokens.size['self-view'],
    height: tokens.size['self-view-height'],
    borderRadius: tokens.radius.lg,
    borderWidth: tokens.borderWidth.hairline,
    borderColor: color.border,
    backgroundColor: color['surface-raised'],
    overflow: 'hidden',
    justifyContent: 'center',
  };
  return onSwap === undefined ? (
    <View testID={testID} style={style}>
      {children}
    </View>
  ) : (
    <PressArea testID={testID} label={t('session.room.swap')} style={style} onPress={onSwap}>
      {children}
    </PressArea>
  );
}

/** The red mark on the own tile while the microphone is off; the bar says it in words. */
function MutedMark() {
  const { color } = useTheme();
  return (
    <View
      testID="room-tile-muted"
      style={{
        position: 'absolute',
        bottom: tokens.space['2'],
        start: tokens.space['2'],
        padding: tokens.space['1'],
        borderRadius: tokens.radius.full,
        backgroundColor: color.danger,
      }}
    >
      <Icon name="mic-off" size="sm" tone="on-primary" />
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

/** The counterparty in the corner: their camera, else their initials. */
function CounterpartyTile({
  view,
  avatar,
  said,
}: {
  readonly view: RoomView | undefined;
  readonly avatar: string;
  /** Whether their media is said to be unavailable here, not already in the middle. */
  readonly said: boolean;
}) {
  return (
    <>
      {view?.counterpartyCamera === undefined ? (
        <View style={{ alignItems: 'center' }}>
          <Avatar initials={avatar} size="lg" />
        </View>
      ) : (
        <Video track={view.counterpartyCamera} />
      )}
      {said ? <Unavailable view={view} /> : null}
    </>
  );
}

/** The counterparty in the middle: their camera, else who they are and what is missing. */
function Counterparty({
  view,
  party,
}: {
  readonly view: RoomView | undefined;
  readonly party: StageParty;
}) {
  const t = useT();
  if (view?.counterpartyCamera !== undefined) {
    return (
      <View style={{ flex: 1 }}>
        <Video track={view.counterpartyCamera} />
        <Unavailable view={view} />
      </View>
    );
  }
  return (
    <View style={{ alignItems: 'center', gap: tokens.space['2'], padding: tokens.space['3'] }}>
      <Avatar initials={party.avatar} size="xl" />
      <Text variant="headline">{party.name}</Text>
      {view?.counterpartyPresent !== true ? (
        <Text tone="muted">
          {t('session.room.waitingForCounterparty', { role: party.role, gender: party.gender })}
        </Text>
      ) : unavailable(view) ? null : (
        <Text variant="callout" tone="muted">
          {t('session.room.counterpartyCameraOff')}
        </Text>
      )}
      <Unavailable view={view} />
    </View>
  );
}

const unavailable = (view: RoomView | undefined): boolean =>
  view?.counterpartyUnencrypted === true || view?.counterpartyUndecryptable === true;

/**
 * 004:T084 (R-HONEST, DEC-107): the counterparty's audio and video, not played because a track came
 * unencrypted or cannot be decrypted, said to be unavailable, in words that do not name the cause.
 */
function Unavailable({ view }: { readonly view: RoomView | undefined }) {
  const t = useT();
  return unavailable(view) ? (
    <Text variant="caption" tone="danger">
      {t('session.room.counterpartyUnavailable')}
    </Text>
  ) : null;
}
