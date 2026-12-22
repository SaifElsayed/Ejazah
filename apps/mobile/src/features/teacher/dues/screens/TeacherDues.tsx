// 003:T105 (SRS DEC-89; ADR 0025 D2; the note under T105 and the owner's «تمام موافق» of 2026-11-17):
// «مستحقاتي», the teacher's own share as `teacher.dues.get` answers it, a tab of the Teacher's bar
// (T198). «عليك» (the owner's «عليه»): his own share of each refund, with the reason when one is
// given. The answer carries no order line and no student's name, and the screen draws none. Amounts
// are the server's, formatted only (`formatPounds`); a total is `@ijazah/money`'s `sumOf`.
//
// 003:T142 (SRS DEC-134, DEC-130, DEC-80; FR-419; the notes items 35, 50ب2, 58): two lists. «قادم
// لك», the parts held and due, nearest first (`ComingRows`): 3, and «عرض الكل» to its own page
// (`ComingDues`, the owner's C2 (ب) of 2026-12-13) when there are more. «وصلك», the paid ones newest
// first, each beside its payout date, 20 a load from `teacher.dues.paid` by its cursor (the owner's
// C1 (أ)). «عليك» only while a deduction stands. The amount card on top (its figure at the hero's
// day size, 50ب2): «قادم لك»'s total, the nearest with its date, and «وصلك». No words on held
// money, the administration's payout, the hours or a complaint, and no percent.
// 002:T246 (diff E G5; frames te52, te53): «قادم لك» as T231's pile of cards (`ComingCards`); the empty
// page's icon is the tab's own.
import type { TeacherDuesDeduction } from '@ijazah/contracts';
import { type Piasters, piasters, sumOf } from '@ijazah/money';
import { router } from 'expo-router';
import { View } from 'react-native';

import {
  AppHeader,
  Badge,
  Button,
  Card,
  EmptyState,
  List,
  ListRow,
  Section,
  Skeleton,
  Text,
} from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useLocale, useT } from '../../../../i18n';
import { useMe } from '../../../../lib/account';
import { formatPounds, useFormatters } from '../../../../lib/formatters';
import { StackScreen } from '../../../shared/screen';
import { NotLoaded, OfflineNotice } from '../../../shared/states';
import { useTeacherDues, useTeacherDuesPaid } from '../api';
import { additionIn, ComingCards, comingOf, DueRow, hasAmount } from '../components/DueRows';
import { COMING_DUES_ROUTE } from '../navigation';
import { reasonKey } from '../words';

/** «قادم لك» before «عرض الكل» (DEC-134: display counts are code constants; the notes item 58). */
const COMING_SHOWN = 3;

