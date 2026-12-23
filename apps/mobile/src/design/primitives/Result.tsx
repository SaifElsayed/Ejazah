// 002:T231: the result screen of the new look (`zR` = `zH` + the middle + `zF` in
// docs/design/redesign/app.js:144-146): the state hero (a round tile toned by meaning, the title,
// the muted lede), what the screen puts under it, and the sticky footer of block buttons.
import { ScrollView, View } from 'react-native';

import type { IconName } from '../icons';
import type { ColorToken } from '../tokens';
import { useTheme } from '../theme';
import { Foot, UNDER_FOOT } from './foot';
import { Glyph } from './Icon';
import { border, layout, media, radius, size, space } from './style';
import { Words } from './Text';
import type { Content } from './types';

/** The meaning a result is toned by: done, waiting, failed, or a plain start. */
export type ResultTone = 'primary' | 'warning' | 'danger' | 'neutral';

/** StateHero: the round tile, the title and the lede. Design: `.state-hero.zh`, `.icon-tile--xl`. */
export interface StateHeroProps {
  readonly icon: IconName;
  readonly tone: ResultTone;
  readonly title: string;
  readonly lede?: string;
  /** T260: the page has no header above it, so it starts right under the phone's own bar. */
  readonly first?: boolean;
}

/** StickyFooter: the block buttons pinned under the page, no rule above them. Design: `zF`. */
export interface StickyFooterProps {
  readonly children: Content;
}

/** ResultScreen: the hero, the middle, the footer. Design: `zR`. */
export interface ResultScreenProps extends StateHeroProps {
  readonly children?: Content;
  /** One or two block buttons; 002:T236: none while a result is still awaited (no footer). */
  readonly actions?: Content;
}

/** `.zh .icon-tile--*`: the tint, the icon and the edge of each tone (tpl.html:239-242). */
const heroTone: Readonly<
  Record<ResultTone, { background: ColorToken; icon: ColorToken; edge?: ColorToken }>
> = {
  primary: { background: 'primary-subtle', icon: 'primary-strong' },
  warning: { background: 'warning-subtle', icon: 'warning-text', edge: 'warning-border' },
  danger: { background: 'danger-subtle', icon: 'danger', edge: 'danger-border' },
  neutral: { background: 'surface', icon: 'text-muted' },
};

export function StateHero({ icon, tone, title, lede, first = false }: StateHeroProps) {
  const { color } = useTheme();
  const paint = heroTone[tone];
  return (
    <View
      style={{
        alignItems: 'center',
        gap: space['4'],
        paddingTop: first ? space['2'] : space['10'],
        paddingBottom: space['6'],
      }}
    >
      <View
        style={{
          width: media.xl,
          height: media.xl,
          alignItems: 'center',
          justifyContent: 'center',
          borderRadius: radius.full,
          backgroundColor: color[paint.background],
          ...(paint.edge === undefined
            ? {}
            : { borderWidth: border.hairline, borderColor: color[paint.edge] }),
        }}
      >
        <Glyph name={icon} size="lg" color={paint.icon} />
      </View>
      <View accessible accessibilityRole="header" accessibilityLabel={title}>
        <Words variant="title-2" color="text" align="center">
          {title}
        </Words>
      </View>
      {lede === undefined ? null : (
        <View style={{ maxWidth: size['media-preview'] }}>
          <Words color="text-muted" align="center">
            {lede}
          </Words>
        </View>
      )}
    </View>
  );
}

export function StickyFooter({ children }: StickyFooterProps) {
  return <Foot>{children}</Foot>;
}

export function ResultScreen({ children, actions, ...hero }: ResultScreenProps) {
  const { color } = useTheme();
  return (
    <View style={{ flex: 1, backgroundColor: color.bg }}>
      <ScrollView
        contentContainerStyle={{
          flexGrow: 1,
          gap: space['4'],
          paddingHorizontal: layout.gutter,
          paddingBottom: actions === undefined ? space['4'] : UNDER_FOOT,
        }}
      >
        <StateHero {...hero} first />
        {children}
      </ScrollView>
      {actions === undefined ? null : <StickyFooter>{actions}</StickyFooter>}
    </View>
  );
}
