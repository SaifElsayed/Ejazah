// T198 (ADR 0030 D1; FR-202 as amended): the two tab bars of the new look. The Student's is
// «الرئيسية», «البحث», «اشتراكاتي», «حسابي» («إجازاتي» moves inside «حسابي» with T210); the
// Teacher's, as the mock-up names it, is «اليوم», «طلابي», «مواعيدي», «مستحقاتي», «حسابي» («الباقات»
// moves inside «حسابي» with T211). Home is the first, drawn as the logo's mark.
import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen } from '@testing-library/react-native';
import { processColor } from 'react-native';

import StudentTabs from '../app/(student)/(tabs)/_layout';
import TeacherTabs from '../app/(teacher)/(tabs)/_layout';
import { colour, renderIn, unmarked } from '../design/primitives/__tests__/harness';

const mockNavigate = jest.fn();
let mockOpen = 'index';
// R2 T213 (rule d): the layouts are a tab navigator now; here it holds the open route alone, and no
// page is drawn, so only the bar draws. The open tab is the navigator's own (PR #173 r1 Major 1).
jest.mock('expo-router', () => ({
  Navigator: Object.assign(({ children }: { children: unknown }) => children, {
    useContext: () => ({
      state: { index: 0, routes: [{ key: mockOpen, name: mockOpen }] },
      descriptors: {},
      navigation: { preload: () => undefined },
    }),
  }),
  TabRouter: {},
  useIsFocused: () => true,
  router: { navigate: (route: string) => mockNavigate(route) },
}));
// The tab layouts read the device's insets; none here (the physical keys are the library's).
const mockNone = 0;
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual<object>('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({ top: mockNone, bottom: mockNone, left: mockNone, right: mockNone }),
}));
jest.mock('../features/teacher/application', () => ({ ApprovedOnce: () => null }));
jest.mock('@tanstack/react-query', () => ({
  ...jest.requireActual<object>('@tanstack/react-query'),
  useQueryClient: () => null,
}));

const named = () =>
  screen.getAllByRole('tab').map((tab) => unmarked(String(tab.props['accessibilityLabel'])));

describe('the tab bars', () => {
  it("draws the Student's four tabs, home first", async () => {
    mockOpen = 'index';
    await renderIn('rtl', <StudentTabs />);
    expect(named()).toEqual(['الرئيسية', 'البحث', 'اشتراكاتي', 'حسابي']);
    expect(screen.getByRole('tab', { name: /الرئيسية/ }).props).toMatchObject({
      accessibilityState: { selected: true },
    });
  });

  it("draws the Teacher's five tabs with «مستحقاتي», which opens the dues", async () => {
    mockOpen = 'index';
    mockNavigate.mockReset();
    await renderIn('rtl', <TeacherTabs />);
    expect(named()).toEqual(['اليوم', 'طلابي', 'مواعيدي', 'مستحقاتي', 'حسابي']);
    await fireEvent.press(screen.getByRole('tab', { name: /مستحقاتي/ }));
    expect(mockNavigate).toHaveBeenCalledWith('/(teacher)/(tabs)/dues');
  });

  // The owner's answer of 2026-12-13 (lane A2's Q3 (b)): clock, search and user are drawn, one
  // drawing each: the active tab fills it green with its inner lines cut out in the capsule's
  // surface, the others outline it grey. R2 T213 (FR-207, rule d): the cut lines take the pill's
  // colour, the pill sitting under the active tab.
  interface Element {
    readonly type: unknown;
    readonly props: Record<string, unknown>;
    readonly children: readonly (Element | string)[];
  }
  /** T270: a tab holds both its looks, the one it has not faded out. */
  const hidden = (node: Element) => {
    const { value } = (node.props['jestAnimatedStyle'] ?? {}) as {
      readonly value?: { readonly opacity?: number | { readonly current: number } };
    };
    const opacity = value?.opacity;
    return (typeof opacity === 'object' ? opacity.current : opacity) === 0;
  };
  const under = (tab: unknown): Element[] => {
    const element = tab as Element;
    return [
      element,
      ...element.children.flatMap((child) =>
        typeof child === 'string' || hidden(child) ? [] : under(child),
      ),
    ];
  };
  const part = (tab: unknown, type: string, d?: string) =>
    under(tab).find((node) => node.type === type && (d === undefined || node.props['d'] === d));
  const tab = (name: RegExp) => screen.getByRole('tab', { name });
  const brush = (token: 'primary' | 'text-muted' | 'surface-strong') => ({
    type: 0,
    payload: processColor(colour('light', token)),
  });

  it("fills the Teacher's active clock with its hands cut out, and outlines «حسابي»", async () => {
    mockOpen = 'availability';
    await renderIn('rtl', <TeacherTabs />);
    const clock = tab(/مواعيدي/);
    expect(part(clock, 'RNSVGCircle')?.props['fill']).toEqual(brush('primary'));
    expect(part(clock, 'RNSVGPath', 'M12 7v5l3 2')?.props['stroke']).toEqual(
      brush('surface-strong'),
    );
    const account = tab(/حسابي/);
    expect(part(account, 'RNSVGPath', 'M4 21a8 8 0 0 1 16 0z')?.props['fill']).toBeNull();
    expect(part(account, 'RNSVGSvgView')?.props['stroke']).toBe(colour('light', 'text-muted'));
  });

  it("fills the Student's active user and outlines the search with its glint", async () => {
    mockOpen = 'account';
    await renderIn('rtl', <StudentTabs />);
    const user = tab(/حسابي/);
    expect(part(user, 'RNSVGPath', 'M4 21a8 8 0 0 1 16 0z')?.props['fill']).toEqual(
      brush('primary'),
    );
    const search = tab(/البحث/);
    expect(part(search, 'RNSVGCircle')?.props['fill']).toBeNull();
    expect(part(search, 'RNSVGPath', 'M8 10.5a3.2 3.2 0 0 1 2.8-2.9')?.props['stroke']).toEqual(
      brush('text-muted'),
    );
  });

  // R1 T198 (lane A4's open point, settled (a)): «مستحقاتي» draws the mock-up's drawing for it,
  // `tab-dues`, one drawing outlined grey or filled green with its pocket cut out.
  const DUES_BODY =
    'M3 6.5A2.5 2.5 0 0 1 5.5 4H18v3h1a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z';

  it("outlines «مستحقاتي»'s own drawing grey, and fills it green when it is the tab (T198)", async () => {
    mockOpen = 'index';
    const first = await renderIn('rtl', <TeacherTabs />);
    const outlined = tab(/مستحقاتي/);
    expect(part(outlined, 'RNSVGPath', DUES_BODY)?.props['fill']).toBeNull();
    expect(part(outlined, 'RNSVGSvgView')?.props['stroke']).toBe(colour('light', 'text-muted'));
    await first.unmount();
    mockOpen = 'dues';
    await renderIn('rtl', <TeacherTabs />);
    const filled = tab(/مستحقاتي/);
    expect(part(filled, 'RNSVGPath', DUES_BODY)?.props['fill']).toEqual(brush('primary'));
    expect(part(filled, 'RNSVGRect')?.props['fill']).toEqual(brush('surface-strong'));
  });
});
