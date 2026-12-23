// T021 (FR-311, FR-312, FR-315): one package on the tab (screens.md §13). A package has no name: its
// count and length, and its track; 003:T135: «إجازة برواية …» when it names an ijazah of the list, never
// its subject.
// 006:T020 (FR-704; ADR 0024, R-503; B-P4's conflict check): a programme package has no count, length
// or total until an offer (R-506): its card shows its three prices, for 30, 45 and 60 minutes; the
// teacher sees no share per order (owner, 2026-11-17).
// 003:T143 (the notes item 50ض2; the owner's second review, 2026-12-13): the card is the frame «باقاتي»'s,
// from served data only. Its subject and track badge on one row, one state line under them («{n}
// اشتراكات جارية» while active and published, «غير منشورة» while active and not published, «لا تظهر
// للطلاب الجدد» while hidden), its prices in every state (a programme package's three, a fixed one's
// price and price per session under its count and length), and «⋯» at the row's end opening «تعديل»
// and «إخفاء عن الطلاب الجدد» or «إظهار للطلاب الجدد». A hidden package whose track's creation is off
// offers «إظهار» disabled, as 006:T034 had it (R2's integration, the owner's «ب» of 2026-12-13, the
// menu's disabled item); 006:T034's line under the card says why.
// 006:T058 (FR-804): a programme package's three prices are in dollars. One of before the dollars shows
// the owner's line in their place, and «إظهار» disabled: its editor takes the prices and shows it again.
// 002:T266 (PR #185 r1 m18; frame `packs`, `.ptl`, `.pkc.off`): each price in its own tile, centred, what it
// is above it and the amount large; a hidden package's card dimmed.
import type { PackageTrack, TeacherPackage } from '@ijazah/contracts';
import { SESSION_LENGTHS_MINUTES } from '@ijazah/contracts';
import { piasters, usdCents } from '@ijazah/money';
import { useRef, useState } from 'react';
import { useWindowDimensions, View, type ViewInstance } from 'react-native';

import {
  Badge,
  Card,
  IconButton,
  Menu,
  type MenuAnchor,
  Text,
} from '../../../../design/primitives';
import { useTheme } from '../../../../design/theme';
import { tokens } from '../../../../design/tokens';
import { type MessageKey, useLocale, useT } from '../../../../i18n';
import { useDirection } from '../../../../lib/direction';
import { formatPounds } from '../../../../lib/formatters';
import { CREATION_OFF_LINE } from '../api';
import { dollarsOf } from '../price';

export const TRACK_LABEL: Readonly<Record<PackageTrack, MessageKey>> = {
  recitation: 'common.track.recitation',
  ijazah_track: 'common.track.ijazahTrack',
};

export function TrackBadge({ track }: { readonly track: PackageTrack }) {
  const t = useT();
  return (
    <Badge label={t(TRACK_LABEL[track])} tone={track === 'ijazah_track' ? 'accent' : 'neutral'} />
  );
}

/**
 * 003:T135 (FR-358 as amended): what names a package in place of its subject: «إجازة برواية …» when it
 * names an ijazah of the list, otherwise its track.
 */
function usePackageTitle(): (item: TeacherPackage) => string {
  const t = useT();
  const locale = useLocale();
  return ({ ijazah, track }) =>
    ijazah?.riwaya === undefined
      ? t(TRACK_LABEL[track])
      : t('common.format.ijazahIn', {
          riwaya: locale === 'ar' ? ijazah.riwaya.nameAr : ijazah.riwaya.nameEn,
        });
}

/** A package's short name, as its «⋯» and its hiding sheet say it. */
export function usePackageName(): (item: TeacherPackage) => string {
  const t = useT();
  const titleOf = usePackageTitle();
  return (item) =>
    item.isProgramme === true
      ? titleOf(item)
      : t('common.format.packageShort', {
          subject: titleOf(item),
          count: item.sessionCount,
        });
}

/** The state line under the name: the ongoing enrollments, «غير منشورة» or «لا تظهر للطلاب الجدد». */
function stateLine(item: TeacherPackage, published: boolean): MessageKey {
  if (!item.isActive) return 'teacher.packages.hiddenLine';
  return published ? 'teacher.packages.enrollmentsLine' : 'status.package.unpublished';
}

