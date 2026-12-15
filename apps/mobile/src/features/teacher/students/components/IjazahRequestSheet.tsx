// 005:T019 (FR-603, FR-IJAZAH-15, FR-LOC-4; contracts/app-surface.md, `teacher.ijazahRequests.preview`
// and `.send`): the ijazah request's sheet on the teacher's enrollment. First the details: the
// completion date (the teacher's today unless changed, in three lists, `CompletionDateLists`; T038,
// SRS DEC-141: no language, certificates are Arabic only); then the certificate as it will be filled, read from
// `preview` (the chain origin first with the teacher last, the riwaya and its tariq, the student's
// certificate name or that the student will be asked for it, the dates); then «إرسال الطلب». A refusal
// of either step is said in the sheet in its own words; a missing signature says so with the way to
// upload one (`teacher.ijazahRequest.blocked.*`). The sheet closes once the request is sent.
// 003:T136 (50ب8; frames «طلب إجازة: البيانات», «السند»): the preview names the chain by its row
// «السند · {n} جيلًا» (the teacher appended, FR-ISNAD-7), which opens the «السند» page in the sheet
// (`Chain`): the riwaya and its tariq first, the chain from its origin, the teacher's line in the
// accent tone with «أنت · يُضاف اسمك عند إصدار الإجازة», the student's certificate name with «تُمنح
// له الإجازة» (لها for a woman teacher's student, the same gender, ADR 0006), and the line «… الإدارة
// وحدها تصحّح السند.»; «رجوع» goes back to the preview.
// T036 (SRS DEC-141; the owner's answer of 2026-12-15; frames «طلب إجازة: المعاينة»): the preview is the
// certificate's own picture, drawn by the server (`previewImage`): a loader with no text and «إرسال»
// held until it comes, then its pages alone, each opening larger. Only when it could not be drawn does
// the text stand in its place, with the certificate's own sentences, the way to load the picture again
// and «إرسال» open. Going back, or closing, stops the wait. Under the picture (the owner's answer of
// 2026-12-15) the line «… الإدارة وحدها تصحّح السند.» with the row «السند», which opens the page above;
// coming back shows the same picture, not asked for again. The text has the row alone: its line is on
// the page.
import type { IjazahRequestsPreviewOutput, TeacherStudentsGetOutput } from '@ijazah/contracts';
import { calendarDateOfPicked } from '@ijazah/time/calendar';
import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Image, ScrollView, useWindowDimensions, View } from 'react-native';

