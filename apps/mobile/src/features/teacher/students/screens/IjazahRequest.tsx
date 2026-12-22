// 005:T019 (FR-603, FR-IJAZAH-15, FR-LOC-4; contracts/app-surface.md, `teacher.ijazahRequests.preview`,
// `.previewImage` and `.send`): the ijazah request of an ended ijazah-track enrollment.
// 002:T240 (diff D #34 to #39; frames te37 to te42): a page of its own, no longer a sheet, in two steps.
// «البيانات»: the student, the name on the certificate, the riwaya and the chain, all read from `preview`,
// and the completion date, the day of the last session held unless changed (`CompletionDateLists`).
// «المعاينة»: the certificate's picture (T036) or its text when it could not be drawn, «إرسال الطلب» held
// until either. «السند» opens from both steps. Then a result: «أُرسل طلب الإجازة», or «أضف توقيعك أولًا»
// when the server finds no signature, whichever call it refused. Any other refusal is said on its step.
// The frame's «سنُعلمك عند صدور القرار» is not said: no notification of it is sent (R-HONEST).
// The steps are one route's, so the picture is kept while the chain is read; the phone's back goes one
// step back. Going back to the details, or leaving, stops the wait for the picture.
import type { IjazahRequestsSendOutput, TeacherStudentsGetOutput } from '@ijazah/contracts';
import { calendarDateOfPicked } from '@ijazah/time/calendar';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { BackHandler, View } from 'react-native';

