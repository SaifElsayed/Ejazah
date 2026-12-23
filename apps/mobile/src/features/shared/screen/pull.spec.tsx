// 002:T280: pulling a page down reads what is on the screen again, under the platform's circle, and
// only on the pages that say so.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { onlineManager, QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { act, screen } from '@testing-library/react-native';
import type { ReactElement } from 'react';
import { RefreshControl, type RefreshControlProps, Text } from 'react-native';

import { renderIn } from '../../../design/primitives/__tests__/harness';
import { StackScreen, TabScreen } from '.';

const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
/** What a pull that failed says, to one whose gender the page does not know. */
const FAILED = 'تعذّر التحديث. حاول مرة أخرى.';

afterEach(async () => {
  jest.useRealTimers();
  await act(() => onlineManager.setOnline(true));
  queries.clear();
});

/** The test preset's control draws nothing of its props and keeps the last one drawn. */
const drawn = RefreshControl as unknown as {
  latestRef: { readonly props: RefreshControlProps } | null;
};
beforeEach(() => {
  drawn.latestRef = null;
});
const turning = () => drawn.latestRef?.props.refreshing;
const pullDown = () => act(() => drawn.latestRef?.props.onRefresh?.());

/** A read answered when `answer` is called, on the page `frame` draws. */
async function page(frame: (body: ReactElement) => ReactElement) {
  const waiting: (() => void)[] = [];
  const queryFn = jest.fn(
    () => new Promise<string>((resolve) => waiting.push(() => resolve('answer'))),
  );
  function Body() {
    return <Text>{useQuery({ queryKey: ['page'], queryFn }).data ?? 'waiting'}</Text>;
  }
  await renderIn(
    'rtl',
    <QueryClientProvider client={queries}>{frame(<Body />)}</QueryClientProvider>,
  );
  const answer = () => act(async () => waiting.splice(0).forEach((done) => done()));
  await answer();
  return { queryFn, answer };
}

describe('PullDown', () => {
  it.each([
    [
      'a tab root',
      (body: ReactElement) => (
        <TabScreen pull header={null}>
          {body}
        </TabScreen>
      ),
    ],
    [
      'a pushed page',
      (body: ReactElement) => (
        <StackScreen pull header={null}>
          {body}
        </StackScreen>
      ),
    ],
  ])('%s: reads the page again, turning until it has answered', async (_name, frame) => {
    const { queryFn, answer } = await page(frame);
    expect(turning()).toBe(false);
    await pullDown();
    expect(turning()).toBe(true);
    expect(queryFn).toHaveBeenCalledTimes(2);
    await answer();
    expect(turning()).toBe(false);
    expect(screen.queryByText(FAILED)).toBeNull();
  });

  // PR #186 r2 m4: the page kept what it had, so nothing on it said that the read had failed.
  it('a read that fails: stops turning, says so in one line, and the line goes by itself', async () => {
    const { queryFn, answer } = await page((body) => (
      <TabScreen pull header={null}>
        {body}
      </TabScreen>
    ));
    jest.useFakeTimers();
    queryFn.mockRejectedValueOnce(new Error('the server is away'));
    await pullDown();
    expect(queryFn).toHaveBeenCalledTimes(2);
    expect(turning()).toBe(false);
    expect(screen.getByText('answer')).toBeTruthy();
    expect(screen.getByText(FAILED)).toBeTruthy();
    await act(() => jest.advanceTimersByTime(4000));
    expect(screen.queryByText(FAILED)).toBeNull();
    // An earlier failure is not said of a later pull that answered.
    await pullDown();
    await answer();
    expect(screen.queryByText(FAILED)).toBeNull();
  });

  it('never turns with no connection, and the read it waits for comes with the connection', async () => {
    const { queryFn, answer } = await page((body) => (
      <TabScreen pull header={null}>
        {body}
      </TabScreen>
    ));
    await act(() => onlineManager.setOnline(false));
    await pullDown();
    expect(turning()).toBe(false);
    expect(queryFn).toHaveBeenCalledTimes(1);
    await act(() => onlineManager.setOnline(true));
    expect(queryFn).toHaveBeenCalledTimes(2);
    await answer();
    expect(turning()).toBe(false);
  });

  it('a page that does not ask for it has none', async () => {
    await page((body) => <StackScreen header={null}>{body}</StackScreen>);
    expect(drawn.latestRef).toBeNull();
  });
});

