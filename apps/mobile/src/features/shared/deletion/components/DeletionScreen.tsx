// T084 (FR-140, ADR 0015 D1): the frame both deletion screens draw (DeleteAccount and
// DeleteAccountTeacher): the nav header, the warning banner, «ما يُحذف» with its x marks and «ما
// يبقى» with its checks, the typed word with its hint, then the danger button, disabled until the
// word is either language's, and «إلغاء». The danger button opens the role's last confirmation
// (`sheet`) with the word the contract takes. Each role passes its own copy, so the student and the
// teacher trees never share a sentence by accident.
//
// R1 T206 (SRS DEC-136; frame «حذف الحساب»): the deletion closes the account at once and erases it
// when the grace ends, so the banner and the deleted and kept lists give way to two lines saying so,
// with no number the server did not give; then the word, its hint that a new sign-in follows, and
// the button.
//
// 002:T234 (frames st119, st121; E's te70, te71): the page reads `account.deletionCheck` as it opens.
// No refusal: the two lines name the erase day the server gave (in the account's zone), then «نحتفظ
// ببعض البيانات…» with the privacy policy's link, the word and the danger button alone (the back
// arrow leaves). A refusal: the page itself is blocked before any typing: the circle-x hero, «لا
// يمكن حذف حسابك الآن», the role's count sentence and its hint, «تواصل مع الدعم» and «رجوع». A
// failed read (an older server) keeps the undated lines, and the sheet's refusal stays the fallback.
import type { DeletionCheckOutput, MeOutput } from '@ijazah/contracts';
import { router } from 'expo-router';
import { type ReactNode, useState } from 'react';
import { View } from 'react-native';

