// 003:T142 (SRS DEC-134; FR-419; the notes items 35 and 58; the owner's C2 (ب), 2026-12-13): what
// «مستحقاتي» and its «قادم لك» page both draw. The parts coming (held and due) with the nearest
// expected date first and a part with no date yet after them; each row its part, its date line and
// its amount (the server's, formatted only). A coming part's line is «متوقّع {date}» in the
// account's zone, or with no date yet by its part: the ijazah's first part at half the sessions,
// any other after the last.
import type { ShareReleaseMilestone, TeacherDuesRelease } from '@ijazah/contracts';
import { type Piasters, piasters } from '@ijazah/money';
import { View } from 'react-native';

import { List, ListRow, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useLocale, useT } from '../../../../i18n';
import { formatPounds, useFormatters } from '../../../../lib/formatters';
import { PART } from '../words';

/** Held and due, the nearest expected date first; a part with no date yet after the dated ones. */
export function comingOf(releases: readonly TeacherDuesRelease[]): readonly TeacherDuesRelease[] {
  const coming = releases.filter(({ state }) => state !== 'paid');
  const dated = coming.filter(({ fallsDueAt }) => fallsDueAt !== undefined);
  const undated = coming.filter(({ fallsDueAt }) => fallsDueAt === undefined);
  return [
    ...dated.sort((a, b) => (a.fallsDueAt ?? '').localeCompare(b.fallsDueAt ?? '')),
    ...undated,
  ];
}

/** One part: its name and its date line, its amount beside. */
export function DueRow({
  part,
  amount_piasters,
  line,
}: {
  readonly part: ShareReleaseMilestone;
  readonly amount_piasters: Piasters;
  readonly line: string;
}) {
  const t = useT();
  const locale = useLocale();
  return (
    <ListRow
      label={
        <View style={{ gap: tokens.space['1'] }}>
          <Text variant="body" weight="medium">
            {t(PART[part])}
          </Text>
          <Text variant="caption" tone="muted">
            {line}
          </Text>
        </View>
      }
      value={
        <Text variant="callout" weight="bold">
          {formatPounds(amount_piasters, locale)}
        </Text>
      }
    />
  );
}

/** The coming parts as given, each beside its expected date (`zone`, the account's). */
export function ComingRows({
  releases,
  zone,
}: {
  readonly releases: readonly TeacherDuesRelease[];
  readonly zone: string;
}) {
  const t = useT();
  const format = useFormatters();
  const lineOf = (release: TeacherDuesRelease): string => {
    if (release.fallsDueAt !== undefined) {
      return t('money.dues.coming.expected', { date: format.date(release.fallsDueAt, zone) });
    }
    return t(
      release.part === 'ijazah_half' ? 'money.dues.coming.atHalf' : 'money.dues.coming.atEnd',
    );
  };
  return (
    <View testID="dues-coming">
      <List>
        {releases.map((release, index) => (
          <DueRow
            key={`coming-${index}`}
            part={release.part}
            amount_piasters={piasters(release.amount_piasters)}
            line={lineOf(release)}
          />
        ))}
      </List>
    </View>
  );
}
