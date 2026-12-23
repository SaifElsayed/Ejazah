// T018 of specs/004-sessions (FR-434, FR-494, FR-499; US1 acceptance 1 and 4; ADR 0009 D5;
// screens.md `PreSession`, `PreSessionPermission`, `TeacherPreSession`): the screen before the room,
// the same for both roles but for whose stand-in a deleted counterparty takes and which room it
// opens (each role's `features/*/sessions/`). From `sessions.get`: the counterparty's name, the
// scheduled length, the start in the session's zone and in the viewer's; before the lead, when
// joining opens, in both zones; the microphone granted here, and the system settings when it was
// refused for good; the camera off, turned on only in the room (T019). The join waits for the
// period and the microphone (`pre-session.ts`).
//
// T065 (FR-427; research R-324, item 6): «انضمّ الطرف الآخر» while `sessions.get`'s
// `counterpartyInRoom` says the counterparty is in the room, recorded from the provider's
// webhooks; a hint, never a decision: the join waits as before.
//
// B41 (the note under 004:T041, Q1 (a)): one role-neutral slot, `children`, drawn after the rows
// once the session is read; each role's wrapper fills it with its own panels.
//
// 005:T021 (FR-611, FR-614; the note under T021, Q-T4 (a)): once the session is read, the header's
// «إبلاغ» opens the report and flag sheet on the counterparty `sessions.get` names
// (`counterparty.userId`), from this session, for both roles.
//
// 004:T093 (SRS DEC-144; FR-434 as amended): the microphone's and the camera's rows only while their
// permission is missing (the microphone's with «فتح الإعدادات», the join waiting for it); the zone
// line by 003:T136 (`ZoneLines`).
//
// 003:T112 (SRS FR-POSTPONE-5, DEC-90): a postponed session says, under its status, which party
// postponed it and why, from `sessions.get`'s `postponement` (`PostponementLine`).
//
// 006:T030 (B-FA; SRS DEC-118; FR-756; the owner's Q-10 (a) of 2026-12-01): an assessment both parties
// agreed did not happen keeps `cancelled_by_agreement`; from `notHeldAgreed` its status reads «لم تتم
// (باتفاق الطرفين)» with its reason, «سبب عدم انعقادها: …» (`AgreedNotHeldLines`; the owner's string 18
// of 2026-12-01, string 19, who agreed and when, removed).
//
// 002:T241 (diff C G1, G2; frames st82, st83, st99, te0, te2): the rows «الحلقة» (the enrollment's track
// and the session's place in it, which each role's wrapper hands over; `sessions.get` answers
// neither), «الموعد», «المدة»; «في انتظارك» on the counterparty while they are in the room; the
// microphone's warning in the warning tone; a teacher titled «الشيخ» or «المعلمة» (T235).
// 002:T266 (PR #185 r1 m10): a session with a result opened here (an old notification) goes to its past
// page (`pastRoute`), as its row opens it; one that can no longer be joined draws no «دخول الحلقة».
import type { ListedSession, SessionNotHeldAgreed, SessionsGetOutput } from '@ijazah/contracts';
import { type Href, router, useLocalSearchParams } from 'expo-router';
import { type ReactNode, useEffect } from 'react';
import { View } from 'react-native';