// PR #186 r2 f1: the sixteen pages of SRS DEC-184, each with the files that draw it. Every frame of a
// page carries the pull, its empty and its failed state with it, and no other file does.
describe('the pages that are read again by a pull', () => {
  const features = path.resolve(__dirname, '../..');
  const pages: Readonly<Record<string, readonly string[]>> = {
    'the student’s home': ['student/home/screens/Main', 'student/home/screens/StudentHomeEmpty'],
    'the student’s «مطلوب منك»': ['student/home/screens/RequiredAll'],
    'the teachers': [
      'student/discovery/screens/Discovery',
      'student/discovery/screens/DiscoveryNoTeachers',
    ],
    'the student’s subscriptions': [
      'student/enrollments/screens/Enrollments',
      'student/enrollments/screens/EnrollmentsEmpty',
    ],
    'a subscription’s page': [
      'student/enrollments/screens/EnrollmentDetail',
      'student/programme/components/ProgrammePanel',
    ],
    'all its lessons': ['shared/enrollment-details/components/AllSessions'],
    'the certificates': [
      'student/certificates/screens/Certificates',
      'student/credentials/screens/CredentialsEmpty',
    ],
    'the notifications, of both': ['shared/notifications/screens/NotificationCentre'],
    'the teacher’s home': [
      'teacher/home/screens/TeacherHome',
      'teacher/home/screens/TeacherHomeEmpty',
    ],
    'the teacher’s «مطلوب منك»': ['teacher/home/screens/RequiredAll'],
    'the students': [
      'teacher/students/components/StudentList',
      'teacher/students/screens/TeacherStudentsEmpty',
    ],
    'a student’s page': ['teacher/students/screens/TeacherEnrollment'],
    'the times': [
      'teacher/availability/screens/Availability',
      'teacher/availability/screens/AvailabilityEmpty',
    ],
    'the dues': ['teacher/dues/screens/TeacherDues'],
    'the application': ['teacher/application/screens/ApplicationStatus'],
  };
  /** The frames of a file with no pull: the offer's page is where it is paid. */
  const without: Readonly<Record<string, number>> = {
    'student/programme/components/ProgrammePanel': 1,
  };

  /** Of a file's frames, how many carry the pull and how many do not. */
  function framesOf(file: string): { readonly pulled: number; readonly still: number } {
    const source = readFileSync(path.join(features, `${file}.tsx`), 'utf8');
    const frames = source.match(/<(?:TabScreen|StackScreen|FlatList)\b[^{]*/g) ?? [];
    const lists = source.match(/refreshControl=\{pull\.control\}/g)?.length ?? 0;
    const pulled = frames.filter((frame) => /\spull\b/.test(frame)).length + lists;
    return { pulled, still: frames.length - pulled };
  }

  it.each(Object.entries(pages))('%s', (_name, files) => {
    for (const file of files) {
      const { pulled, still } = framesOf(file);
      expect(pulled).toBeGreaterThan(0);
      expect({ file, still }).toEqual({ file, still: without[file] ?? 0 });
    }
  });

  it('and no other', () => {
    const named = Object.values(pages).flat();
    const others = readdirSync(features, { recursive: true, encoding: 'utf8' })
      .map((file) => file.replaceAll('\\', '/'))
      .filter((file) => file.endsWith('.tsx') && !/\.spec\.|__tests__|^shared\/screen\//.test(file))
      .map((file) => file.slice(0, -'.tsx'.length))
      .filter((file) => !named.includes(file) && framesOf(file).pulled > 0);
    expect(others).toEqual([]);
  });
});
