// R2 T213 (FR-207): the two tab layouts host every tab root side by side, in the icons' order (the
// pager), over the real router. Each tab root here is a stand-in that names itself. At launch only
// the open tab root is drawn, so only its reads run; the first touch on the capsule draws the
// others, each hidden from the screen reader and the finger until it is the page shown. A route
// under the tabs that is no tab (the Teacher's «باقاتي», the Student's «إجازاتي») is no page and
// renders on its own. The Teacher's layout keeps its `ApplicationApproved` redirect (T058).
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen } from '@testing-library/react-native';
import { renderRouter } from 'expo-router/testing-library';
import { Text } from 'react-native';

import { setLocale } from '../i18n';

// The tab layouts read the device's insets; none here (the physical keys are the library's).
const mockNone = 0;
jest.mock('react-native-safe-area-context', () => ({
  ...jest.requireActual<object>('react-native-safe-area-context'),
  useSafeAreaInsets: () => ({ top: mockNone, bottom: mockNone, left: mockNone, right: mockNone }),
}));
jest.mock('../features/teacher/application', () => ({
  ApprovedOnce: () => {
    const { Text: Shown } = jest.requireActual<typeof import('react-native')>('react-native');
    return <Shown>approved once</Shown>;
  },
}));

const stand = (name: string) => () => <Text>{name}</Text>;

const student = {
  '(student)/(tabs)/_layout': require('../app/(student)/(tabs)/_layout').default,
  '(student)/(tabs)/index': stand('student home'),
  '(student)/(tabs)/discovery': stand('discovery'),
  '(student)/(tabs)/enrollments': stand('enrollments'),
  '(student)/(tabs)/credentials': stand('credentials'),
  '(student)/(tabs)/account': stand('student account'),
};
const teacher = {
  '(teacher)/(tabs)/_layout': require('../app/(teacher)/(tabs)/_layout').default,
  '(teacher)/(tabs)/index': stand('today'),
  '(teacher)/(tabs)/students': stand('students'),
  '(teacher)/(tabs)/availability': stand('availability'),
  '(teacher)/(tabs)/dues': stand('dues'),
  '(teacher)/(tabs)/packages': stand('packages'),
  '(teacher)/(tabs)/account': stand('teacher account'),
};

/** Every stand-in drawn, in the tree's order, shown or hidden. */
const drawn = (names: readonly string[]) =>
  screen
    .queryAllByText(new RegExp(`^(${names.join('|')})$`), { includeHiddenElements: true })
    .map((node) => String(node.props['children']));

/** A touch on the capsule, where the tab `name` sits: React Native bubbles it to the capsule. */
const touchCapsule = async (name: RegExp) => {
  const capsule = screen.getByRole('tab', { name }).parent;
  if (capsule !== null) await fireEvent(capsule, 'touchStart');
};

const STUDENT_PAGES = [
  'student home',
  'discovery',
  'enrollments',
  'student account',
  'credentials',
];
const TEACHER_PAGES = ['today', 'students', 'availability', 'dues', 'teacher account', 'packages'];

beforeEach(() => {
  setLocale('ar');
});

describe("the Student's pager", () => {
  it('draws only the open tab root at launch, so only its reads run', async () => {
    await renderRouter(student, { initialUrl: '/(student)/(tabs)' });
    expect(drawn(STUDENT_PAGES)).toEqual(['student home']);
  });

  it("hosts every tab root in the icons' order after a touch on the capsule, the open one shown", async () => {
    await renderRouter(student, { initialUrl: '/(student)/(tabs)' });
    await touchCapsule(/استكشف/);
    expect(drawn(STUDENT_PAGES)).toEqual([
      'student home',
      'discovery',
      'enrollments',
      'student account',
    ]);
    expect(screen.getByText('student home')).toBeTruthy();
    expect(screen.queryByText('discovery')).toBeNull();
  });

  it('opens the tapped tab as the page shown, the others kept', async () => {
    await renderRouter(student, { initialUrl: '/(student)/(tabs)' });
    await touchCapsule(/حسابي/);
    await fireEvent.press(screen.getByRole('tab', { name: /حسابي/ }));
    expect(await screen.findByText('student account')).toBeTruthy();
    expect(screen.queryByText('student home')).toBeNull();
    expect(drawn(STUDENT_PAGES)).toContain('student home');
  });

  it('renders «إجازاتي» on its own, no page of the pager and no tab selected', async () => {
    await renderRouter(student, { initialUrl: '/(student)/(tabs)/credentials' });
    expect(screen.getByText('credentials')).toBeTruthy();
    expect(drawn(STUDENT_PAGES)).toEqual(['credentials']);
    expect(
      screen.getAllByRole('tab').filter((tab) => tab.props['accessibilityState']?.selected),
    ).toEqual([]);
  });
});

describe("the Teacher's pager", () => {
  it("hosts every tab root in the icons' order after a touch on the capsule, «باقاتي» not among them", async () => {
    await renderRouter(teacher, { initialUrl: '/(teacher)/(tabs)' });
    expect(drawn(TEACHER_PAGES)).toEqual(['today']);
    await touchCapsule(/طلابي/);
    expect(drawn(TEACHER_PAGES)).toEqual([
      'today',
      'students',
      'availability',
      'dues',
      'teacher account',
    ]);
    expect(screen.getByText('today')).toBeTruthy();
  });

  it('renders «باقاتي» on its own under the tabs (T211 reaches it from «حسابي»)', async () => {
    await renderRouter(teacher, { initialUrl: '/(teacher)/(tabs)/packages' });
    expect(screen.getByText('packages')).toBeTruthy();
    expect(drawn(TEACHER_PAGES)).toEqual(['packages']);
    expect(screen.getAllByRole('tab')).toHaveLength(5);
  });

  it('keeps the redirect to `ApplicationApproved` (T058)', async () => {
    await renderRouter(teacher, { initialUrl: '/(teacher)/(tabs)' });
    expect(screen.getByText('approved once')).toBeTruthy();
  });
});