import {
  Banner,
  Button,
  Card,
  Field,
  List,
  ListRow,
  Select,
  Sheet,
  SheetScrollView,
  Spinner,
  Summary,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useLocale, useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { useFormatters } from '../../../../lib/formatters';
import { Chain } from '../../../shared/credentials/components/Chain';
import { SIGNATURE_ROUTE } from '../../signature/navigation';
import {
  isRefusal,
  type RequestFailure,
  requestFailureOf,
  useIjazahRequestActions,
} from '../ijazah-request';
import { CompletionDateLists } from './CompletionDateLists';

type Step =
  | { readonly kind: 'details' }
  | { readonly kind: 'date' }
  | { readonly kind: 'preview'; readonly certificate: IjazahRequestsPreviewOutput }
  | { readonly kind: 'picture'; readonly certificate: IjazahRequestsPreviewOutput }
  | { readonly kind: 'chain'; readonly certificate: IjazahRequestsPreviewOutput };

/** T036: the certificate's picture; `refused` when the server refused the request itself. */
type Picture =
  | { readonly kind: 'loading' }
  | { readonly kind: 'drawn'; readonly pages: readonly string[] }
  | { readonly kind: 'failed' }
  | { readonly kind: 'refused' };

/** An A4 page, as wide as it is high. */
const PAGE_RATIO = 210 / 297;
/** How many times the window's width a page opened larger takes. */
const LARGER = 2;

export function IjazahRequestSheet({
  enrollmentId,
  studentName,
  subject,
  earliest,
  onClose,
}: {
  readonly enrollmentId: string;
  /** The student as the screen names them, for the missing signature's words. */
  readonly studentName: string;
  /** The enrollment's subject, for the picture's label. */
  readonly subject: TeacherStudentsGetOutput['summary']['subject'];
  /** The first day the completion date may be: the enrollment's first session's. */
  readonly earliest: string | undefined;
  readonly onClose: () => void;
}) {
  const t = useT();
  const format = useFormatters();
  const actions = useIjazahRequestActions(enrollmentId);
  const today = calendarDateOfPicked(new Date());
  const [completionDate, setCompletionDate] = useState(today);
  const [step, setStep] = useState<Step>({ kind: 'details' });
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<RequestFailure | null>(null);
  const [picture, setPicture] = useState<Picture>({ kind: 'loading' });
  const loading = useRef<AbortController | null>(null);
  useEffect(() => () => loading.current?.abort(), []);
  const input = { enrollmentId, completionDate };

  async function attempt(work: () => Promise<void>): Promise<void> {
    setFailure(null);
    setBusy(true);
    try {
      await work();
    } catch (caught: unknown) {
      setFailure(requestFailureOf(caught));
    } finally {
      setBusy(false);
    }
  }

  const preview = () =>
    attempt(async () => {
      setStep({ kind: 'preview', certificate: await actions.preview(input) });
      void loadPicture();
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
  const openChain = (certificate: IjazahRequestsPreviewOutput) => {
    setFailure(null);
    setStep({ kind: 'chain', certificate });
  };
  const send = () =>
    attempt(async () => {
      await actions.send(input);
      onClose();
    });

  return (
    <Sheet open onClose={onClose} title={t('teacher.ijazahRequest.title')} snapPoints={[0.9]}>
      {step.kind === 'date' ? (
        <CompletionDateLists
          initial={completionDate}
          earliest={earliest !== undefined && earliest < today ? earliest : today}
          latest={today}
          onDone={(date) => {
            setCompletionDate(date);
            setStep({ kind: 'details' });
          }}
        />
      ) : step.kind === 'chain' ? (
        <ChainPage
          certificate={step.certificate}
          studentName={studentName}
          onBack={() => setStep({ kind: 'preview', certificate: step.certificate })}
        />
      ) : step.kind === 'picture' ? (
        <LargePicture
          pages={picture.kind === 'drawn' ? picture.pages : []}
          certificate={step.certificate}
          subject={subject}
          onBack={() => setStep({ kind: 'preview', certificate: step.certificate })}
        />
      ) : step.kind === 'preview' ? (
        <SheetScrollView>
          <View style={{ gap: tokens.space['4'] }}>
            {picture.kind === 'loading' ? (
              <PictureLoading />
            ) : picture.kind === 'drawn' ? (
              <>
                {picture.pages.map((page, index) => (
                  <Card
                    key={index}
                    onPress={() => setStep({ kind: 'picture', certificate: step.certificate })}
                  >
                    <PagePicture
                      page={page}
                      certificate={step.certificate}
                      subject={subject}
                      width="100%"
                    />
                  </Card>
                ))}
                <Text variant="caption" tone="muted">
                  {t('teacher.ijazahRequest.previewNote')}
                </Text>
                <Text variant="caption" tone="muted">
                  {t('teacher.ijazahRequest.chainCorrection')}
                </Text>
                <List>
                  <ListRow
                    label={t('teacher.ijazahRequest.chain')}
                    onPress={() => openChain(step.certificate)}
                  />
                </List>
              </>
            ) : (
              <>
                {picture.kind === 'failed' ? (
                  <Banner icon={{ name: 'alert-circle' }} tone="warning">
                    <View style={{ gap: tokens.space['2'] }}>
                      <Text>{t('common.state.loadError')}</Text>
                      <Button
                        label={t('common.action.retry')}
                        variant="secondary"
                        disabled={busy}
                        onPress={() => void loadPicture()}
                      />
                    </View>
                  </Banner>
                ) : null}
                <Preview
                  certificate={step.certificate}
                  onOpenChain={() => openChain(step.certificate)}
                />
              </>
            )}
            {failure === null ? null : (
              <Failure failure={failure} studentName={studentName} onUpload={onClose} />
            )}
            <View style={{ gap: tokens.space['2'] }}>
              <Button
                label={t('teacher.ijazahRequest.send')}
                layout="block"
                loading={busy}
                disabled={busy || picture.kind === 'loading'}
                onPress={() => void send()}
              />
              <Button
                label={t('common.action.back')}
                layout="block"
                variant="ghost"
                disabled={busy}
                onPress={() => {
                  loading.current?.abort();
                  setFailure(null);
                  setStep({ kind: 'details' });
                }}
              />
            </View>
          </View>
        </SheetScrollView>
      ) : (
        <>
          <Field label={t('teacher.ijazahRequest.completionDate')}>
            <Select
              label={t('teacher.ijazahRequest.completionDate')}
              value={format.calendarDate(completionDate)}
              onPress={() => {
                setFailure(null);
                setStep({ kind: 'date' });
              }}
            />
          </Field>
        </>
      )}
      {failure === null || step.kind === 'preview' ? null : (
        <Failure failure={failure} studentName={studentName} onUpload={onClose} />
      )}
      {step.kind === 'details' ? (
        <Button
          label={t('teacher.ijazahRequest.preview')}
          layout="block"
          loading={busy}
          disabled={busy}
          onPress={() => void preview()}
        />
      ) : null}
    </Sheet>
  );
}

/** T036: the picture's place while the server draws it. */
function PictureLoading() {
  const t = useT();
  return (
    <>
      <Card>
        <View
          style={{
            aspectRatio: PAGE_RATIO,
            alignItems: 'center',
            justifyContent: 'center',
            gap: tokens.space['3'],
          }}
        >
          <Spinner />
          <Text tone="muted">{t('teacher.ijazahRequest.previewLoading')}</Text>
        </View>
      </Card>
      <Text variant="caption" tone="muted">
        {t('teacher.ijazahRequest.previewLoadingNote')}
      </Text>
    </>
  );
}

/** One page of the certificate, said to a screen reader by what it grants. */
function PagePicture({
  page,
  certificate,
  subject,
  width,
}: {
  readonly page: string;
  readonly certificate: IjazahRequestsPreviewOutput;
  readonly subject: TeacherStudentsGetOutput['summary']['subject'];
  readonly width: number | '100%';
}) {
  const t = useT();
  const locale = useLocale();
  return (
    <Image
      accessible
      accessibilityLabel={t('teacher.ijazahRequest.previewAlt', {
        student: certificate.studentName ?? t('teacher.ijazahRequest.studentMissing'),
        subject: locale === 'ar' ? subject.nameAr : subject.nameEn,
        riwaya: certificate.riwaya,
        teacher: certificate.teacherName,
      })}
      source={{ uri: `data:image/png;base64,${page}` }}
      resizeMode="contain"
      style={{ width, aspectRatio: PAGE_RATIO }}
    />
  );
}

/** T036: the pages at twice the window's width, read by moving over them. */
function LargePicture({
  pages,
  certificate,
  subject,
  onBack,
}: {
  readonly pages: readonly string[];
  readonly certificate: IjazahRequestsPreviewOutput;
  readonly subject: TeacherStudentsGetOutput['summary']['subject'];
  readonly onBack: () => void;
}) {
  const t = useT();
  const { width } = useWindowDimensions();
  return (
    <SheetScrollView>
      <View style={{ gap: tokens.space['4'] }}>
        <ScrollView horizontal>
          <View>
            {pages.map((page, index) => (
              <PagePicture
                key={index}
                page={page}
                certificate={certificate}
                subject={subject}
                width={width * LARGER}
              />
            ))}
          </View>
        </ScrollView>
        <Button label={t('common.action.back')} layout="block" variant="ghost" onPress={onBack} />
      </View>
    </SheetScrollView>
  );
}

/** The certificate as `preview` fills it, in words: shown when its picture could not be drawn. */
function Preview({
  certificate,
  onOpenChain,
}: {
  readonly certificate: IjazahRequestsPreviewOutput;
  readonly onOpenChain: () => void;
}) {
  const t = useT();
  const format = useFormatters();
  const riwaya = useRiwayaLine(certificate);
  return (
    <>
      <List>
        <ListRow
          label={t('teacher.ijazahRequest.chain')}
          // The teacher appended (FR-ISNAD-7).
          value={t('common.unit.generations', { count: certificate.chain.length })}
          onPress={onOpenChain}
        />
      </List>
      <Summary
        rows={[
          { label: t('teacher.ijazahRequest.riwaya'), value: riwaya },
          {
            label: t('teacher.ijazahRequest.student'),
            value: certificate.studentName ?? t('teacher.ijazahRequest.studentMissing'),
          },
          {
            label: t('teacher.ijazahRequest.completionDate'),
            value: format.calendarDate(certificate.dates.completionDate),
          },
          {
            label: t('teacher.ijazahRequest.issueDate'),
            value: format.calendarDate(certificate.dates.issueDate),
          },
        ]}
      />
      {/* T036: the certificate's own sentences, from the function the certificate prints. */}
      <Text tone="danger">{certificate.words.chainLine}</Text>
      <Text>
        {`${certificate.words.beforeName}${certificate.studentName ?? '……'}${certificate.words.afterName}`}
      </Text>
    </>
  );
}

/** The riwaya and its tariq, as the certificate prints them. */
function useRiwayaLine(certificate: IjazahRequestsPreviewOutput): string {
  const t = useT();
  return certificate.tariq === null
    ? certificate.riwaya
    : t('teacher.ijazahRequest.riwayaValue', {
        riwaya: certificate.riwaya,
        tariq: certificate.tariq,
      });
}

/**
 * 003:T136: the «السند» page of the request: the chain as the certificate prints it, the teacher
 * last (`preview`'s chain ends with them, FR-ISNAD-7), then the student it is granted to.
 */
function ChainPage({
  certificate,
  studentName,
  onBack,
}: {
  readonly certificate: IjazahRequestsPreviewOutput;
  readonly studentName: string;
  readonly onBack: () => void;
}) {
  const t = useT();
  const me = useMe();
  const riwaya = useRiwayaLine(certificate);
  // The chain's last generation is the teacher, appended by the server.
  const generations = certificate.chain
    .slice(0, -1)
    .map((names, index) => ({ position: index + 1, names }));
  return (
    <SheetScrollView>
      <View style={{ gap: tokens.space['4'] }}>
        <Chain
          generations={generations}
          holder={certificate.teacherName}
          holderNote={t('teacher.ijazahRequest.chainHolderNote')}
          riwaya={riwaya}
          recipient={{
            name: certificate.studentName ?? studentName,
            note: t('teacher.ijazahRequest.chainRecipientNote', {
              gender: me.data?.gender ?? 'male',
            }),
          }}
        />
        <Text variant="caption" tone="muted">
          {t('teacher.ijazahRequest.chainCorrection')}
        </Text>
        <Button label={t('common.action.back')} layout="block" variant="ghost" onPress={onBack} />
      </View>
    </SheetScrollView>
  );
}

/** A refusal in the sheet; a missing signature with the way to upload one. */
function Failure({
  failure,
  studentName,
  onUpload,
}: {
  readonly failure: RequestFailure;
  readonly studentName: string;
  readonly onUpload: () => void;
}) {
  const t = useT();
  if (!('kind' in failure)) {
    return (
      <Banner icon={{ name: 'alert-circle' }} tone="danger">
        {t(failure.key, failure.values)}
      </Banner>
    );
  }
  return (
    <Banner icon={{ name: 'alert-circle' }} tone="warning">
      <View style={{ gap: tokens.space['2'] }}>
        <Text weight="bold">{t('teacher.ijazahRequest.blocked.title')}</Text>
        <Text>{t('teacher.ijazahRequest.blocked.text', { student: studentName })}</Text>
        <Button
          label={t('teacher.ijazahRequest.blocked.upload')}
          variant="secondary"
          onPress={() => {
            onUpload();
            router.push(SIGNATURE_ROUTE);
          }}
        />
      </View>
    </Banner>
  );
}
