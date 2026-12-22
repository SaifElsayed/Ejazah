// T058 (FR-152, FR-AUTH-9, FR-VERIFY-3 to FR-VERIFY-6): the application's standing on one screen,
// in each drawn state, as `teacher.application.get` answers it. In review: received, and the
// timeline (sent with its date and subject count, the review, the verification call, the decision);
// a document asked for adds the warning card that opens the request. Rejected: the reviewer's note
// with its date and the way to reapply (FR-155). Approved: `ApplicationApproved`, shown once
// (`approvedShown`), then the tabs. With no application yet, the first step; a banned account never
// reaches this screen (the guard lands it on the restricted screen, FR-137). T074: the identity
// request's card comes first while the account is under one.
//
// T098 (App Store 5.1.1(v)): with the tabs closed, «حذف الحساب» at the foot of each answered state
// (in review, a document asked for, rejected), the outlined danger button, opens the teacher's
// deletion (T084); the approved screen leads to the tabs, whose account has its own.
//
// 002:T243 (diff D #8–#11; frames te9–te11, te14): received, a card with its glyph and no badge; the
// timeline under «مراحل الطلب»; a document asked for, a row that opens the request. Rejected: a card
// with its lede, «ملاحظة المشرف» over the note, and at the foot «التقديم مرة أخرى» and «تواصل مع الدعم».
import { Redirect, router } from 'expo-router';
import { useState } from 'react';
import { View } from 'react-native';

