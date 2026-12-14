// 003:T133 of specs/003-booking (SRS DEC-111, FR-MAKEUP-3 as amended), shared by 004:T090 (SRS
// DEC-132; FR-456, FR-515 as amended): an occurrence of the teacher's make-up times as the phone draws
// it, for the student's remedy (`features/student/remedies/`) and the move request
// (`components/CancellationPanel.tsx`) alike: whether it may be picked and its id in a list. Why one
// is faded stays in the student's tree (`remedy.ts`'s `makeupOptionHint`, FR-MAKEUP-3 as amended:
// no teacher-reachable file names a busy reason; `teacher-reach.spec.ts`). Display only: the server
// decides again (`SLOT_NOT_OFFERED`).
import type { MakeupOption } from '@ijazah/contracts';

/** Whether `option` may be picked; a faded one is never pressed nor sent. */
export function isPickable(option: MakeupOption): boolean {
  return option.state === 'free';
}

/** One occurrence's id in a list: its make-up time and its local date. */
export const makeupOptionId = (option: Pick<MakeupOption, 'makeupTimeId' | 'localDate'>): string =>
  `${option.makeupTimeId}:${option.localDate}`;