import {
  Badge,
  Banner,
  Button,
  Card,
  List,
  ListRow,
  NavHeader,
  PersonHead,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { errorCodeOf } from '../../../../lib/client';
import { openPage } from '../../../../lib/navigate';
import { avatarNameOf, type PartyRole, usePartyName, useTeacherName } from '../../../../lib/party';
import { initialOf } from '../../account';
import { enrollmentProgress, hasPastPage } from '../../enrollment-details/progress';
import { PostponementLine } from '../../postponement';
import { ReportEntry } from '../../reports';
import { StackScreen } from '../../screen';
import { LoadingRows, NotLoaded } from '../../states';
import { useSessionRead } from '../api';
import { ZoneLines } from '../components/ZoneLines';
import type { Access } from '../permissions';
import { type PreSession, SESSION_STATUS_LABEL, usePreSession } from '../pre-session';

/** The route's `id`, or '' when the link carries none. */
function useSessionParam(): string {
  const params = useLocalSearchParams<{ id: string }>();
  return typeof params.id === 'string' ? params.id : '';
}

/** 002:T241: what «الحلقة» reads of the session's enrollment. */
export interface PreSessionEnrollment {
  readonly sessions: readonly ListedSession[];
  readonly summary: {
    readonly track: 'recitation' | 'ijazah_track';
    readonly sessionCount: number;
  };
}

const TRACK: Readonly<Record<PreSessionEnrollment['summary']['track'], MessageKey>> = {
  recitation: 'common.track.recitation',
  ijazah_track: 'common.track.ijazahTrack',
};

export function PreSessionScreen({
  counterpartyRole,
  roomRoute,
  enrollment,
  pastRoute,
  children,
}: {
  /** Whose stand-in a deleted counterparty takes: the student meets a teacher, and the reverse. */
  readonly counterpartyRole: PartyRole;
  /** The role's room route, opened with the session's id. */
  readonly roomRoute: string;
  /** Undefined until the role's wrapper has read it: the row waits, the join does not. */
  readonly enrollment?: PreSessionEnrollment | undefined;
  /** The past page of the role's enrollment, which the session with a result opens. */
  readonly pastRoute?: ((session: SessionsGetOutput) => Href) | undefined;
  /** The role's panels, drawn after the rows once the session is read (B41, Q1 (a)). */
  readonly children?: ReactNode;
}) {
  const t = useT();
  const sessionId = useSessionParam();
  const read = useSessionRead(sessionId);
  const me = useMe();
  const header = <Header />;
  const zone = me.data?.timezone;
  const viewer = counterpartyRole === 'teacher' ? 'student' : 'teacher';
  const listed = enrollment?.sessions.find((one) => one.sessionId === sessionId);
  const past =
    read.data !== undefined &&
    read.data.status !== 'scheduled' &&
    listed !== undefined &&
    hasPastPage(listed, viewer)
      ? pastRoute?.(read.data)
      : undefined;
  const leaving = past !== undefined;
  useEffect(() => {
    if (past !== undefined) router.replace(past);
  }, [leaving]);
  if (leaving) {
    return (
      <StackScreen header={header}>
        <LoadingRows />
      </StackScreen>
    );
  }
  if (read.data === undefined || zone === undefined) {
    const notFound = sessionId === '' || errorCodeOf(read.error) === 'NOT_FOUND';
    return (
      <StackScreen header={header}>
        {notFound ? (
          <Text tone="muted">{t('session.pre.unavailable')}</Text>
        ) : (
          <NotLoaded
            failed={read.isError || me.isError}
            error={read.error ?? me.error}
            onRetry={() => {
              if (read.isError) void read.refetch();
              if (me.isError) void me.refetch();
            }}
          />
        )}
      </StackScreen>
    );
  }
  return (
    <Loaded
      session={read.data}
      viewerZone={zone}
      counterpartyRole={counterpartyRole}
      roomRoute={roomRoute}
      enrollment={enrollment}
    >
      {children}
    </Loaded>
  );
}

/** The screen's header; the report's entry once the session is read (005:T021). */
function Header({ trailing }: { readonly trailing?: ReactNode }) {
  const t = useT();
  return (
    <NavHeader
      title={t('session.pre.title')}
      back={{ kind: 'back', onPress: () => router.back() }}
      {...(trailing === undefined ? {} : { trailing })}
    />
  );
}

function Loaded({
  session,
  viewerZone,
  counterpartyRole,
  roomRoute,
  enrollment,
  children,
}: {
  readonly session: SessionsGetOutput;
  readonly viewerZone: string;
  readonly counterpartyRole: PartyRole;
  readonly roomRoute: string;
  readonly enrollment: PreSessionEnrollment | undefined;
  readonly children?: ReactNode;
}) {
  const t = useT();
  const partyName = usePartyName();
  const teacherName = useTeacherName();
  const state = usePreSession(session);
  const party = {
    displayNameOrNull: session.counterparty.displayName,
    deleted: session.counterparty.deleted,
  };
  const name =
    counterpartyRole === 'teacher' ? teacherName(party) : partyName(party, counterpartyRole);
  const header = (
    <Header
      trailing={
        <ReportEntry
          target={{
            userId: session.counterparty.userId,
            role: counterpartyRole,
            name,
            place: { context: 'session', sessionId: session.sessionId },
          }}
        />
      }
    />
  );
  const footer = state.unavailable ? undefined : (
    <View style={{ paddingHorizontal: tokens.layout.gutter, paddingBottom: tokens.space['4'] }}>
      <Button
        label={t('session.pre.join')}
        layout="block"
        disabled={!state.canJoin}
        onPress={() => openPage({ pathname: roomRoute, params: { id: session.sessionId } })}
      />
    </View>
  );
  return (
    <StackScreen header={header} footer={footer}>
      <Card variant="surface">
        <PersonHead
          initials={initialOf(avatarNameOf(party))}
          name={name}
          {...(session.counterpartyInRoom ? { now: t('session.pre.counterpartyInRoom') } : {})}
        />
      </Card>
      {state.unavailable ? (
        <View style={{ gap: tokens.space['2'] }}>
          {session.notHeldAgreed === undefined || session.notHeldAgreed === null ? (
            session.status === 'scheduled' ? null : (
              <Text tone="muted">{t(SESSION_STATUS_LABEL[session.status])}</Text>
            )
          ) : (
            <AgreedNotHeldLines agreed={session.notHeldAgreed} />
          )}
          <PostponementLine
            postponement={session.postponement}
            viewer={counterpartyRole === 'teacher' ? 'student' : 'teacher'}
          />
          <Text tone="muted">{t('session.pre.unavailable')}</Text>
        </View>
      ) : null}
      {state.microphone.access === 'blocked' ? (
        <Banner
          icon={{ name: 'mic-off' }}
          tone="warning"
          title={t('session.pre.permission.noAccess')}
        >
          {t('session.pre.permission.banner')}
        </Banner>
      ) : null}
      <List>
        {enrollment === undefined ? null : (
          <ListRow
            label={t('session.pre.session')}
            value={<Place session={session} enrollment={enrollment} />}
          />
        )}
        <ListRow
          label={t('session.pre.startsAt')}
          value={
            <ZoneLines
              instant={session.startsAt}
              sessionZone={session.timezone}
              viewerZone={viewerZone}
            />
          }
        />
        {state.window === 'before' ? (
          <ListRow
            label={t('session.pre.opensAt')}
            value={
              <ZoneLines
                instant={session.join.opensAt}
                sessionZone={session.timezone}
                viewerZone={viewerZone}
              />
            }
          />
        ) : null}
        <ListRow
          label={t('session.pre.duration')}
          value={t('common.format.duration', { minutes: session.lengthMinutes })}
        />
        {missing(state.microphone.access) ? <MicrophoneRow state={state} /> : null}
        {missing(state.camera.access) ? (
          <ListRow
            label={
              <DeviceLabel name={t('session.pre.camera')} note={t('session.pre.cameraOptional')} />
            }
            value={
              <View style={{ alignItems: 'flex-end', gap: tokens.space['1'] }}>
                <Badge label={t('session.pre.cameraStatus.off')} tone="neutral" pill={false} />
                <Text variant="caption" tone="muted">
                  {t('session.pre.cameraInRoom')}
                </Text>
              </View>
            }
          />
        ) : null}
      </List>
      {children}
    </StackScreen>
  );
}

/**
 * 002:T241: the track with «n من m» (003:T140's one count); the track alone when the enrollment does
 * not list the session.
 */
function Place({
  session,
  enrollment,
}: {
  readonly session: SessionsGetOutput;
  readonly enrollment: PreSessionEnrollment;
}) {
  const t = useT();
  const track = t(TRACK[enrollment.summary.track]);
  const listed = enrollment.sessions.find(({ sessionId }) => sessionId === session.sessionId);
  const place =
    listed === undefined
      ? null
      : enrollmentProgress(enrollment.sessions, enrollment.summary.sessionCount, listed);
  return (
    <Text tone="muted">
      {place === null
        ? track
        : t('session.pre.sessionPlace', { track, n: place.n, total: place.m })}
    </Text>
  );
}

/** «لم تتم (باتفاق الطرفين)» and its reason (Q-10 (a); the owner's string 18). */
function AgreedNotHeldLines({ agreed }: { readonly agreed: SessionNotHeldAgreed }) {
  const t = useT();
  return (
    <>
      <Text tone="muted">{t('session.assessment.agreed')}</Text>
      <Text variant="caption" tone="muted">
        {t('session.assessment.agreedReason', { reason: agreed.reason })}
      </Text>
    </>
  );
}

/**
 * 004:T093 (FR-434 as amended): a device's row is drawn only while its permission is missing; not
 * while the first read is on its way, so a granted device never flashes its row.
 */
const missing = (access: Access | undefined) => access !== undefined && access !== 'granted';

function DeviceLabel({ name, note }: { readonly name: string; readonly note: string }) {
  return (
    <View style={{ gap: tokens.space['1'] }}>
      <Text>{name}</Text>
      <Text variant="caption" tone="muted">
        {note}
      </Text>
    </View>
  );
}

function MicrophoneRow({ state }: { readonly state: PreSession }) {
  const t = useT();
  const { access, ask, openSettings } = state.microphone;
  const value =
    access === 'granted' ? (
      <Badge label={t('session.pre.micStatus.working')} tone="success" />
    ) : access === 'blocked' ? (
      <View style={{ alignItems: 'flex-end', gap: tokens.space['2'] }}>
        <Badge label={t('session.pre.micStatus.denied')} tone="danger" />
        <Button
          label={t('session.pre.permission.openSettings')}
          variant="secondary"
          size="md"
          icon={{ name: 'sliders-horizontal' }}
          onPress={openSettings}
        />
      </View>
    ) : access === undefined ? undefined : (
      <View style={{ alignItems: 'flex-end', gap: tokens.space['2'] }}>
        {access === 'denied' ? (
          <Badge label={t('session.pre.micStatus.denied')} tone="danger" />
        ) : null}
        <Button
          label={t('session.pre.allowMic')}
          variant="secondary"
          size="md"
          icon={{ name: 'mic' }}
          onPress={() => void ask()}
        />
      </View>
    );
  return (
    <ListRow
      label={<DeviceLabel name={t('session.pre.mic')} note={t('session.pre.micRequired')} />}
      value={value}
    />
  );
}
