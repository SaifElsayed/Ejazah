// 003:T105 (SRS DEC-89; ADR 0025 D2; the note under T105 and the owner's «تمام موافق» of 2026-11-17):
// «مستحقاتي», the teacher's own share as `teacher.dues.get` answers it, a tab of the Teacher's bar
// (T198). «عليك» (the owner's «عليه»): his own share of each refund, with the reason when one is
// given. The answer carries no order line and no student's name, and the screen draws none. Amounts
// are the server's, formatted only (`formatPounds`); a total is `@ijazah/money`'s `sumOf`.
//
// 003:T142 (SRS DEC-134, DEC-130, DEC-80; FR-419; the notes items 35, 50ب2, 58): two lists. «قادم
// لك», the parts held and due: the nearest expected date first, 3 and «عرض الكل» when more; each
// amount beside its date («متوقّع …» in the account's zone), or with none yet by its part (the
// ijazah's first part at half the sessions, any other after the last). «وصلك», the paid ones newest
// first, each beside its payout date, 20 a load. «عليك» only while a deduction stands. The amount
// card on top (its figure at the hero's day size, 50ب2): «قادم لك»'s total, the nearest with its
// date, and «وصلك». No words on held money, the administration's payout, the hours or a complaint,
// and no percent. The 20 a load are taken from `teacher.dues.get`'s answer until `teacher.dues.paid`
// (the contract's paged read) is mounted (the lane's report, Q1).
import type { TeacherDuesDeduction, TeacherDuesRelease } from '@ijazah/contracts';
import { type Piasters, piasters, sumOf } from '@ijazah/money';
import { useState } from 'react';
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
import { useTeacherDues } from '../api';
import { PART, reasonKey } from '../words';

/** «قادم لك» before «عرض الكل» (DEC-134: display counts are code constants; the notes item 58). */
const COMING_SHOWN = 3;
/** «وصلك» a load at a time, as the contract's `TEACHER_DUES_PAID_PAGE_SIZE` (the notes item 58). */
const PAID_PAGE = 20;

/** Held and due, the nearest expected date first; a part with no date yet after the dated ones. */
function comingOf(releases: readonly TeacherDuesRelease[]): readonly TeacherDuesRelease[] {
  const coming = releases.filter(({ state }) => state !== 'paid');
  const dated = coming.filter(({ fallsDueAt }) => fallsDueAt !== undefined);
  const undated = coming.filter(({ fallsDueAt }) => fallsDueAt === undefined);
  return [
    ...dated.sort((a, b) => (a.fallsDueAt ?? '').localeCompare(b.fallsDueAt ?? '')),
    ...undated,
  ];
}

/** The paid ones, the newest payout first. */
function paidOf(releases: readonly TeacherDuesRelease[]): readonly TeacherDuesRelease[] {
  return releases
    .filter(({ state }) => state === 'paid')
    .sort((a, b) => (b.paidAt ?? '').localeCompare(a.paidAt ?? ''));
}

export function TeacherDues() {
  const t = useT();
  const locale = useLocale();
  const format = useFormatters();
  const me = useMe();
  const read = useTeacherDues();
  const [allComing, setAllComing] = useState(false);
  const [paidShown, setPaidShown] = useState(PAID_PAGE);
  const zone = me.data?.timezone ?? 'UTC';
  const pounds = (amount_piasters: Piasters) => formatPounds(amount_piasters, locale);

  /** Its expected date, or with none yet when it is expected by its part. */
  const expectedLine = (release: TeacherDuesRelease): string => {
    if (release.fallsDueAt !== undefined) {
      return t('money.dues.coming.expected', { date: format.date(release.fallsDueAt, zone) });
    }
    return t(
      release.part === 'ijazah_half' ? 'money.dues.coming.atHalf' : 'money.dues.coming.atEnd',
    );
  };

  const amountRow = (release: TeacherDuesRelease, line: string, key: string) => (
    <ListRow
      key={key}
      label={
        <View style={{ gap: tokens.space['1'] }}>
          <Text variant="body" weight="medium">
            {t(PART[release.part])}
          </Text>
          <Text variant="caption" tone="muted">
            {line}
          </Text>
        </View>
      }
      value={
        <Text variant="callout" weight="bold">
          {pounds(piasters(release.amount_piasters))}
        </Text>
      }
    />
  );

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
  const coming = dues === undefined ? [] : comingOf(dues.releases);
  const paid = dues === undefined ? [] : paidOf(dues.releases);
  const nearest = coming[0];
  const comingShown = allComing ? coming : coming.slice(0, COMING_SHOWN);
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
          {dues.releases.length === 0 ? (
            <EmptyState
              icon={{ name: 'landmark' }}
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
                  <Text variant="hero-day" weight="bold">
                    {pounds(sumOf(coming.map(({ amount_piasters }) => piasters(amount_piasters))))}
                  </Text>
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
                  {...(allComing || coming.length <= COMING_SHOWN
                    ? {}
                    : {
                        action: {
                          label: t('money.dues.coming.all'),
                          onPress: () => setAllComing(true),
                        },
                      })}
                >
                  <View testID="dues-coming">
                    <List>
                      {comingShown.map((release, index) =>
                        amountRow(release, expectedLine(release), `coming-${index}`),
                      )}
                    </List>
                  </View>
                </Section>
              )}
              {paid.length === 0 ? null : (
                <Section title={t('money.dues.paid.title')}>
                  <View testID="dues-paid" style={{ gap: tokens.space['3'] }}>
                    <List>
                      {paid
                        .slice(0, paidShown)
                        .map((release, index) =>
                          amountRow(
                            release,
                            release.paidAt === undefined ? '' : format.date(release.paidAt, zone),
                            `paid-${index}`,
                          ),
                        )}
                    </List>
                    {paid.length > paidShown ? (
                      <Button
                        label={t('money.dues.paid.more')}
                        variant="secondary"
                        layout="block"
                        onPress={() => setPaidShown((shown) => shown + PAID_PAGE)}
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
