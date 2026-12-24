// T041 of specs/004-sessions (FR-456, FR-458, FR-494, FR-495; US3 acceptance 1 to 3; SRS FR-CANCEL-1
// to FR-CANCEL-4): a session's request on its screen, the same for both roles but for who names a
// time (R-MOBILE-3; the note under T041, Q1 (a)): each role's session wrapper places it in the session
// screen's slot, saying which role it views as (`viewer`). The hooks and the server decide; this draws.
//
// 004:T090 (SRS DEC-132; FR-456 to FR-459, FR-495 as amended, FR-515; the owner's decisions of
// 2026-12-09 to 2026-12-12): the request is «طلب نقل حلقة واحدة». The control is shown while
// `useCancellationRequestShown` says so and the switch is on (`useMoveRequestOn`), disabled with why
// (`useMoveUnavailable`, T114) while `moveOptions` answers that none may be sent. Its sheet: the student picks
// the new time from the teacher's free make-up times (`MakeupOptionPicker`, the remedy's list), «القديم»
// and «الجديد» drawn once one is picked; the teacher's names none. The line says what follows and the
// notice and weekly count the server answers. One key per opening and per pick, kept for that pick's
// retry. A pending request: the requester's own words naming the other party by the viewer's own
// gender (Q2 (أ)), the old and new times, and when it lapses; the counterparty's «طلب نقل حلقة من
// {name}» (a deleted party's stand-in), the times, «ردّ قبل …» in the viewer's zone, and «قبول ونقل
// الحلقة» or the decline, the student picking the time first on the teacher's request. A pending
// request is shown expired from its lapse by the phone's clock (T065); an answered one says its answer,
// a declined one telling its requester who declined. Refusals in the screen's words or through
// `genericErrorKey` (`cancellationRefusal`); a time no longer free drops the pick.
import {
  type MakeupOption,
  type MeOutput,
  MOVE_REQUEST_NO_REASON_TEXT,
  type SessionsGetOutput,
} from '@ijazah/contracts';
import * as Crypto from 'expo-crypto';
import { useState } from 'react';
import { View } from 'react-native';

