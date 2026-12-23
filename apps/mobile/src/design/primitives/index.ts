// The primitives (ARCHITECTURE §6.3, docs/design/components.md, ADR 0020). Features compose
// primitives; they do not build buttons (R-MOBILE-6). Each file holds a contract group: the props a
// primitive accepts and the decisions it refuses to delegate, and since T032 the primitive itself,
// implemented against those types without widening them. StarInput, Rating, SignaturePad and Meter
// are contracts only until the screens of their phase implement them; Progress came with 003:T140
// (R2); Slot, CategoryTabs, Stats and FilterChips came with T014. A `Pressable` whose `style` is a function carries
// `cssInterop={false}`: NativeWind's JSX runtime drops such a style (nativewind/nativewind#1128,
// T102), and `__tests__/css-interop.spec.ts` refuses one without it.
export type * from './types';
export type * from './Text';
export type * from './Icon';
export type * from './Button';
export type * from './Selection';
export type * from './Status';
export type * from './Containers';
export type * from './Forms';
export type * from './Progress';
export type * from './Overlays';
export type * from './PhotoViewer';
export type * from './Chrome';
export type * from './Logo';
export type * from './Result';
export type * from './Room';
export type * from './Rows';

export { Text } from './Text';
export { Icon } from './Icon';
export { Button, IconButton, TextLink } from './Button';
export {
  CategoryTabs,
  CheckRow,
  Chip,
  Choice,
  Picker,
  RoleCard,
  Segmented,
  Select,
  Slot,
} from './Selection';
export { Badge, Banner, EmptyState, Skeleton, Spinner, Toast } from './Status';
export {
  Avatar,
  Card,
  IconTile,
  List,
  ListRow,
  Section,
  StackedCards,
  Stats,
  Summary,
} from './Containers';
export { Field, FileRow, Input, InputGroup, Otp, Stepper, Upload } from './Forms';
export { Progress, Steps, Timeline } from './Progress';
export { Dialog, Menu, Sheet, SheetScrollView, TALL_SHEET } from './Overlays';
// 002:T263: a person's photo over the whole screen.
export { PhotoViewer } from './PhotoViewer';
export {
  ActionBar,
  AppHeader,
  FilterChips,
  NavHeader,
  PageIntro,
  SearchRow,
  TabBar,
} from './Chrome';
export { InlineLink, PressableIcon } from './Button';
export { TabPager } from './Chrome';
export { TabFoot, UNDER_FOOT, useFloor, useScrollEnd } from './foot';
// 002:T231: the new look's shared pieces.
export { BarHeader, Fab, PersonHeader, StepHeader } from './Chrome';
export { Logo } from './Logo';
export { ResultScreen, StateHero, StickyFooter } from './Result';
export { CallButton, RoomNotice, RoomStateHero, StageTag } from './Room';
export { DropRow, FoldRow, UploadRow } from './Rows';
// 002:T241, 002:T242: a pressable area around any content.
export type * from './PressArea';
export { PressArea } from './PressArea';
// 002:T259: two things on one line, or one under the other.
export type * from './Beside';
export { Beside } from './Beside';
// 002:T260: the small line under what it speaks of.
export type * from './Note';
export { Note } from './Note';

export type * from './PersonHead';
export { PersonHead } from './PersonHead';
// 002:T235: the booking sheet's day tiles.
export type * from './DayTiles';
export { DayTiles } from './DayTiles';
