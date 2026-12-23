// T049: the teacher's «طلابي» and «اليوم» on the user surface (specs/003-booking/contracts/
// app-surface.md "`enrollments` and the teacher's lists"; FR-391, FR-392, FR-393, FR-395).
//
// `teacher.students.list` answers the teacher's own students' enrollments in the two tabs of
// `enrollments.ts`, the active one by next session; `query` is the start of the student's name,
// folded by the server in either tab (FR-391, ADR 0021 D6, R-203). `teacher.students.get` is one of
// them with every session; `teacher.today` the sessions of the teacher's local day. A student is
// named by display name, with their user id for the report and flag sheet (005:T021, Q-T4 (a)): no
// other id, photo, date of birth, minor flag, document or dispute history reaches the teacher
// (FR-395, R-HONEST-4), and zod strips any field the schemas do not name.
import { z } from 'zod';

import { enrollmentStatus } from './checkout.js';
import { enrollmentIjazahRequest } from './ijazah-requests.js';
import { DISCOVERY_QUERY_MAX_LENGTH } from './discovery.js';
import {
  enrollmentListCursor,
  enrollmentListTab,
  enrollmentProgress,
  enrollmentTerms,
  homePlacedSession,
  listedPartyName,
  listedSession,
  sessionJoinPeriod,
} from './enrollments.js';
import { calendarDate, timeZone } from './onboarding.js';
import { enrollmentProgramme } from './programme.js';
import { typedLine } from './text.js';

/**
 * The student as the teacher's screens draw them: a name, its initial the avatar; a deleted
 * student's stand-in (T007, FR-426). 005:T021 (FR-611, FR-614; Q-T4 (a)): and their user id, which
 * the teacher's report and flag sheet names, a deleted student's too, as the student's
 * `teacher.teacherId` (`enrollments.ts:123`); the server still checks the pairing. Additive
 * (R-API-9).
 */
const listedStudent = z.object({ studentId: z.uuid(), ...listedPartyName.shape });

export const teacherStudentsListInput = z.object({
  tab: enrollmentListTab,
  /** The start of the student's name, folded by the server (FR-391, R-203). */
  query: typedLine({ min: 1, max: DISCOVERY_QUERY_MAX_LENGTH }).optional(),
  cursor: enrollmentListCursor.optional(),
});

/** One of the teacher's students' enrollments (FR-391). */
export const teacherStudentItem = z.object({
  enrollmentId: z.uuid(),
  student: listedStudent,
  summary: enrollmentTerms,
  status: enrollmentStatus,
  ...enrollmentProgress.shape,
  /** 004:T074 (FR-506): paused to the teacher, as `studentEnrollmentItem`'s `paused` reads. */
  paused: z.boolean(),
  /**
   * 004:T082 (FR-513): an administrator's direct end, as `studentEnrollmentItem`'s `endedByAdmin`
   * reads: the reason both parties are shown, never the internal note. Additive (R-API-9).
   */
  endedByAdmin: z.object({ reason: z.string() }).optional(),
  /**
   * 006:T020 (B-P4's conflict check, Q-3 (a), the owner, 2026-11-25): a programme's enrollment, as
   * `studentEnrollmentItem`'s `programme` reads. Additive (R-API-9).
   */
  programme: enrollmentProgramme.optional(),
});

export const teacherStudentsListOutput = z.object({
  items: z.array(teacherStudentItem),
  nextCursor: enrollmentListCursor.optional(),
});

export const teacherStudentsGetInput = z.object({ enrollmentId: z.uuid() });

/** The enrollment and every session of it by sequence number (`TeacherEnrollment`). */
export const teacherStudentsGetOutput = teacherStudentItem.extend({
  sessions: z.array(listedSession),
  /**
   * 005:T006 (FR-608; app-surface.md, «Enrollment reads gain»): the enrollment's latest ijazah
   * request, its rejection's reason included, null without one.
   */
  ijazahRequest: enrollmentIjazahRequest.nullable(),
});

