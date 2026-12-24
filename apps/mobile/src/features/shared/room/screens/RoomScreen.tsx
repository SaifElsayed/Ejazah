// T019 of specs/004-sessions (FR-433, FR-435, FR-436, FR-500; US1 acceptance 5 and 6; research
// R-316; screens.md `SessionRoom`, `SessionWaiting`, `SessionReconnecting`): the room, the same for
// both roles but for whose stand-in a deleted counterparty takes (each role's
// `features/*/sessions/`). It draws what the connection holds (`connection.ts`): the counterparty's
// screen when they share it, else their camera, else their name, or that they have not joined yet;
// the participant's own camera when it is on; the controls of the camera, the screen share (FR-500's
// warning first, every time) and leaving; and the states around them: joining, the connection being
// rejoined, when joining opens, a session that cannot be joined, the session's end. Audio needs no
// control: it is on in every session (FR-433).
//
// B40a, T019's follow-up (a): leaving by the system's back is held (`usePreventRemove`) until the
// connection is closed and the audio session stopped, as the header's back is, so the old room's
// `stopAudio` never lands after a next room's `startAudio`; either back leaves once. T065: the
// first join's failure says when to try again after `RATE_LIMITED` (`genericErrorKey`). 004:T084
// (NFR-SEC-13, R-HONEST; DEC-107, round 2): a phone that could not encrypt is told the session could
// not connect; the counterparty's tracks that are not encrypted, or cannot be decrypted, are said to
// be unavailable. No word on the screen names the encryption; the Administration alone sees it.
//
// 004:T093 (SRS DEC-144; FR-517; the notes items 33, 34, 50هـ, 50ز, 50أ2 أ; the owner's decisions of
// 2026-12-09 and 2026-12-10): the new look. Dark in both appearances. At the top the counterparty's
// name and the time left, the warning in the last `room_end_warning_minutes` (`RoomTopBar`); the
// flip beside «⋯» while the camera is on; «⋯» with the problem report (005:T021's sheet). The
// counterparty centred, the own video a small corner tile only while the camera is on, a tap
// swapping the two (`RoomStage`). Five buttons (`RoomBar`); the chat opens over the room, the room
// staying joined beneath it. The states drawn in the new look: the
// connection being rejoined, the camera not allowed (with «فتح الإعدادات»), joined from another
// device, failed to connect, the ended screen. The waiting line names the counterparty's role by the
// viewer's gender (Q2 (أ)); the platform is same-gender, so it is the counterparty's too.
//
// The owner's answers to lane C: a weak connection said from the SDK's connection quality, the camera
// untouched (Q-C1 (a)); the audio route under «⋯» (Q-C2 (a), `audio-route.ts`); once the room has
// ended, it is left (the audio stopped) and the role's past screen of the session replaces it (Q-C4
// (a), `onEnded`). Q-C3 (b): the chat's thread (`ChatPanel`, exported from the chat's
// `ChatScreen.tsx`) in a sheet over the mounted room, in place of the role's chat route pushed over
// it: no navigation, the room joined beneath; a block's lines as the chat draws them (R3 T094). Its
// composer is drawn: the room opens only for a session the server lets join, and the server refuses
// a send all the same (`CHAT_CLOSED`).
//
// 002:T241 (diff C G3 to G11; the owner's round 1, 10 and 12): the frames of st84 to st98, te0, te1:
// the bar's captioned buttons, one notice at a time at the stage's foot, each state on the stage with
// its round icon, second line and primary action, FR-500's warning as a sheet, and the chat's unread
// dot (`useChatUnread`). What the connection holds and how the room is left are unchanged.
//
// 004:T109 (SRS DEC-189; the owner's picture of 2026-12-23): a party alone in the room reads at the
// stage's foot until when to stay for their attendance to count, then that it has been counted
// (`alone.ts`); leaving before that moment, by the bar or the system's back, asks first and says why.
// 004:T110 (SRS DEC-193): whoever entered after minute 15 reads there, with the other or without, that
// the session may not be counted.
import type { SessionsGetOutput } from '@ijazah/contracts';
import { router, useLocalSearchParams, usePreventRemove } from 'expo-router';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { Linking, View } from 'react-native';

import {
  Button,
  Icon,
  type RoomNoticeProps,
  RoomStateHero,
  Sheet,
  Spinner,
  Text,
} from '../../../../design/primitives';
import { ThemeProvider, useTheme } from '../../../../design/theme';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { genericErrorKey } from '../../../../lib/error-message';
import { useFormatters } from '../../../../lib/formatters';
import { avatarNameOf, type PartyRole, usePartyName, useTeacherName } from '../../../../lib/party';
import { initialOf } from '../../account';
import { ChatPanel, useChatUnread } from '../../chat';
import { ReportSheet } from '../../reports';
import { useRoomEndWarning, useSessionRead } from '../api';
import { LeaveBar, RoomBar } from '../components/RoomBar';
import { RoomStage, type StageParty, StageSurface } from '../components/RoomStage';
import { RoomTopBar } from '../components/RoomTopBar';
import { ZoneLines } from '../components/ZoneLines';
import { type AloneLine, useAloneLine } from '../alone';
import { useAudioRoute } from '../audio-route';
import { useRemaining } from '../remaining';
import { type RoomControls, useRoom } from '../use-room';

