// T034 (FR-202): the teacher's tabs of later phases render their drawn empty or locked state with
// no data path, in both directions, from the catalogue only. The packages' locked banner leads to
// the payout since B15 (T078).
import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { pageInBothDirections as inBothDirections } from '../../design/primitives/__tests__/harness';
import { translate } from '../../i18n';
import { AvailabilityEmpty } from './availability';
import { TeacherHomeEmpty } from './home';
import { PackagesLocked } from './packages';
import { TeacherStudentsEmpty } from './students';

// 006:T034 (B-FA, rule d): the packages' frame now reads the tracks' creation switches from the public
// config; these shells have no data path, so the read answers nothing (today's behaviour, no line).
jest.mock('./packages/api', () => ({
  ...jest.requireActual<Record<string, unknown>>('./packages/api'),
  usePackageCreation: () => undefined,
}));

// 002:T243 (te24): the empty «طلابي» asks whether anyone is past; nobody here.
jest.mock('./students/api', () => ({
  ...jest.requireActual<typeof import('./students/api')>('./students/api'),
  useTeacherStudents: () => ({ isError: false, data: { pages: [{ items: [] }] } }),
}));

const mockNavigate = jest.fn();
jest.mock('expo-router', () => ({
  router: {
    navigate: (route: string) => mockNavigate(route),
    push: (route: string) => mockNavigate(route),
  },
}));

const said = (direction: 'rtl' | 'ltr', key: Parameters<typeof translate>[1]) =>
  translate(direction === 'rtl' ? 'ar' : 'en', key);

describe('TeacherHomeEmpty', () => {
  // 003:T139 (rule d): «مواعيدي المتاحة» left the home (the tab is below), and so did its title.
  it('says the day has no session, with no availability button', async () => {
    await inBothDirections(
      () => <TeacherHomeEmpty />,
      (_rendered, direction) => {
        expect(screen.getByText(said(direction, 'teacher.today.empty.title'))).toBeTruthy();
        expect(
          screen.queryByRole('button', {
            name: said(direction, 'teacher.today.empty.availability'),
          }),
        ).toBeNull();
      },
    );
  });

  it('draws the notice it is given above the empty day (the identity request, T074)', async () => {
    await inBothDirections(
      () => <TeacherHomeEmpty notice={<Text>notice</Text>} />,
      () => {
        expect(screen.getByText('notice')).toBeTruthy();
      },
    );
  });
});

describe('TeacherStudentsEmpty', () => {
  it('says there is no student yet and leads to the packages', async () => {
    mockNavigate.mockReset();
    await inBothDirections(
      () => <TeacherStudentsEmpty onTab={jest.fn()} />,
      async (_rendered, direction) => {
        expect(screen.getByText(said(direction, 'teacher.students.title'))).toBeTruthy();
        expect(screen.getByText(said(direction, 'teacher.students.empty.title'))).toBeTruthy();
        await fireEvent.press(
          screen.getByRole('button', { name: said(direction, 'teacher.students.empty.packages') }),
        );
      },
    );
    expect(mockNavigate).toHaveBeenCalledWith('/(teacher)/packages');
  });
});

describe('AvailabilityEmpty', () => {
  it('says there is no slot yet', async () => {
    await inBothDirections(
      () => <AvailabilityEmpty />,
      (_rendered, direction) => {
        expect(screen.getByText(said(direction, 'teacher.availability.title'))).toBeTruthy();
        expect(screen.getByText(said(direction, 'teacher.availability.empty.title'))).toBeTruthy();
        expect(screen.getByText(said(direction, 'teacher.availability.empty.text'))).toBeTruthy();
      },
    );
  });
});

describe('PackagesLocked', () => {
  it('says the packages stay hidden until the payout account is verified', async () => {
    await inBothDirections(
      () => <PackagesLocked />,
      (_rendered, direction) => {
        expect(screen.getByText(said(direction, 'teacher.packages.title'))).toBeTruthy();
        expect(screen.getByText(said(direction, 'teacher.packages.lockedBanner'))).toBeTruthy();
        expect(screen.getByText(said(direction, 'teacher.packages.empty.title'))).toBeTruthy();
      },
    );
  });

  // 003:T143 (the owner's second review, 2026-12-13; rule d): the banner leads there by its link.
  it('leads from the banner’s link to the payout state (T078)', async () => {
    mockNavigate.mockReset();
    await inBothDirections(
      () => <PackagesLocked />,
      async (_rendered, direction) => {
        await fireEvent.press(
          screen.getByRole('link', { name: said(direction, 'teacher.packages.lockedLink') }),
        );
      },
    );
    expect(mockNavigate).toHaveBeenCalledTimes(2);
    expect(mockNavigate).toHaveBeenCalledWith('/(teacher)/payout');
  });
});