/** One session of the teacher's day, with its enrollment's student and package line. */
export const teacherTodaySession = listedSession.extend({
  enrollmentId: z.uuid(),
  student: listedStudent,
  summary: enrollmentTerms,
  /**
   * 002:T243 (diff D, #12): the enrollment's sessions, what «الحلقة n من m» is counted from (003:T140's
   * `enrollmentProgress`; never the stored sequence number), as the student's hero answers them.
   * Absent from an older server, and on «مواعيدك القادمة», which draws no place (R-API-9).
   */
  placed: z.array(homePlacedSession).optional(),
});

// 003:T139 (SRS DEC-134; FR-391, FR-415 as amended and new; the notes items 16, 17, 50ح, 55): «اليوم»'s
// additions, each optional (R-API-9: an older server answers none). «مطلوب منك»: every row waiting on
// the teacher, the nearest deadline first: a student's move request, a student's weekly-time change,
// and the offer to write after the assessment. The hero: the session under way or the nearest today,
// with its join period; with none left today, the next session. Then the 3 after it, on every day,
// today's or later days' (SRS DEC-185, 002:T282; before, on a day with no session only).

/** «مواعيدك القادمة»: the 3 after the hero or the next session (the notes item 53; a code constant). */
export const TODAY_NEXT_SESSIONS = 3;

/** What a row of the teacher's «مطلوب منك» asks of them. */
export const teacherHomeRowKind = z.enum(['answer_move', 'answer_time_change', 'write_offer']);

/** One row: its kind, the enrollment and student it is about, the session if one, and its deadline. */
export const teacherHomeRow = z.object({
  kind: teacherHomeRowKind,
  enrollmentId: z.uuid(),
  student: listedStudent,
  summary: enrollmentTerms,
  session: listedSession.optional(),
  /**
   * R3 integration (004:T090; FR-391's «with its new time»): a move request's new time, its instant
   * and zone, once the student chose one (`answer_move` only; additive, R-API-9).
   */
  requested: z.object({ startsAt: z.iso.datetime(), timezone: timeZone }).optional(),
  dueAt: z.iso.datetime(),
  /**
   * 006:T079 (SRS DEC-183): `write_offer` only, true while the offer's time is open: `dueAt` is then
   * when it is late, passed or not, and never when the row ends. Additive (R-API-9).
   */
  openEnded: z.literal(true).optional(),
});

/** The hero: one session of the day, with when its join opens and closes (`sessions.get`'s rule). */
export const teacherTodayHero = teacherTodaySession.extend({ join: sessionJoinPeriod });

/** The teacher's local day in the teacher's zone, and its sessions by start (`TeacherHome`). */
export const teacherTodayOutput = z.object({
  localDate: calendarDate,
  timezone: timeZone,
  sessions: z.array(teacherTodaySession),
  required: z.array(teacherHomeRow).optional(),
  /**
   * Review 3, L2-1: the students' claims that the assessment did not happen, each waiting on the
   * teacher's answer until `answerBy`, the nearest first; absent for none. A field of its own, as the
   * student's `assessmentClaimWaiting`, never a row kind. Additive (R-API-9).
   */
  assessmentClaimsWaiting: z
    .array(
      z.object({
        enrollmentId: z.uuid(),
        sessionId: z.uuid(),
        startsAt: z.iso.datetime(),
        student: listedStudent,
        answerBy: z.iso.datetime(),
      }),
    )
    .optional(),
  hero: teacherTodayHero.optional(),
  next: teacherTodaySession.optional(),
  upcoming: z.array(teacherTodaySession).max(TODAY_NEXT_SESSIONS).optional(),
});

export type TeacherStudentsListInput = z.infer<typeof teacherStudentsListInput>;
export type TeacherStudentItem = z.infer<typeof teacherStudentItem>;
export type TeacherStudentsListOutput = z.infer<typeof teacherStudentsListOutput>;
export type TeacherStudentsGetInput = z.infer<typeof teacherStudentsGetInput>;
export type TeacherStudentsGetOutput = z.infer<typeof teacherStudentsGetOutput>;
export type TeacherTodaySession = z.infer<typeof teacherTodaySession>;
export type TeacherTodayOutput = z.infer<typeof teacherTodayOutput>;
export type TeacherHomeRowKind = z.infer<typeof teacherHomeRowKind>;
export type TeacherHomeRow = z.infer<typeof teacherHomeRow>;
export type TeacherTodayHero = z.infer<typeof teacherTodayHero>;