/** Q-C3 (b): the share of the screen the chat's sheet takes, the video still seen above it. */
const CHAT_SHEET = 0.6;

/** The route's `id`, or '' when the link carries none. */
function useSessionParam(): string {
  const params = useLocalSearchParams<{ id: string }>();
  return typeof params.id === 'string' ? params.id : '';
}

export function RoomScreen({
  counterpartyRole,
  onEnded,
}: {
  /** Whose stand-in a deleted counterparty takes: the student meets a teacher, and the reverse. */
  readonly counterpartyRole: PartyRole;
  /** 004:T093 (Q-C4 (a)): the role's past screen of the session, in place of the ended room. */
  readonly onEnded: (ended: EndedSession) => void;
}) {
  return (
    <ThemeProvider scheme="dark">
      <Room counterpartyRole={counterpartyRole} onEnded={onEnded} />
    </ThemeProvider>
  );
}

/** The session whose room has ended, as the role's past screen is opened with it. */
export interface EndedSession {
  readonly enrollmentId: string;
  readonly sessionId: string;
}

function Room({
  counterpartyRole,
  onEnded,
}: {
  readonly counterpartyRole: PartyRole;
  readonly onEnded: (ended: EndedSession) => void;
}) {
  const t = useT();
  const { color } = useTheme();
  const format = useFormatters();
  const sessionId = useSessionParam();
  const read = useSessionRead(sessionId);
  const me = useMe();
  const session = read.data;
  const room = useRoom(sessionId, session?.endsAt);
  const remaining = useRemaining(session?.endsAt, useRoomEndWarning());
  const partyName = usePartyName();
  const teacherName = useTeacherName();
  const party =
    session === undefined
      ? undefined
      : {
          displayNameOrNull: session.counterparty.displayName,
          deleted: session.counterparty.deleted,
        };
  const name =
    party === undefined
      ? ''
      : counterpartyRole === 'teacher'
        ? teacherName(party)
        : partyName(party, counterpartyRole);
  const [reporting, setReporting] = useState(false);
  // Q-C3 (b): the chat's sheet over the room.
  const [chatting, setChatting] = useState(false);
  const unread = useChatUnread(session?.enrollmentId, chatting);
  const leaving = useRef(false);
  const [left, setLeft] = useState(false);
  // The system's back waits for the room to be left, then goes on (follow-up (a)).
  const allowRemoval = usePreventRemove(!left, ({ repeat }) => askToLeave(repeat));
  /** Leaves once, whichever back came first, then goes back. */
  function leave(goBack: () => void = () => router.back()) {
    if (leaving.current) return;
    leaving.current = true;
    void room.leave().then(() => {
      setLeft(true);
      allowRemoval();
      goBack();
    });
  }
  const joined = room.phase.kind === 'connected' || room.phase.kind === 'reconnecting';
  // T109: alone before the moment to stay until, leaving asks first; `going` is how it then goes on.
  const alone = useAloneLine({
    attendance: session?.attendance,
    readAt: read.dataUpdatedAt,
    reread: read.refetch,
    joined,
    counterpartyPresent: room.view?.counterpartyPresent === true,
  });
  const staying = alone?.kind === 'stay';
  const [going, setGoing] = useState<{ readonly on?: () => void }>();
  useEffect(() => {
    // The counterparty joined, or the moment came: nothing to ask any more.
    if (!staying) setGoing(undefined);
  }, [staying]);
  function askToLeave(goBack?: () => void) {
    if (staying && !leaving.current) {
      setGoing(goBack === undefined ? {} : { on: goBack });
    } else {
      leave(goBack);
    }
  }
  const audioRoute = useAudioRoute(joined);
  const ended = room.phase.kind === 'ended' && session !== undefined;
  const endedSession =
    session === undefined ? undefined : { enrollmentId: session.enrollmentId, sessionId };
  // Q-C4 (a): the ended room is left once (`leave` runs once), then the past screen takes its place.
  useEffect(() => {
    if (ended && endedSession !== undefined) leave(() => onEnded(endedSession));
  }, [ended]);
  const who = {
    role: counterpartyRole,
    gender: me.data?.gender === 'female' ? ('female' as const) : ('male' as const),
  };
  const timeOf = (instant: string) =>
    session === undefined ? '' : format.time(instant, me.data?.timezone ?? session.timezone);
  const aloneNotice = (line: AloneLine): RoomNoticeProps =>
    line.kind === 'counted'
      ? { icon: 'circle-check', text: t('session.room.alone.counted') }
      : {
          icon: 'clock',
          text:
            line.kind === 'stay'
              ? t('session.room.alone.stay', { time: timeOf(line.until), ...who })
              : line.kind === 'late'
                ? t('session.room.alone.late', { time: timeOf(line.entryUntil), ...who })
                : t('session.room.alone.mayNotCount'),
        };
  return (
    <View style={{ flex: 1, backgroundColor: color.bg }}>
      <RoomTopBar
        name={name}
        remaining={remaining}
        cameraOn={room.view?.cameraOn === true}
        onFlip={room.flipCamera}
        onOpenOptions={audioRoute.read}
        options={[
          ...audioRoute.outputs.map((output) => ({
            label: t(output.label),
            onPress: () => audioRoute.select(output.id),
          })),
          ...(session === undefined
            ? []
            : [{ label: t('session.room.reportProblem'), onPress: () => setReporting(true) }]),
        ]}
      />
      <Body
        room={room}
        session={session}
        viewerZone={me.data?.timezone}
        party={{ name, avatar: party === undefined ? '' : initialOf(avatarNameOf(party)), ...who }}
        alone={alone === undefined ? undefined : aloneNotice(alone)}
        unread={unread}
        onChat={session === undefined ? undefined : () => setChatting(true)}
        onLeave={() => askToLeave()}
      />
      {alone?.kind !== 'stay' || going === undefined ? null : (
        <Sheet open onClose={() => setGoing(undefined)} title={t('session.room.alone.leave.title')}>
          <View style={{ gap: tokens.space['4'] }}>
            <Text tone="muted">
              {t('session.room.alone.leave.line', { time: timeOf(alone.until), ...who })}
            </Text>
            <View style={{ gap: tokens.space['2'] }}>
              <Button
                label={t('session.room.alone.leave.stay')}
                layout="block"
                onPress={() => setGoing(undefined)}
              />
              <Button
                label={t('session.room.bar.leave')}
                variant="secondary"
                layout="block"
                onPress={() => leave(going.on)}
              />
            </View>
          </View>
        </Sheet>
      )}
      <Sheet
        open={room.view?.shareWarningOpen ?? false}
        onClose={room.cancelShare}
        title={t('session.room.screenShare.title')}
      >
        <View style={{ gap: tokens.space['4'] }}>
          <Text tone="muted">{t('session.room.screenShare.warning')}</Text>
          <View style={{ gap: tokens.space['2'] }}>
            <Button
              label={t('common.action.continue')}
              layout="block"
              onPress={room.confirmShare}
            />
            <Button
              label={t('common.action.cancel')}
              variant="ghost"
              layout="block"
              onPress={room.cancelShare}
            />
          </View>
        </View>
      </Sheet>
      {/* Q-C3 (b): the chat's thread over the video; the room stays mounted and joined beneath. */}
      {session === undefined || !chatting ? null : (
        <Sheet
          open
          onClose={() => setChatting(false)}
          title={t('chat.thread.title')}
          snapPoints={[CHAT_SHEET]}
        >
          <ChatPanel enrollmentId={session.enrollmentId} counterpart={name} writable />
        </Sheet>
      )}
      {/* 005:T021, E1 (a) (FR-611): the same report as the pre-session screen's, under «⋯». */}
      {session === undefined || !reporting ? null : (
        <ReportSheet
          target={{
            userId: session.counterparty.userId,
            role: counterpartyRole,
            name,
            place: { context: 'session', sessionId: session.sessionId },
          }}
          onClose={() => setReporting(false)}
        />
      )}
    </View>
  );
}

