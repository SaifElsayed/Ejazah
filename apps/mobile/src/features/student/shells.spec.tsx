// T034 (FR-202): the student's tabs of later phases render their drawn empty state with no data
// path, in both directions, from the catalogue only.
import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, screen } from '@testing-library/react-native';
import { Text } from 'react-native';

import { pageInBothDirections as inBothDirections } from '../../design/primitives/__tests__/harness';
import { translate } from '../../i18n';
import { CredentialsEmpty } from './credentials';
import { DiscoveryNoTeachers } from './discovery';
import { EnrollmentsEmpty } from './enrollments';
import { StudentHomeEmpty } from './home';

const mockNavigate = jest.fn();
jest.mock('expo-router', () => ({ router: { navigate: (route: string) => mockNavigate(route) } }));

const said = (direction: 'rtl' | 'ltr', key: Parameters<typeof translate>[1]) =>
  translate(direction === 'rtl' ? 'ar' : 'en', key);

describe('StudentHomeEmpty', () => {
  // 003:T137 (FR-416): the first-time home greets the student and says how to start; its cases are
  // `home/home.spec.tsx`'s.
  const student = { name: 'أمل حسن', gender: 'female' as const, zone: 'Asia/Riyadh' };

  it('greets the student and says how to start', async () => {
    await inBothDirections(
      () => <StudentHomeEmpty student={student} />,
      (_rendered, direction) => {
        expect(
          screen.getByText(
            translate(direction === 'rtl' ? 'ar' : 'en', 'student.home.greetingName', {
              name: 'أمل',
            }),
          ),
        ).toBeTruthy();
        expect(screen.getByText(said(direction, 'student.home.start.title'))).toBeTruthy();
      },
    );
  });

  it('draws the notice it is given above the first step (the identity request, T074)', async () => {
    await inBothDirections(
      () => <StudentHomeEmpty student={student} notice={<Text>notice</Text>} />,
      () => {
        expect(screen.getByText('notice')).toBeTruthy();
      },
    );
  });
});

describe('DiscoveryNoTeachers', () => {
  // R2 T210 (frame «استكشف: لا يوجد معلمون»): the frame's words.
  it('says no teacher is available now, with no search and no filter', async () => {
    await inBothDirections(
      () => <DiscoveryNoTeachers />,
      (_rendered, direction) => {
        expect(screen.getByText(said(direction, 'student.discovery.title'))).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'student.discovery.noTeachersNow.title')),
        ).toBeTruthy();
        expect(
          screen.getByText(said(direction, 'student.discovery.noTeachersNow.text')),
        ).toBeTruthy();
        expect(screen.queryByRole('search')).toBeNull();
      },
    );
  });
});

describe('EnrollmentsEmpty', () => {
  it('says there is no enrollment yet and leads to discovery', async () => {
    mockNavigate.mockReset();
    await inBothDirections(
      () => <EnrollmentsEmpty />,
      async (_rendered, direction) => {
        expect(screen.getByText(said(direction, 'student.enrollments.empty.title'))).toBeTruthy();
        await fireEvent.press(
          screen.getByRole('button', { name: said(direction, 'student.enrollments.empty.action') }),
        );
      },
    );
    expect(mockNavigate).toHaveBeenCalledWith('/(student)/(tabs)/discovery');
  });
});

describe('CredentialsEmpty', () => {
  it('says there is no ijazah yet and leads to the enrollments', async () => {
    mockNavigate.mockReset();
    await inBothDirections(
      () => <CredentialsEmpty />,
      async (_rendered, direction) => {
        expect(screen.getByText(said(direction, 'student.credentials.empty.title'))).toBeTruthy();
        await fireEvent.press(
          screen.getByRole('button', { name: said(direction, 'student.credentials.empty.action') }),
        );
      },
    );
    expect(mockNavigate).toHaveBeenCalledWith('/(student)/(tabs)/enrollments');
  });
});
