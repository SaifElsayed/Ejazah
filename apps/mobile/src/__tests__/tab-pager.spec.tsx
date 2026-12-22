// R2 T213 (FR-207): the two tab layouts host every tab root side by side, in the icons' order (the
// pager), over the real router. Each tab root here is a stand-in that names itself. At launch only
// the open tab root is drawn, so only its reads run; the first touch on the capsule draws the
// others, each hidden from the screen reader and the finger until it is the page shown. The
// Teacher's layout keeps its `ApplicationApproved` redirect (T058). A screen of the role's stack
// pushed over the tabs leaves the pager as it was (PR #173 r1 Major 1); going back walks the tabs
// opened, in order (Minor 2).
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, fireEvent, screen } from '@testing-library/react-native';
import { router, Stack } from 'expo-router';
import { renderRouter } from 'expo-router/testing-library';
import { useEffect } from 'react';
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

// A tab root that counts its mounts: a second instance, or a fresh one, adds one.
let mounts = 0;
function Counted({ name }: { readonly name: string }) {
  useEffect(() => {
    mounts += 1;
  }, []);
  return <Text>{name}</Text>;
}
const counted = (name: string) => () => <Counted name={name} />;
const stack = () => <Stack screenOptions={{ headerShown: false }} />;

/** How many times `name` is drawn, shown or hidden, its mounts, and the tab selected (the pill's). */
const kept = (name: string) => ({
  drawn: screen.queryAllByText(name, { includeHiddenElements: true }).length,
  mounts,
  selected: screen
    .queryAllByRole('tab', { includeHiddenElements: true })
    .filter((tab) => tab.props['accessibilityState']?.selected)
    .map((tab) => String(tab.props['accessibilityLabel'])),
});

const student = {
  '(student)/(tabs)/_layout': require('../app/(student)/(tabs)/_layout').default,
  '(student)/(tabs)/index': stand('student home'),
  '(student)/(tabs)/discovery': stand('discovery'),
  '(student)/(tabs)/enrollments': stand('enrollments'),
  '(student)/(tabs)/account': stand('student account'),
};
const teacher = {
  '(teacher)/(tabs)/_layout': require('../app/(teacher)/(tabs)/_layout').default,
  '(teacher)/(tabs)/index': stand('today'),
  '(teacher)/(tabs)/students': stand('students'),
  '(teacher)/(tabs)/availability': stand('availability'),
  '(teacher)/(tabs)/dues': stand('dues'),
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

const STUDENT_PAGES = ['student home', 'discovery', 'enrollments', 'student account'];
const TEACHER_PAGES = ['today', 'students', 'availability', 'dues', 'teacher account'];

/** Opens each route in turn (the last pushed), then goes back `backs` times: the page shown each time. */
const walk = async (routes: readonly string[], backs: number, names: readonly string[]) => {
  const shown = () => names.filter((name) => screen.queryByText(name) !== null).join(',');
  for (const [index, route] of routes.entries()) {
    await act(async () =>
      index === routes.length - 1 ? router.push(route as never) : router.navigate(route as never),
    );
  }
  const seen = [shown()];
  for (let back = 0; back < backs; back += 1) {
    await act(async () => {
      if (router.canGoBack()) router.back();
    });
    seen.push(shown());
  }
  return seen;
};

beforeEach(() => {
  setLocale('ar');
  mounts = 0;
});

describe("the Student's pager", () => {
  it('draws only the open tab root at launch, so only its reads run', async () => {
    await renderRouter(student, { initialUrl: '/(student)/(tabs)' });
    expect(drawn(STUDENT_PAGES)).toEqual(['student home']);
  });

  it("hosts every tab root in the icons' order after a touch on the capsule, the open one shown", async () => {
    await renderRouter(student, { initialUrl: '/(student)/(tabs)' });
    await touchCapsule(/البحث/);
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

  it('keeps the open tab root once, the same instance, its tab selected, under a pushed screen', async () => {
    await renderRouter(
      {
        ...student,
        '(student)/_layout': stack,
        '(student)/(tabs)/account': counted('student account'),
        '(student)/account/settings': stand('settings'),
      },
      { initialUrl: '/(student)/(tabs)/account' },
    );
    const before = kept('student account');
    expect(before).toEqual({ drawn: 1, mounts: 1, selected: ['حسابي'] });
    await act(async () => router.push('/(student)/account/settings'));
    expect(screen.getByText('settings')).toBeTruthy();
    expect(kept('student account')).toEqual(before);
    await act(async () => router.back());
    expect(screen.getByText('student account')).toBeTruthy();
    expect(kept('student account')).toEqual(before);
  }, 20000);

  it('walks back through the tabs opened, in order (PR #173 r1 Minor 2)', async () => {
    await renderRouter(student, { initialUrl: '/(student)/(tabs)' });
    const seen = await walk(
      ['/(student)/(tabs)/discovery', '/(student)/(tabs)/account'],
      2,
      STUDENT_PAGES,
    );
    expect(seen).toEqual(['student account', 'discovery', 'student home']);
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

  it('keeps the open tab root once, the same instance, its tab selected, under a pushed screen', async () => {
    await renderRouter(
      {
        ...teacher,
        '(teacher)/_layout': stack,
        '(teacher)/(tabs)/students': counted('students'),
        '(teacher)/profile': stand('profile'),
      },
      { initialUrl: '/(teacher)/(tabs)/students' },
    );
    const before = kept('students');
    expect(before).toEqual({ drawn: 1, mounts: 1, selected: ['طلابي'] });
    await act(async () => router.push('/(teacher)/profile'));
    expect(screen.getByText('profile')).toBeTruthy();
    expect(kept('students')).toEqual(before);
    await act(async () => router.back());
    expect(screen.getByText('students')).toBeTruthy();
    expect(kept('students')).toEqual(before);
  }, 20000);

  it('walks back through the tabs opened, in order (PR #173 r1 Minor 2)', async () => {
    await renderRouter(teacher, { initialUrl: '/(teacher)/(tabs)' });
    const seen = await walk(
      ['/(teacher)/(tabs)/students', '/(teacher)/(tabs)/account'],
      2,
      TEACHER_PAGES,
    );
    expect(seen).toEqual(['teacher account', 'students', 'today']);
  });

  it('keeps the redirect to `ApplicationApproved` (T058)', async () => {
    await renderRouter(teacher, { initialUrl: '/(teacher)/(tabs)' });
    expect(screen.getByText('approved once')).toBeTruthy();
  });
});
