// 002:T218 (N6): one rule for what people type. A text keeps its line breaks and tabs and no other
// control character: a NUL is refused by the database, so it answered a 500. A line keeps none.
//
// For INPUTS only: an answer carries what is stored, and a text stored before this rule must still
// be read (`apps/api/src/surfaces/typed-text.spec.ts` walks every input and every answer).
//
// One pattern each, never two: the contract snapshot reads a field's type from its JSON Schema.
import { z } from 'zod';

interface Length {
  /** The fewest characters after trimming; none where absent. */
  readonly min?: number;
  readonly max: number;
}

/** No control character but a line feed, a carriage return and a tab. */
const TEXT = /^(?:[^\p{Cc}]|[\n\r\t])*$/u;

/** No control character at all. */
const LINE = /^[^\p{Cc}]*$/u;

/**
 * A name: a line with at least one letter, and none of what is not seen or turns the line round: no
 * line or paragraph separator, and no format character but the zero-width non-joiner and joiner,
 * which Arabic and Persian spelling needs (`certificateName`'s rule, `account.ts`).
 */
const NAME = /^(?=.*\p{L})(?:[^\p{Cc}\p{Zl}\p{Zp}\p{Cf}]|[\u200C\u200D])*$/u;

const trimmed = ({ min = 0, max }: Length) => z.string().trim().min(min).max(max);

/** A message, a reason, a note: several lines allowed. */
export const typedText = (length: Length) => trimmed(length).regex(TEXT);

/** A search, a one-line field. */
export const typedLine = (length: Length) => trimmed(length).regex(LINE);

/** A person's name as shown to others. */
export const typedName = (length: Length) => trimmed(length).regex(NAME);