function Body({
  room,
  session,
  viewerZone,
  party,
  alone,
  unread,
  onChat,
  onLeave,
}: {
  readonly room: RoomControls;
  readonly session: SessionsGetOutput | undefined;
  readonly viewerZone: string | undefined;
  readonly party: StageParty;
  /** T109: what a party alone in the room reads. */
  readonly alone: RoomNoticeProps | undefined;
  readonly unread: boolean;
  readonly onChat: (() => void) | undefined;
  readonly onLeave: () => void;
}) {
  const t = useT();
  const { phase, view } = room;
  const [swapped, setSwapped] = useState(false);
  const ownCamera = view?.ownCamera !== undefined;
  // A camera turned off ends the swap: the counterparty is in the middle again.
  useEffect(() => {
    if (!ownCamera) setSwapped(false);
  }, [ownCamera]);
  switch (phase.kind) {
    case 'connecting':
      return (
        <State onLeave={onLeave}>
          <Spinner />
          <Text tone="muted">{t('session.room.connecting')}</Text>
        </State>
      );
    case 'notOpen':
      return (
        <State onLeave={onLeave}>
          <Text>{t('session.pre.opensAt')}</Text>
          {phase.opensAt === undefined ||
          session === undefined ||
          viewerZone === undefined ? null : (
            <ZoneLines
              instant={phase.opensAt}
              sessionZone={session.timezone}
              viewerZone={viewerZone}
            />
          )}
        </State>
      );
    case 'refused':
      return (
        <State onLeave={onLeave}>
          <Text tone="muted">{t('session.pre.unavailable')}</Text>
        </State>
      );
    case 'ended':
      return (
        <State onLeave={onLeave}>
          <Icon name="circle-check" size="2xl" tone="primary" />
          <Text variant="headline">{t('session.room.ended')}</Text>
        </State>
      );
    case 'encryptionFailed':
      // 004:T084: this phone tries no more, so no retry is offered.
      return (
        <State onLeave={onLeave} hero>
          <RoomStateHero
            icon="wifi-off"
            title={t('session.room.connectFailed')}
            line={t('session.room.connectFailedLine')}
          />
        </State>
      );
    case 'anotherDevice':
      return (
        <State onLeave={onLeave} hero>
          <RoomStateHero
            icon="smartphone"
            title={t('session.room.anotherDevice.message')}
            line={t('session.room.anotherDevice.line')}
            action={{ label: t('session.room.anotherDevice.action'), onPress: room.takeBack }}
          />
        </State>
      );
    case 'failed': {
      // T065: a limit says its wait in the line's place.
      const line = genericErrorKey(phase.error, 'common.state.actionError');
      const limited = line.key !== 'common.state.actionError';
      return (
        <State onLeave={onLeave} hero>
          <RoomStateHero
            icon="wifi-off"
            title={t('session.room.connectFailed')}
            line={limited ? t(line.key, line.values) : t('session.room.connectFailedLine')}
            action={{ label: t('common.action.retry'), onPress: room.retry }}
          />
        </State>
      );
    }
    case 'connected':
    case 'reconnecting':
      return (
        <View style={{ flex: 1 }}>
          <View
            style={{
              flex: 1,
              gap: tokens.space['3'],
              paddingHorizontal: tokens.space['stack-block'],
            }}
          >
            {view?.deviceFailed === true ? (
              <Text variant="caption" tone="danger">
                {t('common.state.actionError')}
              </Text>
            ) : null}
            <RoomStage
              view={view}
              party={party}
              swapped={swapped && ownCamera}
              onSwap={() => setSwapped((was) => !was)}
              notice={noticeOf(t, view, phase.kind === 'reconnecting', alone)}
              faded={phase.kind === 'reconnecting'}
            />
          </View>
          <RoomBar
            room={room}
            connected={phase.kind === 'connected'}
            unread={unread}
            onChat={onChat}
            onLeave={onLeave}
          />
        </View>
      );
  }
}