import {
  Banner,
  Button,
  Field,
  Input,
  NavHeader,
  StateHero,
  StickyFooter,
  Text,
  TextLink,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { isolate, useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { type ErrorMessage, genericErrorKey } from '../../../../lib/error-message';
import { useFormatters } from '../../../../lib/formatters';
import { AccountLoading } from '../../account';
import { StackScreen } from '../../screen';
import { NotLoaded } from '../../states';
import {
  confirmationOf,
  type DeletionConfirmation,
  useAccountDeletion,
  useDeletionCheck,
} from '../api';

export interface DeletionCopy {
  readonly title: string;
  readonly confirmLabel: string;
  readonly confirmHint: string;
  readonly submit: string;
  /** 002:T234: the role's sentence for its ongoing enrollments («مع طلابك» for a teacher). */
  readonly ongoing: (count: number) => string;
}

type Sheet = (props: {
  readonly confirmation: DeletionConfirmation;
  readonly me: MeOutput;
  readonly onClose: () => void;
}) => ReactNode;

type Refusal = NonNullable<DeletionCheckOutput['refusal']>;

/** The privacy policy's mark in «نحتفظ ببعض البيانات…», where its link goes. */
const PRIVACY_LINK = '\u0001';

export function DeletionScreen({
  copy,
  onLeave,
  sheet,
}: {
  readonly copy: DeletionCopy;
  /** Back and «رجوع»: where the role's account tab is. */
  readonly onLeave: () => void;
  /** The role's last confirmation, open once the word is typed and the button pressed. */
  readonly sheet: Sheet;
}) {
  const me = useMe();
  const check = useDeletionCheck();
  const account = me.data;
  const header = <NavHeader title={copy.title} back={{ kind: 'back', onPress: onLeave }} />;
  if (account === undefined || check.isPending) {
    return (
      <StackScreen header={header}>
        <NotLoaded
          failed={me.isError}
          error={me.error}
          onRetry={() => void me.refetch()}
          loading={<AccountLoading />}
        />
      </StackScreen>
    );
  }
  const refusal = check.data?.refusal ?? null;
  if (refusal !== null) {
    return <Blocked header={header} refusal={refusal} copy={copy} onLeave={onLeave} />;
  }
  return (
    <Confirming
      header={header}
      copy={copy}
      account={account}
      erasesAt={check.data?.erasesAt ?? null}
      sheet={sheet}
    />
  );
}

function Confirming({
  header,
  copy,
  account,
  erasesAt,
  sheet,
}: {
  readonly header: ReactNode;
  readonly copy: DeletionCopy;
  readonly account: MeOutput;
  /** The erase day the server gave, or null when the read failed. */
  readonly erasesAt: string | null;
  readonly sheet: Sheet;
}) {
  const t = useT();
  const format = useFormatters();
  const [typed, setTyped] = useState('');
  const [confirming, setConfirming] = useState<DeletionConfirmation | null>(null);
  const confirmation = confirmationOf(typed);
  // `translate` isolates the value (T109), so the split keeps the mark with its isolates.
  const kept = t('account.delete.keptByLaw', { privacy: PRIVACY_LINK }).split(
    new RegExp(`(${isolate(PRIVACY_LINK)})`),
  );
  return (
    <StackScreen
      header={header}
      footer={
        <StickyFooter>
          <Button
            label={copy.submit}
            variant="danger"
            layout="block"
            disabled={confirmation === null}
            onPress={() => setConfirming(confirmation)}
          />
        </StickyFooter>
      }
    >
      <View style={{ gap: tokens.space['3'] }}>
        <Text>
          {erasesAt === null
            ? t('account.delete.grace.closes')
            : t('account.delete.grace.closesOn', {
                date: format.fullDate(erasesAt, account.timezone),
              })}
        </Text>
        <Text variant="callout">
          {t(
            erasesAt === null
              ? 'account.delete.grace.cancelBefore'
              : 'account.delete.grace.cancelBeforeDay',
          )}
        </Text>
        {/* The sentence is one template; the link sits where its placeholder is (R-MOBILE-8). */}
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center' }}>
          {kept.map((piece, at) =>
            piece === isolate(PRIVACY_LINK) ? (
              <TextLink
                key={at}
                label={t('account.privacy')}
                variant="strong"
                onPress={() => router.push('/privacy')}
              />
            ) : piece === '' ? null : (
              <Text key={at} variant="callout" tone="muted">
                {piece}
              </Text>
            ),
          )}
        </View>
      </View>
      <Field label={copy.confirmLabel} hint={copy.confirmHint}>
        <Input value={typed} onChangeText={setTyped} />
      </Field>
      {confirming === null
        ? null
        : sheet({ confirmation: confirming, me: account, onClose: () => setConfirming(null) })}
    </StackScreen>
  );
}

function Blocked({
  header,
  refusal,
  copy,
  onLeave,
}: {
  readonly header: ReactNode;
  readonly refusal: Refusal;
  readonly copy: DeletionCopy;
  readonly onLeave: () => void;
}) {
  const t = useT();
  const deletion = useAccountDeletion();
  const [failure, setFailure] = useState<ErrorMessage | null>(null);
  const { count } = refusal;
  const ongoing = refusal.cause === 'active_enrollments';

  async function writeToSupport(): Promise<void> {
    setFailure(null);
    try {
      await deletion.contactSupport();
    } catch (caught: unknown) {
      setFailure(genericErrorKey(caught, 'common.state.actionError'));
    }
  }

  return (
    <StackScreen
      header={header}
      footer={
        <StickyFooter>
          <Button
            label={t('account.restricted.contactSupport')}
            layout="block"
            onPress={() => void writeToSupport()}
          />
          <Button
            label={t('common.action.back')}
            variant="ghost"
            layout="block"
            onPress={onLeave}
          />
        </StickyFooter>
      }
    >
      <StateHero
        icon="circle-x"
        tone="warning"
        title={t('account.delete.blocked.title')}
        lede={
          ongoing
            ? copy.ongoing(count)
            : t('account.delete.blocked.pendingIjazahRequests', { count })
        }
      />
      <Text variant="caption" tone="muted" align="center">
        {t(
          ongoing
            ? 'account.delete.blocked.activeEnrollmentsHint'
            : 'account.delete.blocked.pendingIjazahRequestsHint',
          { count },
        )}
      </Text>
      {failure === null ? null : (
        <Banner icon={{ name: 'alert-circle' }} tone="danger">
          {t(failure.key, failure.values)}
        </Banner>
      )}
    </StackScreen>
  );
}
