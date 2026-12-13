// T198 (ADR 0030 D1; FR-202 as amended): the two tab bars of the new look. The Student's is
// «الرئيسية», «استكشف», «اشتراكاتي», «حسابي» («إجازاتي» moves inside «حسابي» with T210); the
// Teacher's, as the mock-up names it, is «اليوم», «طلابي», «المواعيد», «مستحقاتي», «حسابي» («الباقات»
// moves inside «حسابي» with T211). Home is the first, drawn as the logo's mark.
import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen } from '@testing-library/react-native';

import StudentTabs from '../app/(student)/(tabs)/_layout';
import TeacherTabs from '../app/(teacher)/(tabs)/_layout';
import { renderIn, unmarked } from '../design/primitives/__tests__/harness';

const mockNavigate = jest.fn();
let mockSegments: string[] = [];
jest.mock('expo-router', () => ({
  Slot: () => null,
  useSegments: () => mockSegments,
  router: { navigate: (route: string) => mockNavigate(route) },
}));
// The tab layouts read the device's insets; none here (the physical keys are the library's).
const mockNone = 0;
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual<object>('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({ top: mockNone, bottom: mockNone, left: mockNone, right: mockNone }),
}));
jest.mock('../features/teacher/application', () => ({ ApprovedOnce: () => null }));

const named = () =>
  screen.getAllByRole('tab').map((tab) => unmarked(String(tab.props['accessibilityLabel'])));

describe('the tab bars', () => {
  it("draws the Student's four tabs, home first", async () => {
    mockSegments = ['(student)', '(tabs)'];
    await renderIn('rtl', <StudentTabs />);
    expect(named()).toEqual(['الرئيسية', 'استكشف', 'اشتراكاتي', 'حسابي']);
    expect(screen.getByRole('tab', { name: /الرئيسية/ }).props).toMatchObject({
      accessibilityState: { selected: true },
    });
  });

  it("draws the Teacher's five tabs with «مستحقاتي», which opens the dues", async () => {
    mockSegments = ['(teacher)', '(tabs)'];
    mockNavigate.mockReset();
    await renderIn('rtl', <TeacherTabs />);
    expect(named()).toEqual(['اليوم', 'طلابي', 'المواعيد', 'مستحقاتي', 'حسابي']);
    await fireEvent.press(screen.getByRole('tab', { name: /مستحقاتي/ }));
    expect(mockNavigate).toHaveBeenCalledWith('/(teacher)/(tabs)/dues');
  });
});