import {
  Avatar,
  Banner,
  Button,
  Card,
  List,
  ListRow,
  NavHeader,
  ResultScreen,
  Sheet,
  Skeleton,
  StepHeader,
  StickyFooter,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { useFormatters } from '../../../../lib/formatters';
import { avatarNameOf, usePartyName } from '../../../../lib/party';
import { StackScreen } from '../../../shared/screen';
import { NotLoaded } from '../../../shared/states';
import { failedSinceMount, useAnsweredSinceMount } from '../../../shared/states/fresh';
import { SIGNATURE_ROUTE } from '../../signature/navigation';
import { enrollmentQueryKey, isEnrollmentId, useTeacherEnrollment } from '../api';
import { CompletionDateLists } from '../components/CompletionDateLists';
import {
  LargePicture,
  PagePicture,
  PictureLoading,
  PreviewText,
  RequestChain,
  useRiwayaLine,
} from '../components/IjazahRequestPages';
import { initialOf } from '../components/StudentRow';
import {
  isRefusal,
  type RequestFailure,
  requestFailureOf,
  useIjazahPreview,
  useIjazahRequestActions,
} from '../ijazah-request';

export function IjazahRequest() {
  const params = useLocalSearchParams<{ enrollmentId: string }>();
  const enrollmentId = typeof params.enrollmentId === 'string' ? params.enrollmentId : '';
  const valid = isEnrollmentId(enrollmentId);
  const query = useTeacherEnrollment(enrollmentId);
  const answered = useAnsweredSinceMount(query, enrollmentQueryKey(enrollmentId));
  const enrollment = answered ? query.data : undefined;
  if (enrollment === undefined) {
    return (
      <StackScreen header={<RequestHeader onBack={() => router.back()} />}>
        <NotLoaded
          failed={!valid || failedSinceMount(query, answered)}
          error={query.error}
          onRetry={() => {
            if (valid) void query.refetch();
          }}
        />
      </StackScreen>
    );
  }
  return <RequestPages enrollment={enrollment} />;
}

type Step =
  | { readonly kind: 'details' }
  | { readonly kind: 'preview' }
  | { readonly kind: 'picture' }
  | { readonly kind: 'chain'; readonly from: 'details' | 'preview' }
  | {
      readonly kind: 'sent';
      readonly status: IjazahRequestsSendOutput['status'];
      readonly at: string;
    };

/** T036: the certificate's picture; `refused` when the server refused the request itself. */
type Picture =
  | { readonly kind: 'loading' }
  | { readonly kind: 'drawn'; readonly pages: readonly string[] }
  | { readonly kind: 'failed' }
  | { readonly kind: 'refused' };

function RequestPages({ enrollment }: { readonly enrollment: TeacherStudentsGetOutput }) {
  const t = useT();
  const partyName = usePartyName();
  const { enrollmentId } = enrollment;
  const actions = useIjazahRequestActions(enrollmentId);
  const today = calendarDateOfPicked(new Date());
  const earliest = enrollment.sessions[0]?.localDate;
  const last = lastHeld(enrollment);
  const [completionDate, setCompletionDate] = useState(
    last !== undefined && last.localDate < today ? last.localDate : today,
  );
  const [choosing, setChoosing] = useState(false);
  const [step, setStep] = useState<Step>({ kind: 'details' });
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<RequestFailure | null>(null);
  const [picture, setPicture] = useState<Picture>({ kind: 'loading' });
  const loading = useRef<AbortController | null>(null);
  useEffect(() => () => loading.current?.abort(), []);
  const input = { enrollmentId, completionDate };
  const read = useIjazahPreview(input);
  const certificate = read.data;
  const readFailure =
    certificate === undefined && read.isError ? requestFailureOf(read.error) : null;
  const shown = failure ?? readFailure;
  const student = partyName(enrollment.student, 'student');
  const { subject } = enrollment.summary;

  /** One step back, or out of the request from its details. */
  function goBack(): void {
    if (step.kind === 'chain') return setStep({ kind: step.from });
    if (step.kind === 'picture') return setStep({ kind: 'preview' });
    if (step.kind === 'preview') {
      if (busy) return;
      loading.current?.abort();
      setFailure(null);
      return setStep({ kind: 'details' });
    }
    router.back();
  }
  const inside = step.kind !== 'details' && step.kind !== 'sent' && !isUnsigned(shown);
  useEffect(() => {
    if (!inside) return undefined;
    const listening = BackHandler.addEventListener('hardwareBackPress', () => {
      goBack();
      return true;
    });
    return () => listening.remove();
  });

  /** Asks for the picture; an answer to a wait already stopped changes nothing. */
  async function loadPicture(): Promise<void> {
    loading.current?.abort();
    const wait = new AbortController();
    loading.current = wait;
    setFailure(null);
    setPicture({ kind: 'loading' });
    try {
      const { pages } = await actions.previewImage(input, wait.signal);
      if (!wait.signal.aborted)
        setPicture(pages === null ? { kind: 'failed' } : { kind: 'drawn', pages });
    } catch (caught: unknown) {
      if (wait.signal.aborted) return;
      if (isRefusal(caught)) setFailure(requestFailureOf(caught));
      setPicture({ kind: isRefusal(caught) ? 'refused' : 'failed' });
    }
  }

  async function send(): Promise<void> {
    setFailure(null);
    setBusy(true);
    try {
      const { status } = await actions.send(input);
      setStep({ kind: 'sent', status, at: new Date().toISOString() });
    } catch (caught: unknown) {
      setFailure(requestFailureOf(caught));
    } finally {
      setBusy(false);
    }
  }

  if (isUnsigned(shown)) return <Unsigned student={student} />;
  if (step.kind === 'sent') {
    return (
      <Sent student={student} riwaya={certificate?.riwaya} status={step.status} at={step.at} />
    );
  }
  if (certificate !== undefined && step.kind === 'chain') {
    return (
      <StackScreen
        header={
          <NavHeader
            title={t('teacher.ijazahRequest.chain')}
            back={{ kind: 'back', onPress: goBack }}
          />
        }
      >
        <RequestChain certificate={certificate} studentName={student} />
      </StackScreen>
    );
  }
  if (certificate !== undefined && step.kind === 'picture') {
    return (
      <StackScreen
        header={
          <NavHeader
            title={t('teacher.ijazahRequest.steps.preview')}
            back={{ kind: 'back', onPress: goBack }}
          />
        }
      >
        <LargePicture
          pages={picture.kind === 'drawn' ? picture.pages : []}
          certificate={certificate}
          subject={subject}
        />
      </StackScreen>
    );
  }
  if (certificate !== undefined && step.kind === 'preview') {
    const openChain = () => setStep({ kind: 'chain', from: 'preview' });
    return (
      <StackScreen
        header={<RequestHeader current={2} onBack={goBack} />}
        footer={
          <StickyFooter>
            <Button
              label={t('teacher.ijazahRequest.send')}
              layout="block"
              loading={busy}
              disabled={busy || picture.kind === 'loading'}
              onPress={() => void send()}
            />
          </StickyFooter>
        }
      >
        {picture.kind === 'loading' ? (
          <PictureLoading />
        ) : picture.kind === 'drawn' ? (
          <>
            {picture.pages.map((page, index) => (
              <Card key={index} onPress={() => setStep({ kind: 'picture' })}>
                <PagePicture page={page} certificate={certificate} subject={subject} width="100%" />
              </Card>
            ))}
            <Text variant="caption" tone="muted">
              {t('teacher.ijazahRequest.previewNote')}
            </Text>
            <Text variant="caption" tone="muted">
              {t('teacher.ijazahRequest.chainCorrection')}
            </Text>
            <List>
              <ListRow label={t('teacher.ijazahRequest.chain')} onPress={openChain} />
            </List>
          </>
        ) : (
          <>
            {picture.kind === 'failed' ? (
              <ReadAgain disabled={busy} onRetry={() => void loadPicture()} />
            ) : null}
            <PreviewText certificate={certificate} onOpenChain={openChain} />
          </>
        )}
        <Refused failure={failure} />
      </StackScreen>
    );
  }
  return (
    <StackScreen
      header={<RequestHeader current={1} onBack={goBack} />}
      footer={
        <StickyFooter>
          <Button
            label={t('teacher.ijazahRequest.next')}
            layout="block"
            // Another date's details are still being read: the last ones are only kept in sight.
            disabled={certificate === undefined || read.isPlaceholderData}
            onPress={() => {
              setStep({ kind: 'preview' });
              void loadPicture();
            }}
          />
        </StickyFooter>
      }
    >
      <Details
        enrollment={enrollment}
        student={student}
        certificate={certificate}
        reading={read.isPending}
        completionDate={completionDate}
        onChain={() => setStep({ kind: 'chain', from: 'details' })}
        onDate={() => setChoosing(true)}
      />
      {read.isError && certificate === undefined && !isRefusal(read.error) ? (
        <ReadAgain disabled={read.isFetching} onRetry={() => void read.refetch()} />
      ) : (
        <Refused failure={readFailure} />
      )}
      {choosing ? (
        <Sheet
          open
          onClose={() => setChoosing(false)}
          title={t('teacher.ijazahRequest.completionDate')}
        >
          <CompletionDateLists
            initial={completionDate}
            earliest={earliest !== undefined && earliest < today ? earliest : today}
            latest={today}
            onDone={(date) => {
              setCompletionDate(date);
              setChoosing(false);
            }}
          />
        </Sheet>
      ) : null}
    </StackScreen>
  );
}

/** The last session that counts as held, whose day the completion date starts on. */
function lastHeld(enrollment: TeacherStudentsGetOutput) {
  return enrollment.sessions.findLast(({ counts, status }) => counts ?? status === 'done');
}

function isUnsigned(failure: RequestFailure | null): boolean {
  return failure !== null && 'kind' in failure;
}

/** «طلب إجازة» with its arrow and, once read, its two steps. */
function RequestHeader({
  current,
  onBack,
}: {
  readonly current?: 1 | 2;
  readonly onBack: () => void;
}) {
  const t = useT();
  return (
    <>
      <NavHeader
        title={t('teacher.ijazahRequest.title')}
        back={{ kind: 'back', onPress: onBack }}
      />
      {current === undefined ? null : (
        <StepHeader
          steps={[
            t('teacher.ijazahRequest.steps.details'),
            t('teacher.ijazahRequest.steps.preview'),
          ]}
          current={current}
        />
      )}
    </>
  );
}

/** te37: the student, then what is printed on the certificate, and where each comes from. */
function Details({
  enrollment,
  student,
  certificate,
  reading,
  completionDate,
  onChain,
  onDate,
}: {
  readonly enrollment: TeacherStudentsGetOutput;
  readonly student: string;
  readonly certificate: Certificate | undefined;
  readonly reading: boolean;
  readonly completionDate: string;
  readonly onChain: () => void;
  readonly onDate: () => void;
}) {
  const t = useT();
  const format = useFormatters();
  // The student's gender is the teacher's own (ADR 0006).
  const gender = useMe().data?.gender ?? 'male';
  const last = lastHeld(enrollment);
  return (
    <>
      <Card>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: tokens.space['3'] }}>
          <Avatar initials={initialOf(avatarNameOf(enrollment.student))} size="lg" />
          <View style={{ flex: 1, minWidth: 0, gap: tokens.space['1'] }}>
            <Text variant="headline">{student}</Text>
            {last === undefined ? null : (
              <Text variant="caption" tone="muted">
                {t('teacher.ijazahRequest.enrollmentMeta', {
                  track: t('common.track.ijazahTrack'),
                  count: enrollment.summary.sessionCount,
                  date: format.date(last.startsAt, last.timezone),
                })}
              </Text>
            )}
          </View>
        </View>
      </Card>
      {reading ? <Skeleton shape="block" /> : null}
      <List>
        {certificate === undefined ? null : (
          <CertificateRows certificate={certificate} onChain={onChain} />
        )}
        <ListRow
          label={t('teacher.ijazahRequest.completionDate')}
          value={format.calendarDate(completionDate)}
          onPress={onDate}
        />
      </List>
      {certificate === undefined ? null : (
        <Text variant="caption" tone="muted">
          {certificate.studentName === null
            ? t('teacher.ijazahRequest.detailsNoteNoName')
            : t('teacher.ijazahRequest.detailsNote', { gender })}
        </Text>
      )}
    </>
  );
}

