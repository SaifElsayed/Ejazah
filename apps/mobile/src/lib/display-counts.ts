// T197 (ADR 0030 Consequences; docs/design/screens.md, «Rules decided on 2026-12-09»): how many
// cards or rows a list shows. The owner's counts are code constants, not settings: a summary page
// (a home, an enrollment's details) shows a small fixed count of each list and links to a full page
// for the rest; a full page shows everything, `PAGE_SIZE` at a time. The teacher's «بقية اليوم»
// shows every halaqa left today, so it has no count.

/** «مطلوب منك» on the student's home and the teacher's «اليوم»: up to 3 rows. */
export const NEEDS_YOU_ROWS = 3;

/** The hero card: the one nearest halaqa. */
export const HERO_HALAQAT = 1;

/** «مواعيدك القادمة» on the student's home: exactly the next 3 after the hero, with no «عرض الكل». */
export const UPCOMING_ON_HOME = 3;

/** «معلمون متاحون هذا الأسبوع» on the student's home with no enrollment. */
export const AVAILABLE_TEACHERS_ON_HOME = 2;

/** An enrollment's details, both roles: at most 4 upcoming halaqat, «كل الحلقات» always. */
export const UPCOMING_ON_ENROLLMENT = 4;

/** «قادم لك» on the teacher's «مستحقاتي». */
export const EXPECTED_DUES_CARDS = 3;

/** A full page (Explore, notifications, what was paid): one load. */
export const PAGE_SIZE = 20;