export function TeacherDues() {
  const t = useT();
  const locale = useLocale();
  const format = useFormatters();
  const me = useMe();
  const read = useTeacherDues();
  const paidRead = useTeacherDuesPaid();
  const zone = me.data?.timezone ?? 'UTC';
  const pounds = (amount_piasters: Piasters) => formatPounds(amount_piasters, locale);

  const deductionRow = (deduction: TeacherDuesDeduction, index: number) => {
    const reason = reasonKey(deduction.caseReason);
    return (
      <ListRow
        key={`deduction-${index}`}
        label={
          <View style={{ gap: tokens.space['1'] }}>
            <Text variant="body" weight="medium">
              {pounds(piasters(deduction.share_piasters))}
            </Text>
            {reason === undefined ? null : (
              <Text variant="caption" tone="muted">
                {t('money.dues.reasonLine', { reason: t(reason) })}
              </Text>
            )}
          </View>
        }
      />
    );
  };

  const dues = read.data;
  const coming = dues === undefined ? [] : comingOf(dues);
  // 006:T062 (FR-813): an amount not known yet is in no total and is never drawn as 0.
  const known = coming.filter(hasAmount);
  const paid = paidRead.data?.pages.flatMap(({ items }) => items) ?? [];
  const nearest = known[0];
  return (
    <StackScreen
      // T198 (the owner's (a) to lane A2's Q4, 2026-12-13): a tab root, so no back arrow.
      header={<AppHeader title={t('money.dues.title')} />}
    >
      {dues === undefined ? (
        <NotLoaded
          failed={read.isError}
          error={read.error}
          onRetry={() => void read.refetch()}
          loading={<Skeleton shape="block" />}
        />
      ) : (
        <>
          <OfflineNotice onRetry={() => void read.refetch()} />
          {dues.releases.length === 0 && coming.length === 0 ? (
            <EmptyState
              icon={{ name: 'tab-dues' }}
              title={t('money.dues.empty.title')}
              text={t('money.dues.empty.text')}
            />
          ) : (
            <>
              <View testID="dues-amounts">
                <Card>
                  <Text variant="callout" tone="muted">
                    {t('money.dues.coming.title')}
                  </Text>
                  {coming.length > 0 && known.length === 0 ? null : (
                    <Text variant="hero-day" weight="bold">
                      {pounds(sumOf(known.map(({ amount_piasters }) => piasters(amount_piasters))))}
                    </Text>
                  )}
                  {known.length === coming.length ? null : (
                    <Text variant="callout">{t('money.dues.undetermined')}</Text>
                  )}
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space['2'] }}>
                    {nearest?.fallsDueAt === undefined ? null : (
                      <Badge
                        tone="neutral"
                        label={t('money.dues.coming.nearest', {
                          amount: pounds(piasters(nearest.amount_piasters)),
                          date: format.date(nearest.fallsDueAt, zone),
                        })}
                      />
                    )}
                    <Badge
                      tone="neutral"
                      label={t('money.dues.paid.total', {
                        amount: pounds(piasters(dues.paid_piasters)),
                      })}
                    />
                  </View>
                </Card>
              </View>
              {coming.length === 0 ? null : (
                <Section
                  title={t('money.dues.coming.title')}
                  {...(coming.length > COMING_SHOWN
                    ? {
                        action: {
                          label: t('money.dues.coming.all'),
                          onPress: () => router.push(COMING_DUES_ROUTE),
                        },
                      }
                    : {})}
                >
                  <ComingCards releases={coming.slice(0, COMING_SHOWN)} zone={zone} />
                </Section>
              )}
              {paidRead.data === undefined && paidRead.isError ? (
                // PR #173 r1 Minor 3: a failed «وصلك» read is said, with its retry.
                <Section title={t('money.dues.paid.title')}>
                  <NotLoaded
                    failed
                    error={paidRead.error}
                    onRetry={() => void paidRead.refetch()}
                  />
                </Section>
              ) : paid.length === 0 ? null : (
                <Section title={t('money.dues.paid.title')}>
                  <View testID="dues-paid" style={{ gap: tokens.space['3'] }}>
                    <List>
                      {paid.map((item, index) => (
                        <DueRow
                          key={`paid-${index}`}
                          part={item.part}
                          amount_piasters={piasters(item.amount_piasters)}
                          addition_piasters={additionIn(item)}
                          line={format.date(item.paidAt, zone)}
                        />
                      ))}
                    </List>
                    {paidRead.hasNextPage ? (
                      <Button
                        label={t('money.dues.paid.more')}
                        variant="secondary"
                        layout="block"
                        loading={paidRead.isFetchingNextPage}
                        onPress={() => void paidRead.fetchNextPage()}
                      />
                    ) : null}
                  </View>
                </Section>
              )}
            </>
          )}
          {dues.deductions.length === 0 ? null : (
            <View style={{ gap: tokens.space['2'] }}>
              <List header={t('money.dues.deductionsTitle')}>
                {dues.deductions.map(deductionRow)}
              </List>
              <Text variant="caption" tone="muted">
                {t('money.dues.deductionsLede')}
              </Text>
            </View>
          )}
        </>
      )}
    </StackScreen>
  );
}