/** A state's screen: its words and actions on the stage's surface, and leaving alone in the bar. */
function State({
  children,
  onLeave,
  hero = false,
}: {
  readonly children: ReactNode;
  readonly onLeave: () => void;
  /** The state is a `RoomStateHero`, which fills the stage by itself. */
  readonly hero?: boolean;
}) {
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flex: 1, paddingHorizontal: tokens.space['stack-block'] }}>
        <StageSurface>
          {hero ? (
            children
          ) : (
            <View
              style={{
                alignItems: 'center',
                gap: tokens.space['3'],
                padding: tokens.layout.gutter,
              }}
            >
              {children}
            </View>
          )}
        </StageSurface>
      </View>
      <LeaveBar onLeave={onLeave} />
    </View>
  );
}

/**
 * 002:T241 (frames st94 to st96): the one notice at the stage's foot: the connection being rejoined,
 * else weak, else the camera not allowed, with the phone's settings, else (T109) what a party alone in
 * the room reads.
 */
function noticeOf(
  t: ReturnType<typeof useT>,
  view: RoomControls['view'],
  reconnecting: boolean,
  alone: RoomNoticeProps | undefined,
): RoomNoticeProps | undefined {
  if (reconnecting) return { icon: 'refresh-cw', text: t('session.room.reconnecting') };
  if (view?.weakConnection === true) {
    return { icon: 'wifi-off', text: t('session.room.poorConnection') };
  }
  if (view?.cameraRefused === true) {
    return {
      icon: 'video-off',
      text: t('session.room.cameraDenied'),
      action: {
        label: t('session.pre.permission.openSettings'),
        onPress: () => void Linking.openSettings(),
      },
    };
  }
  return alone;
}
