// 005:T019, T036, 003:T136 (FR-603, FR-IJAZAH-15; SRS DEC-141): what the ijazah request's pages draw of
// the certificate. Its picture, drawn by the server (`previewImage`): a loader with no text until it
// comes, then its pages alone, each opening larger; the text in its place, with the certificate's own
// sentences, only when it could not be drawn. The chain (`Chain`): the riwaya and its tariq first, the
// chain from its origin, the teacher's line in the accent tone with «أنت · يُضاف اسمك عند إصدار الإجازة»,
// the student's certificate name with «تُمنح له الإجازة» (لها for a woman teacher's student, the same
// gender, ADR 0006), and the line «… الإدارة وحدها تصحّح السند.».
// 002:T240 (diff D #34 to #37): drawn on the pages of `screens/IjazahRequest.tsx`, no longer in a sheet;
// the chain opens with where it comes from, the teacher titled.
import type { IjazahRequestsPreviewOutput, TeacherStudentsGetOutput } from '@ijazah/contracts';
import { Image, ScrollView, useWindowDimensions, View } from 'react-native';

import { Card, List, ListRow, Note, Spinner, Summary, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useLocale, useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { useFormatters } from '../../../../lib/formatters';
import { useTeacherTitle } from '../../../../lib/party';
import { Chain } from '../../../shared/credentials/components/Chain';

/** An A4 page, as wide as it is high. */
const PAGE_RATIO = 210 / 297;
/** How many times the window's width a page opened larger takes. */
const LARGER = 2;

/** T036: the picture's place while the server draws it. */
export function PictureLoading() {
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
          <Spinner size="sm" />
          <Text variant="callout" tone="muted">
            {t('teacher.ijazahRequest.previewLoading')}
          </Text>
        </View>
      </Card>
      <Note>{t('teacher.ijazahRequest.previewLoadingNote')}</Note>
    </>
  );
}

/** What stands for a name `preview` did not give: withheld from the teacher, or not entered yet. */
export function missingNameKey({
  studentNameWithheld,
}: Pick<IjazahRequestsPreviewOutput, 'studentNameWithheld'>): MessageKey {
  return studentNameWithheld === true
    ? 'teacher.ijazahRequest.studentWithheld'
    : 'teacher.ijazahRequest.studentMissing';
}

/** One page of the certificate, said to a screen reader by what it grants. */
export function PagePicture({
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
        student: certificate.studentName ?? t(missingNameKey(certificate)),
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
export function LargePicture({
  pages,
  certificate,
  subject,
}: {
  readonly pages: readonly string[];
  readonly certificate: IjazahRequestsPreviewOutput;
  readonly subject: TeacherStudentsGetOutput['summary']['subject'];
}) {
  const { width } = useWindowDimensions();
  return (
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
  );
}

/** The certificate as `preview` fills it, in words: shown when its picture could not be drawn. */
export function PreviewText({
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
            value: certificate.studentName ?? t(missingNameKey(certificate)),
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
export function useRiwayaLine(certificate: IjazahRequestsPreviewOutput): string {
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
export function RequestChain({
  certificate,
  studentName,
}: {
  readonly certificate: IjazahRequestsPreviewOutput;
  readonly studentName: string;
}) {
  const t = useT();
  const me = useMe();
  const titled = useTeacherTitle();
  const riwaya = useRiwayaLine(certificate);
  // The chain's last generation is the teacher, appended by the server.
  const generations = certificate.chain
    .slice(0, -1)
    .map((names, index) => ({ position: index + 1, names }));
  return (
    <>
      <Text tone="muted">
        {t('teacher.ijazahRequest.chainIntro', { teacher: titled(certificate.teacherName) })}
      </Text>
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
      <Note>{t('teacher.ijazahRequest.chainCorrection')}</Note>
    </>
  );
}
