// 002:T231: the list rows of the new look: the fold row (`fold`, app.js:96), the dropdown row
// with its menu (`drop`, app.js:36; the menu of `menu()`, app.js:368) and the upload row (`upl`,
// app.js:273). Each is one row of a `List`, at the row's height (T198: 46).
import { useRef, useState } from 'react';
import {
  Pressable,
  useWindowDimensions,
  View,
  type ViewInstance,
  type ViewStyle,
} from 'react-native';

import { useT } from '../../i18n';
import { useDirection } from '../../lib/direction';
import { useFormatters } from '../../lib/formatters';
import { useTheme } from '../theme';
import { Beside } from './Beside';
import { Glyph } from './Icon';
import { Menu, type MenuAnchor } from './Overlays';
import { layout, pressed, radius, size, space } from './style';
import { Words } from './Text';
import type { Press } from './types';

/** FoldRow: a muted row with a count and a chevron that turns, folding the rows under it. */
export interface FoldRowProps {
  readonly label: string;
  readonly count: number;
  readonly open: boolean;
  readonly onToggle: Press;
}

/** DropRow: a row showing its value and `chevron-down`, opening a menu of the choices. */
export interface DropRowProps {
  readonly label: string;
  /** The chosen option's value; the row shows its label. */
  readonly value: string;
  readonly options: readonly { readonly value: string; readonly label: string }[];
  readonly onChange: (value: string) => void;
}

/** UploadRow: a tile, two lines, «رفع» or a check, or «حذف» for an uploaded file. */
export interface UploadRowProps {
  readonly title: string;
  /** The second line before a file is picked. */
  readonly hint: string;
  /** The file's line once uploaded (its name and size). */
  readonly file?: string;
  readonly onUpload: Press;
  /** An uploaded file that can be removed shows «حذف» in place of the check. */
  readonly onRemove?: Press;
}

/** A list row's frame (`.list__row`), as `ListRow` draws it. */
const ROW: ViewStyle = {
  flexDirection: 'row',
  alignItems: 'center',
  justifyContent: 'space-between',
  gap: space['3'],
  minHeight: size.row,
  paddingVertical: space['row-block'],
  paddingHorizontal: space['4'],
};

/** The trailing value and its chevron (`.vv`). */
function Trailing({ text, turned }: { readonly text: string; readonly turned: boolean }) {
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: space['1'] }}>
      <Words variant="callout" color="text-muted" numberOfLines={1}>
        {text}
      </Words>
      <View style={turned ? { transform: [{ rotate: '180deg' }] } : null}>
        <Glyph name="chevron-down" size="sm" color="text-muted" />
      </View>
    </View>
  );
}

export function FoldRow({ label, count, open, onToggle }: FoldRowProps) {
  const { color } = useTheme();
  const format = useFormatters();
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      onPress={onToggle}
      cssInterop={false}
      style={({ pressed: down }) => [ROW, down ? { backgroundColor: color.hover } : null]}
    >
      <View style={{ flex: 1, minWidth: 0 }}>
        <Words color="text-muted">{label}</Words>
      </View>
      <Trailing text={format.number(count)} turned={open} />
    </Pressable>
  );
}

export function DropRow({ label, value, options, onChange }: DropRowProps) {
  const { color } = useTheme();
  const screen = useWindowDimensions();
  const { isRTL } = useDirection();
  const row = useRef<ViewInstance>(null);
  const [open, setOpen] = useState(false);
  // The menu opens under the row, at its end, or over it with no room there; measured on the press.
  const [anchor, setAnchor] = useState<MenuAnchor>({
    top: 0,
    end: layout.gutter,
  });
  const shown = options.find((option) => option.value === value)?.label ?? '';
  return (
    <View ref={row} collapsable={false}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityValue={{ text: shown }}
        onPress={() => {
          setOpen(true);
          row.current?.measureInWindow((x, y, width, height) => {
            setAnchor({ top: y + height, end: isRTL ? x : screen.width - x - width, over: y });
          });
        }}
        cssInterop={false}
        style={({ pressed: down }) => [ROW, down ? { backgroundColor: color.hover } : null]}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
          <Beside end={<Trailing text={shown} turned={false} />}>
            <Words color="text">{label}</Words>
          </Beside>
        </View>
      </Pressable>
      <Menu
        open={open}
        onClose={() => setOpen(false)}
        anchor={anchor}
        items={options.map((option) => ({
          label: option.label,
          checked: option.value === value,
          onPress: () => onChange(option.value),
        }))}
      />
    </View>
  );
}

export function UploadRow({ title, hint, file, onUpload, onRemove }: UploadRowProps) {
  const { color } = useTheme();
  const t = useT();
  const content = (
    <>
      {/* `.todo-ic`: a 36 round tile, grey in both states (tpl.html:217). */}
      <View
        style={{
          width: size['button-small'],
          height: size['button-small'],
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: radius.full,
          backgroundColor: color['surface-strong'],
        }}
      >
        <Glyph name={file === undefined ? 'upload' : 'file-text'} size="sm" color="text" />
      </View>
      <View style={{ flex: 1, minWidth: 0, gap: space['1'] }}>
        <Words weight="medium" color="text">
          {title}
        </Words>
        <Words variant="caption" color="text-muted" numberOfLines={1}>
          {file ?? hint}
        </Words>
      </View>
    </>
  );
  // Before a file the whole row uploads; after it the row is still, and «حذف» is its one action.
  if (file === undefined) {
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityHint={hint}
        onPress={onUpload}
        cssInterop={false}
        style={({ pressed: down }) => [ROW, down ? { backgroundColor: color.hover } : null]}
      >
        {content}
        <Words variant="callout" weight="medium" color="primary-strong">
          {t('common.action.upload')}
        </Words>
      </Pressable>
    );
  }
  return (
    <View style={ROW}>
      {content}
      {onRemove === undefined ? (
        <Glyph name="circle-check" color="primary-strong" />
      ) : (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t('common.action.delete')}
          onPress={onRemove}
          hitSlop={space['3']}
          cssInterop={false}
          style={({ pressed: down }) => (down ? pressed : null)}
        >
          <Words variant="callout" weight="medium" color="danger">
            {t('common.action.delete')}
          </Words>
        </Pressable>
      )}
    </View>
  );
}