type Certificate = NonNullable<ReturnType<typeof useIjazahPreview>['data']>;

function CertificateRows({
  certificate,
  onChain,
}: {
  readonly certificate: Certificate;
  readonly onChain: () => void;
}) {
  const t = useT();
  const riwaya = useRiwayaLine(certificate);
  return (
    <>
      <TwoLines
        title={t('teacher.ijazahRequest.student')}
        line={certificate.studentName ?? t('teacher.ijazahRequest.studentMissing')}
      />
      <TwoLines title={t('teacher.ijazahRequest.riwaya')} line={riwaya} />
      <ListRow
        label={t('teacher.ijazahRequest.chain')}
        // The teacher appended (FR-ISNAD-7).
        value={t('common.unit.generations', { count: certificate.chain.length })}
        onPress={onChain}
      />
    </>
  );
}

/** A row whose value may be long (a full name, a riwaya with its tariq): under its label. */
function TwoLines({ title, line }: { readonly title: string; readonly line: string }) {
  return (
    <ListRow
      label={
        <View style={{ flex: 1, minWidth: 0, gap: tokens.space.half }}>
          <Text variant="caption" tone="muted">
            {title}
          </Text>
          <Text>{line}</Text>
        </View>
      }
    />
  );
}

/** A read that did not answer, with the way to ask again. */
function ReadAgain({
  disabled,
  onRetry,
}: {
  readonly disabled: boolean;
  readonly onRetry: () => void;
}) {
  const t = useT();
  return (
    <Banner icon={{ name: 'alert-circle' }} tone="warning">
      <View style={{ gap: tokens.space['2'] }}>
        <Text>{t('common.state.loadError')}</Text>
        <Button
          label={t('common.action.retry')}
          variant="secondary"
          disabled={disabled}
          onPress={onRetry}
        />
      </View>
    </Banner>
  );
}

