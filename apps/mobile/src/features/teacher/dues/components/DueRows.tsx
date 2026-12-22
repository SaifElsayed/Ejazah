// 003:T142 (SRS DEC-134; FR-419; the notes items 35 and 58; the owner's C2 (ب), 2026-12-13): what
// «مستحقاتي» and its «قادم لك» page both draw. The parts coming (held and due) with the nearest
// expected date first and a part with no date yet after them; each row its part, its date line and
// its amount (the server's, formatted only). A coming part's line is «متوقّع {date}» in the
// account's zone, or with no date yet by its part: the ijazah's first part at half the sessions,
// any other after the last.
import type {
  ShareReleaseMilestone,
  TeacherDuesGetOutput,
  TeacherDuesRelease,
  TeacherDuesUndetermined,
} from '@ijazah/contracts';
import { type Piasters, piasters } from '@ijazah/money';
import { View } from 'react-native';

import { List, ListRow, StackedCards, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useLocale, useT } from '../../../../i18n';
import { formatPounds, useFormatters } from '../../../../lib/formatters';
import { PART } from '../words';

/** A part coming; 006:T062 (FR-813): one whose payment has not arrived has no amount yet. */
export type ComingRelease = TeacherDuesRelease | TeacherDuesUndetermined;

/** Whether the part's amount is known, so that it may be drawn or summed. */
export function hasAmount(release: ComingRelease): release is TeacherDuesRelease {
  return 'amount_piasters' in release;
}

/** 006:T062 (FR-814): the administration's addition in a part, where it has one. */
export function additionIn({
  addition_piasters,
}: Pick<TeacherDuesRelease, 'addition_piasters'>): Piasters | undefined {
  return addition_piasters === undefined ? undefined : piasters(addition_piasters);
}

/** Held and due, the nearest expected date first; a part with no date yet after the dated ones. */
export function comingOf({
  releases,
  undetermined = [],
}: Pick<TeacherDuesGetOutput, 'releases' | 'undetermined'>): readonly ComingRelease[] {
  const coming: readonly ComingRelease[] = [
    ...releases.filter(({ state }) => state !== 'paid'),
    ...undetermined,
  ];
  const dated = coming.filter(({ fallsDueAt }) => fallsDueAt !== undefined);
  const undated = coming.filter(({ fallsDueAt }) => fallsDueAt === undefined);
  return [
    ...dated.sort((a, b) => (a.fallsDueAt ?? '').localeCompare(b.fallsDueAt ?? '')),
    ...undated,
  ];
}

/**
 * One part: its name and its date line, its amount beside. 006:T062 (FR-813, FR-814): the words in
 * place of an amount not known yet, and the administration's addition in its own line.
 */
export function DueRow({
  part,
  amount_piasters,
  addition_piasters,
  line,
}: {
  readonly part: ShareReleaseMilestone;
  readonly amount_piasters: Piasters | null;
  readonly addition_piasters?: Piasters | undefined;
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
          {addition_piasters === undefined ? null : (
            <Text variant="caption" tone="muted">
              {t('money.dues.addition', {
                amount: formatPounds(addition_piasters, locale),
              })}
            </Text>
          )}
          {amount_piasters !== null ? null : (
            <Text variant="caption" tone="muted">
              {t('money.dues.undetermined')}
            </Text>
          )}
        </View>
      }
      {...(amount_piasters === null
        ? {}
        : {
            value: (
              <Text variant="callout" weight="bold">
                {formatPounds(amount_piasters, locale)}
              </Text>
            ),
          })}
    />
  );
}

interface ComingProps {
  readonly releases: readonly ComingRelease[];
  /** The account's zone. */
  readonly zone: string;
}

/** «متوقّع {date}», or with no date yet when its part falls due. */
function useDateLine(zone: string): (release: ComingRelease) => string {
  const t = useT();
  const format = useFormatters();
  return (release) => {
    if (release.fallsDueAt !== undefined) {
      return t('money.dues.coming.expected', { date: format.date(release.fallsDueAt, zone) });
    }
    return t(
      release.part === 'ijazah_half' ? 'money.dues.coming.atHalf' : 'money.dues.coming.atEnd',
    );
  };
}

/**
 * 002:T246 (diff E G5; frame te52): the first coming parts as T231's pile: the part and its amount
 * on one line, its date under them, then an addition and an amount not known yet, each on its line.
 */
export function ComingCards({ releases, zone }: ComingProps) {
  const t = useT();
  const locale = useLocale();
  const lineOf = useDateLine(zone);
  const captionOf = (release: ComingRelease): string => {
    const addition_piasters = additionIn(release);
    return [
      ...(addition_piasters === undefined
        ? []
        : [t('money.dues.addition', { amount: formatPounds(addition_piasters, locale) })]),
      ...(hasAmount(release) ? [] : [t('money.dues.undetermined')]),
    ].reduce((above, next) => t('money.dues.coming.moreLine', { above, next }), lineOf(release));
  };
  return (
    <View testID="dues-coming">
      <StackedCards
        cards={releases.map((release, index) => ({
          key: `coming-${index}`,
          title: t(PART[release.part]),
          caption: captionOf(release),
          ...(hasAmount(release)
            ? { trailing: formatPounds(piasters(release.amount_piasters), locale) }
            : {}),
        }))}
      />
    </View>
  );
}

/** Every coming part as given, each beside its expected date. */
export function ComingRows({ releases, zone }: ComingProps) {
  const lineOf = useDateLine(zone);
  return (
    <View testID="dues-coming">
      <List>
        {releases.map((release, index) => (
          <DueRow
            key={`coming-${index}`}
            part={release.part}
            amount_piasters={hasAmount(release) ? piasters(release.amount_piasters) : null}
            addition_piasters={additionIn(release)}
            line={lineOf(release)}
          />
        ))}
      </List>
    </View>
  );
}
