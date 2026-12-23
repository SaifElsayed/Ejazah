// T029 (FR-333, FR-335): one result card (`.teacher-card` on screens.md §4's boards): the name, its
// matched prefix marked while searching; the subjects; the track badges; the bio's first line, cut to
// two lines on the phone (the note under T029); the rating and its count, or «لا تقييمات بعد»; the
// first session the student would get on the nearest free slot, in the student's own zone; the
// lowest price per session. Until 003:T135 no photo and no avatar in its place (2026-11-02, then):
// the card never reads `photoUrl`, and the profile shows the photo (FR-336). The rating is drawn by
// the one rating formatter the teacher's page uses, to one decimal (T070; PR #118's review, nit 5).
// 003:T135 (FR-335 as amended, the notes item 57): the photo beside the name (the stripped upload,
// 002:T145, as a signed link; the first letter in a circle without one), the riwayat of the
// approved ijazahs and the tracks («مسار الإجازة», «مسار الحفظ»); no subject. 003:T136 (31): no
// rating, review count or «لا تقييمات بعد» until reviews ship. 006:T059 (FR-805, FR-807): the price in
// the student's currency, in dollars where nothing is payable, with the price before the discount
// where the server explains one.
import type { DiscoveryCard } from '@ijazah/contracts';
import { View } from 'react-native';

import { Avatar, Badge, Card, Text } from '../../../../design/primitives';
import { tokens } from '../../../../design/tokens';
import { useLocale, useT } from '../../../../i18n';
import { formatPriceBefore, formatStudentPrice, useFormatters } from '../../../../lib/formatters';
import { useTeacherTitle } from '../../../../lib/party';
import { useRiwayaName } from '../../../shared/packages';
import { TAB_LABEL } from '../tracks';

/**
 * The name, its first `marked` characters in the primary colour (FR-333). 002:T235: drawn titled
 * («الشيخ» / «المعلمة», `lib/party.ts`), the mark still on the name's own first characters.
 */
function MarkedName({
  name,
  marked,
}: {
  readonly name: string;
  readonly marked: number | undefined;
}) {
  const titled = useTeacherTitle()(name);
  const from = titled.lastIndexOf(name);
  if (marked === undefined || from < 0) return <Text variant="headline">{titled}</Text>;
  return (
    <Text variant="headline">
      {titled.slice(0, from)}
      <Text variant="headline" tone="primary">
        {name.slice(0, marked)}
      </Text>
      {titled.slice(from + marked)}
    </Text>
  );
}

export function TeacherCard({
  card,
  zone,
  onPress,
}: {
  readonly card: DiscoveryCard;
  /** The student's own zone, the nearest slot's; none while the account is not read. */
  readonly zone: string | undefined;
  readonly onPress: () => void;
}) {
  const t = useT();
  const locale = useLocale();
  const format = useFormatters();
  const nameOf = useRiwayaName();
  const slot = card.nearestSlot;
  const riwayat = card.riwayat ?? [];
  const price = card.lowestPerSession;
  const before = price === undefined ? undefined : formatPriceBefore(price, locale);
  return (
    <Card onPress={onPress}>
      <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: tokens.space['3'] }}>
        <Avatar
          initials={[...card.displayName.trim()][0] ?? ''}
          size="card-avatar"
          {...(card.photoUrl === undefined ? {} : { imageUri: card.photoUrl })}
        />
        <View style={{ flex: 1, minWidth: 0, gap: tokens.space['1'] }}>
          <MarkedName name={card.displayName} marked={card.match?.length} />
          {riwayat.length === 0 ? null : (
            <Text variant="caption" tone="muted">
              {riwayat.map(nameOf).join(t('student.discovery.card.subjectsSeparator'))}
            </Text>
          )}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: tokens.space['1'] }}>
            {card.tracks.map((track) => (
              <Badge
                key={track}
                label={t(TAB_LABEL[track])}
                tone={track === 'ijazah_track' ? 'accent' : 'neutral'}
              />
            ))}
          </View>
        </View>
      </View>
      {card.bioExcerpt === '' ? null : (
        <Text tone="muted" numberOfLines={2}>
          {t('student.discovery.card.bio', { bio: card.bioExcerpt })}
        </Text>
      )}
      <View
        style={{
          flexDirection: 'row',
          flexWrap: 'wrap',
          alignItems: 'center',
          columnGap: tokens.space['3'],
          rowGap: tokens.space['1'],
        }}
      >
        {slot === undefined || zone === undefined ? null : (
          <Text variant="caption" tone="muted">
            {t('student.discovery.card.nearestSlot', {
              slot: t('common.format.dateTime', {
                date: format.weekdayDate(slot.startsAt, zone),
                time: format.time(slot.startsAt, zone),
              }),
            })}
          </Text>
        )}
        {/* 006:T075: never in pounds; no price where none is in the student's own currency. */}
        {price === undefined ? null : (
          <View style={{ marginStart: 'auto' }}>
            <Text variant="callout" weight="bold">
              {t('student.discovery.card.from', { price: formatStudentPrice(price, locale) })}
            </Text>
          </View>
        )}
        {before === undefined ? null : (
          <Text variant="caption" tone="muted">
            {t('pricing.before', { price: before })}
          </Text>
        )}
      </View>
    </Card>
  );
}