import {
  AppHeader,
  Banner,
  Button,
  Card,
  IconButton,
  IconTile,
  List,
  ListRow,
  Section,
  Skeleton,
  StickyFooter,
  Text,
  Timeline,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { useFormatters } from '../../../../lib/formatters';
import { IdentityRequestCard, SignOutSheet } from '../../../shared/account';
import { useWriteToSupport } from '../../../shared/account/support';
import { StackScreen, TabScreen } from '../../../shared/screen';
import { NotLoaded, OfflineNotice } from '../../../shared/states';
import { DELETE_ACCOUNT_TEACHER_ROUTE } from '../../account/navigation';
import { useApplicationStatus } from '../api';
import { startApplication } from '../draft';
import { ApplicationApproved } from './ApplicationApproved';

/** An instant as the status screen dates it: the full date in the account's zone. */
export function useApplicationDate(): (instant: string | undefined) => string | undefined {
  const me = useMe();
  const format = useFormatters();
  const zone = me.data?.timezone;
  return (instant) =>
    instant === undefined || zone === undefined ? undefined : format.fullDate(instant, zone);
}

/** «ملاحظة المشرف»: the reviewer's words, and under them who wrote and when. */
export function ReviewerNote({
  note,
  decidedOn,
}: {
  readonly note: string | undefined;
  readonly decidedOn: string | undefined;
}) {
  const t = useT();
  return (
    <Section title={t('teacher.application.rejected.noteTitle')}>
      <Card>
        {note === undefined ? null : <Text variant="callout">{note}</Text>}
        <Text variant="caption" tone="muted">
          {decidedOn === undefined
            ? t('common.reviewTeam.from')
            : t('common.reviewTeam.fromOn', { date: decidedOn })}
        </Text>
      </Card>
    </Section>
  );
}

export function ApplicationStatus() {
  const t = useT();
  const me = useMe();
  const application = useApplicationStatus();
  const dated = useApplicationDate();
  const support = useWriteToSupport();
  const [signingOut, setSigningOut] = useState(false);
  const answer = application.data;

  if (answer?.status === 'not_started') return <Redirect href="/(teacher)/application/subjects" />;
  if (answer?.status === 'approved') return <ApplicationApproved />;

  const header = (
    <AppHeader
      title={t('teacher.application.status.title')}
      actions={
        me.data === undefined ? undefined : (
          <IconButton
            icon={{ name: 'log-out' }}
            accessibilityLabel={t('common.action.signOut')}
            onPress={() => setSigningOut(true)}
          />
        )
      }
    />
  );
  const body = (
    <>
      {answer === undefined ? null : <OfflineNotice onRetry={() => void application.refetch()} />}
      <IdentityRequestCard />
      {answer === undefined ? (
        <NotLoaded
          failed={application.isError}
          error={application.error}
          onRetry={() => void application.refetch()}
          loading={<Skeleton shape="block" />}
        />
      ) : answer.status === 'rejected' ? (
        <View style={{ gap: tokens.space['5'] }}>
          <Card>
            <IconTile icon={{ name: 'circle-x', size: 'sm' }} tone="warning" size="sm" round />
            <Text variant="title-3">{t('teacher.application.rejected.heading')}</Text>
            <Text tone="muted">{t('teacher.application.rejected.lede')}</Text>
          </Card>
          <ReviewerNote note={answer.note} decidedOn={dated(answer.decidedAt)} />
          {support.failure === null ? null : (
            <Banner icon={{ name: 'alert-circle' }} tone="danger">
              {t(support.failure.key, support.failure.values)}
            </Banner>
          )}
        </View>
      ) : (
        <View style={{ gap: tokens.space['5'] }}>
          <Card>
            <IconTile icon={{ name: 'hourglass', size: 'sm' }} tone="primary" size="sm" round />
            <Text variant="title-3">{t('teacher.application.status.receivedTitle')}</Text>
            <Text tone="muted">{t('teacher.application.status.receivedText')}</Text>
          </Card>
          {answer.status === 'needs_document' ? (
            <List>
              <ListRow
                leading={
                  <IconTile
                    icon={{ name: 'file-text', size: 'sm' }}
                    tone="warning"
                    size="sm"
                    round
                  />
                }
                label={
                  <View style={{ gap: tokens.space['1'] }}>
                    <Text weight="medium">{t('teacher.application.status.moreInfoCard')}</Text>
                    <Text variant="caption" tone="muted">
                      {t('teacher.application.status.moreInfoOpen')}
                    </Text>
                  </View>
                }
                onPress={() => router.push('/(teacher)/application/more-info')}
              />
            </List>
          ) : null}
          <Section title={t('teacher.application.status.timeline.a11y')}>
            <Timeline
              items={[
                {
                  title: t('teacher.application.status.timeline.submitted'),
                  ...(answer.submittedAt === undefined || answer.subjectCount === undefined
                    ? {}
                    : {
                        meta: t('teacher.application.status.timeline.submittedMeta', {
                          date: dated(answer.submittedAt) ?? '',
                          count: answer.subjectCount,
                        }),
                      }),
                  state: 'done',
                },
                {
                  title: t('teacher.application.status.timeline.review'),
                  state: answer.callRecorded ? 'done' : 'current',
                },
                {
                  title: t('teacher.application.status.timeline.call'),
                  ...(answer.callRecorded
                    ? {}
                    : { meta: t('teacher.application.status.timeline.callMeta') }),
                  state: answer.callRecorded ? 'done' : 'pending',
                },
                {
                  title: t('teacher.application.status.timeline.decision'),
                  state: answer.callRecorded ? 'current' : 'pending',
                },
              ]}
            />
          </Section>
        </View>
      )}
      {answer === undefined ? null : <DeleteAccountAction />}
      {me.data === undefined ? null : (
        <SignOutSheet
          open={signingOut}
          method={me.data.signInMethod}
          onClose={() => setSigningOut(false)}
        />
      )}
    </>
  );
  // Rejected, its two ways on sit at the foot of the screen; every other state is one scroll.
  if (answer?.status !== 'rejected') return <TabScreen header={header}>{body}</TabScreen>;
  return (
    <StackScreen
      header={header}
      footer={
        <StickyFooter>
          <Button
            label={t('teacher.application.rejected.applyAgain')}
            layout="block"
            onPress={() => {
              startApplication('reapply');
              router.push('/(teacher)/application/subjects');
            }}
          />
          <Button
            label={t('teacher.application.rejected.support')}
            variant="ghost"
            layout="block"
            onPress={support.write}
          />
        </StickyFooter>
      }
    >
      {body}
    </StackScreen>
  );
}

/** «حذف الحساب» for an applicant, whose tabs and account are closed (T098). */
export function DeleteAccountAction() {
  const t = useT();
  return (
    <Button
      label={t('teacher.account.deleteAccount')}
      variant="danger"
      size="md"
      layout="block"
      onPress={() => router.push(DELETE_ACCOUNT_TEACHER_ROUTE)}
    />
  );
}
