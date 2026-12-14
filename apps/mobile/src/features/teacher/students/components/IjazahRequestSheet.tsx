// 005:T019 (FR-603, FR-IJAZAH-15, FR-LOC-4; contracts/app-surface.md, `teacher.ijazahRequests.preview`
// and `.send`): the ijazah request's sheet on the teacher's enrollment. First the details: the
// completion date (the teacher's today unless changed, in three lists, `CompletionDateLists`) and the
// certificate's language (Arabic unless chosen); then the certificate as it will be filled, read from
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
import type { IjazahRequestsPreviewOutput } from '@ijazah/contracts';
import { calendarDateOfPicked } from '@ijazah/time/calendar';
import { router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import {
  Banner,
  Button,
  Field,
  List,
  ListRow,
  Segmented,
  Select,
  Sheet,
  SheetScrollView,
  Summary,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { useFormatters } from '../../../../lib/formatters';
import { Chain } from '../../../shared/credentials/components/Chain';
import { SIGNATURE_ROUTE } from '../../signature/navigation';
import { type RequestFailure, requestFailureOf, useIjazahRequestActions } from '../ijazah-request';
import { CompletionDateLists } from './CompletionDateLists';

type Language = 'ar' | 'en';

type Step =
  | { readonly kind: 'details' }
  | { readonly kind: 'date' }
  | { readonly kind: 'preview'; readonly certificate: IjazahRequestsPreviewOutput }
  | { readonly kind: 'chain'; readonly certificate: IjazahRequestsPreviewOutput };

export function IjazahRequestSheet({
  enrollmentId,
  studentName,
  earliest,
  onClose,
}: {
  readonly enrollmentId: string;
  /** The student as the screen names them, for the missing signature's words. */
  readonly studentName: string;
  /** The first day the completion date may be: the enrollment's first session's. */
  readonly earliest: string | undefined;
  readonly onClose: () => void;
}) {
  const t = useT();
  const format = useFormatters();
  const actions = useIjazahRequestActions(enrollmentId);
  const today = calendarDateOfPicked(new Date());
  const [completionDate, setCompletionDate] = useState(today);
  const [language, setLanguage] = useState<Language>('ar');
  const [step, setStep] = useState<Step>({ kind: 'details' });
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<RequestFailure | null>(null);
  const input = { enrollmentId, completionDate, language };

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
    });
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
      ) : step.kind === 'preview' ? (
        <Preview
          certificate={step.certificate}
          language={language}
          onOpenChain={() => {
            setFailure(null);
            setStep({ kind: 'chain', certificate: step.certificate });
          }}
        />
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
          <Field label={t('teacher.ijazahRequest.language')}>
            <Segmented
              accessibilityLabel={t('teacher.ijazahRequest.language')}
              value={language}
              onChange={(value) => setLanguage(value === 'en' ? 'en' : 'ar')}
              options={[
                { value: 'ar', label: t('account.languages.ar') },
                { value: 'en', label: t('account.languages.en') },
              ]}
            />
          </Field>
        </>
      )}
      {failure === null ? null : (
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
      {step.kind === 'preview' ? (
        <View style={{ gap: tokens.space['2'] }}>
          <Button
            label={t('teacher.ijazahRequest.send')}
            layout="block"
            loading={busy}
            disabled={busy}
            onPress={() => void send()}
          />
          <Button
            label={t('common.action.back')}
            layout="block"
            variant="ghost"
            disabled={busy}
            onPress={() => {
              setFailure(null);
              setStep({ kind: 'details' });
            }}
          />
        </View>
      ) : null}
    </Sheet>
  );
}

/** The certificate as `preview` fills it. */
function Preview({
  certificate,
  language,
  onOpenChain,
}: {
  readonly certificate: IjazahRequestsPreviewOutput;
  readonly language: Language;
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
          // The teacher appended (FR-ISNAD-7): the count the certificate prints.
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
          {
            label: t('teacher.ijazahRequest.language'),
            value: t(language === 'en' ? 'account.languages.en' : 'account.languages.ar'),
          },
        ]}
      />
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