export function PackageCard({
  item,
  published,
  onEdit,
  onToggle,
  activationOff = false,
}: {
  readonly item: TeacherPackage;
  /** Whether students see the teacher's packages (the list's `published`). */
  readonly published: boolean;
  readonly onEdit: () => void;
  /** «إخفاء عن الطلاب الجدد» on an active package, «إظهار للطلاب الجدد» on a hidden one. */
  readonly onToggle: () => void;
  /**
   * 006:T034 (FR-764): a hidden package whose track's creation is off: «إظهار» disabled in its menu,
   * with the owner's line for its track under the card.
   */
  readonly activationOff?: boolean;
}) {
  const t = useT();
  const locale = useLocale();
  const packageName = usePackageName();
  const { isRTL } = useDirection();
  const window = useWindowDimensions();
  const options = useRef<ViewInstance>(null);
  const [menuAt, setMenuAt] = useState<MenuAnchor | null>(null);

  // The menu opens under «⋯», at its end; the place is read from the screen when it is pressed.
  const openMenu = () => {
    setMenuAt({ top: 0, end: 0 });
    options.current?.measureInWindow((x, y, width, height) =>
      setMenuAt({ top: y + height, end: isRTL ? x : window.width - x - width, over: y }),
    );
  };

  let prices: readonly Price[] | null = null;
  let sizeLine: string | null = null;
  const dollarsRequired = item.isProgramme === true && item.usdPrices === undefined;
  if (item.isProgramme === true) {
    const { usdPrices } = item;
    if (usdPrices !== undefined) {
      const cents = {
        30: usdPrices.m30_usd_cents,
        45: usdPrices.m45_usd_cents,
        60: usdPrices.m60_usd_cents,
      } as const;
      prices = SESSION_LENGTHS_MINUTES.map((minutes) => ({
        label: t('common.format.duration', { minutes }),
        value: t('money.packageEditor.price', { amount: dollarsOf(usdCents(cents[minutes])) }),
      }));
    }
  } else {
    sizeLine = t('common.format.packageLine', {
      count: item.sessionCount,
      minutes: item.sessionDurationMinutes,
    });
    prices = [
      {
        label: t('teacher.packages.price'),
        value: formatPounds(piasters(item.price_piasters), locale),
      },
      {
        label: t('teacher.packages.perSession'),
        value: formatPounds(piasters(item.perSession_piasters), locale),
      },
    ];
  }
  return (
    <View style={item.isActive ? undefined : { opacity: tokens.opacity.past }}>
      <Card>
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: tokens.space['2'],
          }}
        >
          <View style={{ flex: 1, minWidth: 0, gap: tokens.space['1'] }}>
            <View
              style={{
                flexDirection: 'row',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: tokens.space['2'],
              }}
            >
              {/* 003:T135: the riwaya names the package, its track beside it; T260: without one the
                track's own name does, as the title. */}
              <Text variant="headline">
                {item.ijazah?.riwaya === undefined
                  ? t(TRACK_LABEL[item.track])
                  : t('common.format.ijazahIn', {
                      riwaya:
                        locale === 'ar' ? item.ijazah.riwaya.nameAr : item.ijazah.riwaya.nameEn,
                    })}
              </Text>
              {item.ijazah?.riwaya === undefined ? null : <TrackBadge track={item.track} />}
            </View>
            <Text variant="caption" tone="muted">
              {t(stateLine(item, published), { count: item.activeEnrollmentCount })}
            </Text>
          </View>
          {/* The dots stand at the card's own edge, their touch area reaching past it. */}
          <View ref={options} collapsable={false} style={{ marginEnd: -tokens.space['2'] }}>
            <IconButton
              icon={{ name: 'ellipsis-vertical' }}
              variant="plain"
              accessibilityLabel={t('teacher.packages.a11y.options', {
                package: packageName(item),
              })}
              onPress={openMenu}
            />
          </View>
        </View>
        {sizeLine === null ? null : (
          <Text variant="caption" tone="muted">
            {sizeLine}
          </Text>
        )}
        {prices === null ? null : <Prices items={prices} />}
        {dollarsRequired ? (
          <Text variant="caption" tone="muted">
            {t('money.packageEditor.dollarsRequired')}
          </Text>
        ) : null}
        {!item.isActive && activationOff ? (
          <Text variant="caption" tone="muted">
            {t(CREATION_OFF_LINE[item.track])}
          </Text>
        ) : null}
        <Menu
          open={menuAt !== null}
          onClose={() => setMenuAt(null)}
          anchor={menuAt ?? { top: 0, end: 0 }}
          items={[
            { label: t('common.action.edit'), onPress: onEdit },
            {
              label: t(item.isActive ? 'teacher.packages.deactivate' : 'teacher.packages.activate'),
              onPress: onToggle,
              disabled: !item.isActive && (activationOff || dollarsRequired),
            },
          ]}
        />
      </Card>
    </View>
  );
}

interface Price {
  /** What it is the price of: a length, or «السعر» and «للحلقة». */
  readonly label: string;
  readonly value: string;
}

/** The prices side by side (`.ptl`), each one stop for a screen reader. */
function Prices({ items }: { readonly items: readonly Price[] }) {
  const { scheme, color } = useTheme();
  return (
    <View style={{ flexDirection: 'row', gap: tokens.space['2'] }}>
      {items.map(({ label, value }) => (
        <View
          key={label}
          accessible
          style={{
            flex: 1,
            minWidth: 0,
            alignItems: 'center',
            paddingVertical: tokens.space['2'],
            paddingHorizontal: tokens.space['1'],
            borderRadius: tokens.radius.lg,
            backgroundColor: color[scheme === 'light' ? 'bg' : 'surface-strong'],
          }}
        >
          <Text variant="caption" tone="muted" align="center">
            {label}
          </Text>
          <Text variant="headline" align="center">
            {value}
          </Text>
        </View>
      ))}
    </View>
  );
}
