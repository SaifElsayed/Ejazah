// T043 of specs/004-sessions (FR-463 to FR-466, FR-494; R-MOBILE-12; R-320): the student's remedy
// on the session's screen, composed by the student's session wrapper in the screen's one slot (the
// note under T041, Q1 (a)). It reads the session through `sessions.get` (the screen's own read, from
// the cache) and draws what `remedy.ts` says of it: the proposal and the choice window's close, a
// pending counter-proposal and its answer window's close, each in its own zone and the viewer's
// (`ZoneLines`), then the actions the remedy offers, each opening its sheet. Nothing for a session
// with no remedy, nor for a status the parties never see.
//
// 003:T133 of specs/003-booking (SRS DEC-111, FR-MAKEUP-3 as amended): a remedy on the teacher's
// make-up times draws the choice window's close and its occurrences (`MakeupTimes`), booked at once;
// a `proposal` remedy is drawn as before.
//
// PR #164 r1 Minor 3: on a `disputed` session an open remedy is one line that it waits for the
// ruling, with no picker and no button (`studentRemedyShown` reads the session's `status`).
//
// 002:T239 (diff B #50; st130): a remedy on the make-up times is «موعد التعويض»'s own content: the session it
// stands for and why, the times, and by when to choose, in the student's zone.
import type { RemedyView, SessionsGetOutput } from '@ijazah/contracts';
import { useState } from 'react';

import { Button, Card, List, ListRow, Text } from '../../../../design/primitives';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { useFormatters } from '../../../../lib/formatters';
import { useTeacherName } from '../../../../lib/party';
import { useSessionRead } from '../../../shared/room';
import { ZoneLines } from '../../../shared/room/components/ZoneLines';
import { type StudentRemedyShown, studentRemedyShown } from '../remedy';
import { AcceptSheet } from './AcceptSheet';
import { CounterSheet } from './CounterSheet';
import { MakeupTimes } from './MakeupTimes';

export function StudentRemedyPanel({ sessionId }: { readonly sessionId: string }) {
  const session = useSessionRead(sessionId).data;
  const viewerZone = useMe().data?.timezone;
  const remedy = session?.remedy;
  if (session === undefined || remedy === undefined || viewerZone === undefined) return null;
  const shown = studentRemedyShown(remedy, session.status);
  if (shown === undefined) return null;
  if (shown.picksMakeupTime) {
    return <MakeupChoice session={session} remedy={remedy} viewerZone={viewerZone} />;
  }
  return <Panel session={session} remedy={remedy} shown={shown} viewerZone={viewerZone} />;
}

/** 002:T239 (st130): the missed session, the make-up times, and the last day to choose. */
function MakeupChoice({
  session,
  remedy,
  viewerZone,
}: {
  readonly session: SessionsGetOutput;
  readonly remedy: RemedyView;
  readonly viewerZone: string;
}) {
  const t = useT();
  const format = useFormatters();
  const teacherName = useTeacherName();
  const closes = remedy.choiceClosesAt;
  return (
    <>
      <Card variant="surface">
        <Text variant="headline">
          {t('student.makeupTimes.instead', {
            date: format.weekdayDate(session.startsAt, viewerZone),
          })}
        </Text>
        <Text tone="muted">
          {session.status === 'teacher_no_show'
            ? t('student.makeupTimes.teacherAbsent', {
                teacher: teacherName({
                  displayNameOrNull: session.counterparty.displayName,
                  deleted: session.counterparty.deleted,
                }),
              })
            : t('student.makeupTimes.notHeld')}
        </Text>
      </Card>
      <MakeupTimes session={session} viewerZone={viewerZone} />
      <Text variant="caption" tone="muted">
        {t('student.makeupTimes.text', {
          date: t('common.format.dateTime', {
            date: format.weekdayDate(closes, viewerZone),
            time: format.time(closes, viewerZone),
          }),
        })}
      </Text>
    </>
  );
}

// T111 of specs/003-booking (DEC-84): a make-up only, so no refund's button or sheet.
type Opened = 'accept' | 'counter';

function Panel({
  session,
  remedy,
  shown,
  viewerZone,
}: {
  readonly session: SessionsGetOutput;
  readonly remedy: RemedyView;
  readonly shown: StudentRemedyShown;
  readonly viewerZone: string;
}) {
  const t = useT();
  const [opened, setOpened] = useState<Opened | null>(null);
  const close = () => setOpened(null);
  const { proposal, counter } = remedy;
  return (
    <Card variant="surface">
      <Text variant="headline">{t('student.remedy.title')}</Text>
      <Text tone="muted">{t(shown.text)}</Text>
      {shown.open ? (
        <List>
          {proposal === undefined ? null : (
            <ListRow
              label={t('student.remedy.proposal')}
              value={
                <ZoneLines
                  instant={proposal.startsAt}
                  sessionZone={proposal.timezone}
                  viewerZone={viewerZone}
                />
              }
            />
          )}
          <ListRow
            label={t('student.remedy.choiceClosesAt')}
            value={
              <ZoneLines
                instant={remedy.choiceClosesAt}
                sessionZone={session.timezone}
                viewerZone={viewerZone}
              />
            }
          />
          {shown.counterPending && counter !== undefined ? (
            <ListRow
              label={t('student.remedy.counter')}
              value={
                <ZoneLines
                  instant={counter.startsAt}
                  sessionZone={counter.timezone}
                  viewerZone={viewerZone}
                />
              }
            />
          ) : null}
          {shown.counterPending && counter !== undefined ? (
            <ListRow
              label={t('student.remedy.answerClosesAt')}
              value={
                <ZoneLines
                  instant={counter.answerClosesAt}
                  sessionZone={session.timezone}
                  viewerZone={viewerZone}
                />
              }
            />
          ) : null}
        </List>
      ) : null}
      {shown.canAccept ? (
        <Button
          label={t('student.remedy.accept')}
          layout="block"
          onPress={() => setOpened('accept')}
        />
      ) : null}
      {shown.canCounter ? (
        <Button
          label={t('student.remedy.proposeOther')}
          variant="secondary"
          layout="block"
          onPress={() => setOpened('counter')}
        />
      ) : null}
      {opened === 'accept' && proposal !== undefined ? (
        <AcceptSheet
          session={session}
          proposal={proposal}
          withdrawsCounter={shown.counterPending}
          viewerZone={viewerZone}
          onClose={close}
        />
      ) : null}
      {opened === 'counter' ? (
        <CounterSheet session={session} viewerZone={viewerZone} onClose={close} />
      ) : null}
    </Card>
  );
}