/** A refusal in its own words; a missing signature has its own page (`Unsigned`). */
function Refused({ failure }: { readonly failure: RequestFailure | null }) {
  const t = useT();
  return failure === null || 'kind' in failure ? null : (
    <Banner icon={{ name: 'alert-circle' }} tone="danger">
      {t(failure.key, failure.values)}
    </Banner>
  );
}

/** te41: the request sent, and what it asked for. */
function Sent({
  student,
  riwaya,
  status,
  at,
}: {
  readonly student: string;
  readonly riwaya: string | undefined;
  readonly status: IjazahRequestsSendOutput['status'];
  readonly at: string;
}) {
  const t = useT();
  const format = useFormatters();
  const zone = useMe().data?.timezone ?? 'UTC';
  return (
    <ResultScreen
      icon="circle-check"
      tone="primary"
      title={t('teacher.ijazahRequest.sent.title')}
      lede={t('teacher.ijazahRequest.sent.lede')}
      actions={
        <Button
          label={t('teacher.ijazahRequest.sent.backToStudents')}
          layout="block"
          onPress={() => router.navigate('/(teacher)/(tabs)/students')}
        />
      }
    >
      <View accessibilityLabel={t('teacher.ijazahRequest.sent.a11y.summary')}>
        <List>
          <ListRow label={t('teacher.ijazahRequest.sent.student')} value={student} />
          <ListRow
            label={t('teacher.ijazahRequest.sent.track')}
            value={t('common.track.ijazahTrack')}
          />
          {riwaya === undefined ? null : (
            <ListRow label={t('teacher.ijazahRequest.sent.riwaya')} value={riwaya} />
          )}
          <ListRow
            label={t('teacher.ijazahRequest.sent.sentAt')}
            value={t('common.format.dateTime', {
              date: format.date(at, zone),
              time: format.time(at, zone),
            })}
          />
          <ListRow
            label={t('teacher.ijazahRequest.sent.status')}
            value={t(
              status === 'awaiting_student_name'
                ? 'teacher.enrollment.ijazahRequest.awaitingName'
                : 'status.ijazah.pending',
            )}
          />
        </List>
      </View>
    </ResultScreen>
  );
}

/** te42: no signature yet. The upload takes the request's place, so back returns to the enrollment. */
function Unsigned({ student }: { readonly student: string }) {
  const t = useT();
  return (
    <ResultScreen
      icon="pen-line"
      tone="warning"
      title={t('teacher.ijazahRequest.blocked.title')}
      lede={t('teacher.ijazahRequest.blocked.text', { student })}
      actions={
        <Button
          label={t('teacher.ijazahRequest.blocked.upload')}
          layout="block"
          onPress={() => router.replace(SIGNATURE_ROUTE)}
        />
      }
    />
  );
}
