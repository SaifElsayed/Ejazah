// 003:T133 of specs/003-booking (SRS FR-MAKEUP-3 as amended: «The Teacher never sees the Student's
// other bookings»; B-MK's lane rules, «the teacher never reads the student's other bookings»): no
// screen the teacher can reach draws why a make-up time is busy for the student. The busy state, its
// `withOtherTeacher` and their hints live in the student's tree alone, which the teacher's tree never
// imports (R-MOBILE-1); this scan of the phone's source outside it, the shared tree, the teacher's
// tree, the routes and the libraries, refuses any file that reads `makeupOptions` or
// `withOtherTeacher`, or names a busy hint, naming its file and line. The specs' doubles are not
// screens, so they are left out.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';

import { describe, expect, it } from '@jest/globals';

const sourceRoot = path.resolve(__dirname, '../../..');

/** The student's own trees: the features and the routes behind the student's guard. */
const STUDENT_ONLY = [
  path.join(sourceRoot, 'features', 'student'),
  path.join(sourceRoot, 'app', '(student)'),
];

const BUSY_REASON = /withOtherTeacher|makeupOptions|student\.makeupTimes\.hint/;

function sourceFiles(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(folder, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === '__tests__' || STUDENT_ONLY.includes(full)) return [];
      return sourceFiles(full);
    }
    return /\.tsx?$/.test(entry.name) && !/\.spec\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

/** `file:line` for each line of a teacher-reachable file that names the busy reason. */
function busyReasons(files: readonly string[]): string[] {
  return files.flatMap((file) =>
    readFileSync(file, 'utf8')
      .split('\n')
      .flatMap((line, index) =>
        BUSY_REASON.test(line) ? [`${path.relative(sourceRoot, file)}:${index + 1}`] : [],
      ),
  );
}

describe('the teacher’s screens show no busy reason (FR-MAKEUP-3 as amended)', () => {
  it('scans the teacher’s, the shared and the routes’ source, and the student’s is left out', () => {
    const files = sourceFiles(sourceRoot).map((file) => path.relative(sourceRoot, file));
    expect(files).toEqual(
      expect.arrayContaining([
        path.join('features', 'teacher', 'sessions', 'remedy-rows.ts'),
        path.join('features', 'shared', 'room', 'pre-session.ts'),
        path.join('app', '(teacher)', '_layout.tsx'),
      ]),
    );
    expect(files.some((file) => file.startsWith(path.join('features', 'student')))).toBe(false);
  });

  it('no teacher-reachable file reads `makeupOptions` or `withOtherTeacher`, or names a busy hint', () => {
    expect(busyReasons(sourceFiles(sourceRoot))).toEqual([]);
  });
});