import { Button, Card, Note, Sheet, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import type { ErrorMessage } from '../../../../lib/error-message';
import { useFormatters } from '../../../../lib/formatters';
import { usePartyName, useTeacherName } from '../../../../lib/party';
import { useSessionRead } from '../../room/api';
import { ZoneLines } from '../../room/components/ZoneLines';
import { NotLoaded } from '../../states';
import { type CancellationView, useCancellationShownExpired } from '../cancellation';
import {
  cancellationAnswerShown,
  cancellationRefusal,
  declinedByKey,
  moveTimeTaken,
  settledRequestKey,
  useAnswerRequest,
  useCancellationRequestShown,
  useRequestCancellation,
} from '../cancellation-request';
import { makeupOptionId } from '../makeup-option';
import { useMoveOptions, useMoveRequestOn, useMoveUnavailable } from '../move-request';
import { MakeupOptionPicker } from './MakeupOptionPicker';

/** Which role the panel is viewed as: the student names the new time, the teacher never. */
export type CancellationViewer = 'student' | 'teacher';

type Gender = MeOutput['gender'];

interface Viewing {
  readonly session: SessionsGetOutput;
  readonly viewer: CancellationViewer;
  readonly viewerZone: string;
  readonly gender: Gender;
}

/** The session's move request panel, from `sessions.get` for `sessionId`; nothing until it is read. */
export function CancellationPanel({
  sessionId,
  viewer,
}: {
  readonly sessionId: string;
  readonly viewer: CancellationViewer;
}) {
  const read = useSessionRead(sessionId);
  const me = useMe().data;
  if (read.data === undefined || me === undefined) return null;
  return <Loaded session={read.data} viewer={viewer} viewerZone={me.timezone} gender={me.gender} />;
}

function Loaded(viewing: Viewing) {
  const shownByClock = useCancellationRequestShown(viewing.session);
  const moveOn = useMoveRequestOn();
  const requestShown = shownByClock && moveOn;
  const { cancellation } = viewing.session;
  if (cancellation === undefined && !requestShown) return null;
  return (
    <Card variant="surface">
      {cancellation === undefined ? null : (
        <RequestState {...viewing} cancellation={cancellation} />
      )}
      {requestShown ? <RequestControl {...viewing} /> : null}
    </Card>
  );
}

/** «القديم» and «الجديد»: the session's time and the new one, each in its zone and the viewer's. */
function OldAndNew({
  session,
  moved,
  viewerZone,
}: {
  readonly session: SessionsGetOutput;
  readonly moved: { readonly startsAt: string; readonly timezone: string };
  readonly viewerZone: string;
}) {
  const t = useT();
  return (
    <View style={{ gap: tokens.space['2'] }}>
      <View style={{ gap: tokens.space['1'] }}>
        <Text variant="caption" tone="muted">
          {t('session.cancellation.old')}
        </Text>
        <ZoneLines
          instant={session.startsAt}
          sessionZone={session.timezone}
          viewerZone={viewerZone}
        />
      </View>
      <View style={{ gap: tokens.space['1'] }}>
        <Text variant="caption" weight="medium">
          {t('session.cancellation.new')}
        </Text>
        <ZoneLines instant={moved.startsAt} sessionZone={moved.timezone} viewerZone={viewerZone} />
      </View>
    </View>
  );
}

/** The student's list of the teacher's free times, and «القديم» / «الجديد» once one is picked. */
function MoveTimes({
  session,
  viewerZone,
  picked,
  onPick,
}: {
  readonly session: SessionsGetOutput;
  readonly viewerZone: string;
  readonly picked: MakeupOption | undefined;
  readonly onPick: (option: MakeupOption) => void;
}) {
  const t = useT();
  const options = useMoveOptions(session.sessionId);
  const listed = options.data?.options;
  return (
    <View style={{ gap: tokens.space['2'] }}>
      <Text weight="medium">{t('session.cancellation.pick')}</Text>
      {listed === undefined ? (
        <NotLoaded
          failed={options.isError}
          error={options.error}
          onRetry={() => void options.refetch()}
        />
      ) : listed.length === 0 ? (
        <Text tone="muted">{t('session.cancellation.unavailable')}</Text>
      ) : (
        <MakeupOptionPicker
          options={listed}
          viewerZone={viewerZone}
          picked={picked}
          onPick={onPick}
        />
      )}
      {picked === undefined ? null : (
        <OldAndNew session={session} moved={picked} viewerZone={viewerZone} />
      )}
    </View>
  );
}

function RequestState({
  cancellation,
  ...viewing
}: Viewing & { readonly cancellation: CancellationView }) {
  const t = useT();
  const partyName = usePartyName();
  const teacherName = useTeacherName();
  const { session, viewer, viewerZone, gender } = viewing;
  const expired = useCancellationShownExpired(cancellation);
  const settled = settledRequestKey(session.status, cancellation.status, expired);
  if (settled !== undefined) {
    const declined =
      settled === 'session.cancellation.declined' ||
      settled === 'session.cancellation.declinedOnly';
    return (
      <Text tone="muted">
        {declined && cancellation.requestedByMe ? t(declinedByKey(viewer), { gender }) : t(settled)}
      </Text>
    );
  }
  const party = {
    displayNameOrNull: session.counterparty.displayName,
    deleted: session.counterparty.deleted,
  };
  const requester = viewer === 'student' ? teacherName(party) : partyName(party, 'student');
  return (
    <View style={{ gap: tokens.space['2'] }}>
      <Text weight="medium">
        {cancellation.requestedByMe
          ? t(
              viewer === 'student'
                ? 'session.cancellation.pending.mine'
                : 'session.cancellation.pending.mineToStudent',
              { gender },
            )
          : t('session.cancellation.pending.theirs', { name: requester })}
      </Text>
      {/* 004:T090: the server's fixed text for a request sent with no reason draws no line. */}
      {cancellation.reason === MOVE_REQUEST_NO_REASON_TEXT ? null : (
        <Text tone="muted">
          {t('session.cancellation.reason', { reason: cancellation.reason })}
        </Text>
      )}
      {cancellation.requested === undefined ? null : (
        <OldAndNew session={session} moved={cancellation.requested} viewerZone={viewerZone} />
      )}
      {cancellation.requestedByMe ? (
        <View style={{ gap: tokens.space['1'] }}>
          <Text variant="caption">{t('session.cancellation.expiresAt')}</Text>
          <ZoneLines
            instant={cancellation.expiresAt}
            sessionZone={session.timezone}
            viewerZone={viewerZone}
          />
        </View>
      ) : null}
      {cancellationAnswerShown(cancellation) ? (
        <Answer {...viewing} cancellation={cancellation} />
      ) : null}
    </View>
  );
}

function Answer({
  cancellation,
  ...viewing
}: Viewing & { readonly cancellation: CancellationView }) {
  const t = useT();
  const format = useFormatters();
  const { session, viewer, viewerZone } = viewing;
  const answers = useAnswerRequest(session);
  // The teacher's request names no time: the student picks it on accepting (FR-515).
  const picks = viewer === 'student' && cancellation.requested === undefined;
  const [picked, setPicked] = useState<MakeupOption | undefined>(undefined);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | undefined>(undefined);
  async function answer(accept: boolean): Promise<void> {
    if (accept && picks && picked === undefined) return;
    setBusy(true);
    setFailure(undefined);
    try {
      await answers.answer(cancellation.requestId, accept, accept && picks ? picked : undefined);
    } catch (caught: unknown) {
      setFailure(cancellationRefusal(caught));
      if (moveTimeTaken(caught)) setPicked(undefined);
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={{ gap: tokens.space['2'] }}>
      <Text variant="caption" tone="muted">
        {t('session.cancellation.ifAnswer')}
      </Text>
      <Text variant="caption" tone="muted">
        {t('session.cancellation.answerBy', {
          date: format.weekdayDate(cancellation.expiresAt, viewerZone),
          time: format.time(cancellation.expiresAt, viewerZone),
        })}
      </Text>
      {picks ? (
        <MoveTimes session={session} viewerZone={viewerZone} picked={picked} onPick={setPicked} />
      ) : null}
      {failure === undefined ? null : <Text tone="danger">{t(failure.key, failure.values)}</Text>}
      <View style={{ flexDirection: 'row', gap: tokens.space['2'] }}>
        <Button
          label={t('session.cancellation.accept')}
          layout="grow"
          disabled={busy || (picks && picked === undefined)}
          onPress={() => void answer(true)}
        />
        <Button
          label={t('session.cancellation.decline')}
          variant="secondary"
          layout="grow"
          disabled={busy}
          onPress={() => void answer(false)}
        />
      </View>
    </View>
  );
}

/** One opening of the sheet: its key, and the time picked (the student's), each pick a new key. */
interface Opening {
  readonly key: string;
  readonly picked?: MakeupOption;
}

function RequestControl({ session, viewer, viewerZone, gender }: Viewing) {
  const t = useT();
  const requests = useRequestCancellation(session);
  const options = useMoveOptions(session.sessionId);
  const [opening, setOpening] = useState<Opening | null>(null);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<ErrorMessage | undefined>(undefined);
  const unavailable = useMoveUnavailable()(options.data, viewerZone);
  const picks = viewer === 'student';
  const close = () => {
    setOpening(null);
    setFailure(undefined);
  };
  function pick(option: MakeupOption): void {
    const current = opening?.picked;
    if (current !== undefined && makeupOptionId(current) === makeupOptionId(option)) return;
    setFailure(undefined);
    setOpening({ key: Crypto.randomUUID(), picked: option });
  }
  async function send(): Promise<void> {
    if (opening === null || (picks && opening.picked === undefined)) return;
    setBusy(true);
    setFailure(undefined);
    try {
      await requests.request(picks ? opening.picked : undefined, opening.key);
      setOpening(null);
    } catch (caught: unknown) {
      setFailure(cancellationRefusal(caught));
      if (moveTimeTaken(caught)) setOpening({ key: opening.key });
    } finally {
      setBusy(false);
    }
  }
  return (
    <View style={{ gap: tokens.space['2'] }}>
      <Button
        label={t('session.cancellation.request')}
        variant="secondary"
        layout="block"
        disabled={unavailable !== undefined}
        onPress={() => {
          setFailure(undefined);
          setOpening({ key: Crypto.randomUUID() });
        }}
      />
      {unavailable === undefined ? null : <Note>{unavailable}</Note>}
      {opening === null ? null : (
        <Sheet open onClose={close} title={t('session.cancellation.request')}>
          <View style={{ gap: tokens.space['3'] }}>
            {picks ? (
              <MoveTimes
                session={session}
                viewerZone={viewerZone}
                picked={opening.picked}
                onPick={pick}
              />
            ) : null}
            <Text tone="muted">
              {t(
                picks
                  ? 'session.cancellation.sheet.ifTeacherAgrees'
                  : 'session.cancellation.sheet.ifStudentAgrees',
                { gender },
              )}
            </Text>
            {options.data === undefined ? null : (
              <Note>
                {t('session.cancellation.sheet.rules', {
                  hours: options.data.noticeHours,
                  perWeek: options.data.perWeek,
                })}
              </Note>
            )}
            {failure === undefined ? null : (
              <Text tone="danger">{t(failure.key, failure.values)}</Text>
            )}
            <Button
              label={t('session.cancellation.form.send')}
              layout="block"
              disabled={busy || (picks && opening.picked === undefined)}
              onPress={() => void send()}
            />
          </View>
        </Sheet>
      )}
    </View>
  );
}
