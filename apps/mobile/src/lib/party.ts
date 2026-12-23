// T007 (`003:T090`; FR-426): the other party of an enrollment as the lists draw them. A deleted
// account has no name (FR-141 erased it): the server answers `displayNameOrNull: null` with
// `deleted: true`, and the phone draws the role word ADR 0015 names, «معلم محذوف» or «طالب محذوف»,
// never an empty line. The deprecated `displayName` is not read (the note under T007 of
// specs/004-sessions/tasks.md). 005:T049 (T044): a party with no name that is not deleted (its name
// withheld after a gender correction) reads «الاسم غير متاح», never «محذوف».
import type { Gender, ListedPartyName } from '@ijazah/contracts';

import { type MessageKey, useT } from '../i18n';
import { useMe } from './account';

/** Which party the name is of, for the stand-in's role word. */
export type PartyRole = 'teacher' | 'student';

const STAND_IN: Readonly<Record<PartyRole, MessageKey>> = {
  teacher: 'common.party.deletedTeacher',
  student: 'common.party.deletedStudent',
};

type NamedParty = Pick<ListedPartyName, 'displayNameOrNull' | 'deleted'>;

/** The party's name, or the stand-in for a deleted one or one with none, in the page's language. */
export function usePartyName(): (party: NamedParty, role: PartyRole) => string {
  const t = useT();
  return (party, role) => {
    if (party.deleted) return t(STAND_IN[role]);
    return party.displayNameOrNull ?? t('common.party.unavailable');
  };
}

/** What an avatar's letters are taken from: the name, nothing for a deleted party. */
export function avatarNameOf(party: NamedParty): string {
  return party.deleted ? '' : (party.displayNameOrNull ?? '');
}

// 002:T235 (the owner's yes, round 1, 6): «الشيخ» before a male teacher's name and «المعلمة» before
// a female teacher's, wherever a teacher's name is shown, in both roles' screens. Sessions are
// same-gender only (SRS §3.7.1, DEC-39), so the teacher's gender is the signed-in account's own
// (`account.me`): no server field. Until the account is read the name is drawn as it is.

/** The direction marks a translation may carry (T109), left out when comparing a name's start. */
const MARKS = /[\u2066-\u2069\u200E\u200F]/g;

/**
 * How a teacher writes the title in the name itself, as its first word (T235's follow-up, DC-B):
 * with or without the article, «ه» for «ة», and the English spellings in use. «شيخة» without its
 * article is left out: it is a woman's first name.
 */
const WRITTEN_TITLE: Readonly<Record<Gender, RegExp>> = {
  female: /^(?:(?:ال)?معلم[ةه]|الشيخ[ةه]|mu['’ʿ]?allima[ht]?|sh(?:ay|ei|ai)khah?)(?:\s|$)/i,
  male: /^(?:(?:ال)?شيخ|sh(?:ay|ei|ai)kh)(?:\s|$)/i,
};

/** Whether `name` already opens with the gender's title, in either language, as a whole word. */
function alreadyTitled(name: string, gender: Gender): boolean {
  return WRITTEN_TITLE[gender].test(name.replace(MARKS, '').trimStart());
}

/**
 * A teacher's name without the title written in it, for the greeting, which says the title itself
 * after «يا»: «يا شيخ أحمد», never «يا شيخ الشيخ أحمد» (PR #185 r1, M16). A name that is a title alone
 * stays as it is.
 */
export function untitledName(name: string, gender: Gender): string {
  if (!alreadyTitled(name, gender)) return name;
  const bare = name.replace(MARKS, '').trimStart().replace(WRITTEN_TITLE[gender], '').trimStart();
  return bare === '' ? name : bare;
}

/**
 * First names of more than one word: «عبد الرحمن», «عبد رب النبي», «أبو بكر», «سيف الدين», «عطا الله»,
 * «فاطمة الزهراء», and the English spellings («Abd El Rahman», «Abu Bakr», «Nour El-Din»).
 */
const COMPOUND = [
  /^(?:عبد\s+رب|عبد|[أا]بو|[أا]م|[أا]مة|ابن)\s+\S+/,
  /^\S+\s+(?:الدين|الله|ال[إا]سلام|الرحمن|الحق|الزهراء)(?=\s|$)/,
  /^(?:abd|abdul|abdel|abu|abou|umm?|ibn)\s+(?:(?:al|el|ar|er|ul|ur)\s+)?\S+/i,
  /^\S+\s+(?:(?:al|el|ed|ud)[\s-]?)?(?:din|deen|allah)(?=\s|$)/i,
];
/** What some write before the name itself: «د. أحمد», «دكتور أحمد», «Dr Ahmad». */
const HONORIFIC =
  /^(?:(?:ال)?(?:دكتور|[أا]ستاذ)[ةه]?\s+|[دأام]\s*[./]\s*|(?:dr|prof|mrs?|ms)(?:\s*\.\s*|\s+))(?=\S)/i;

/**
 * T272 (the owner, 2026-12-23): the first name alone, as the greeting of both homes calls a person,
 * whatever the length of the full name.
 */
export function firstNameOf(name: string): string {
  const bare = name.replace(MARKS, '').trim().replace(HONORIFIC, '');
  for (const compound of COMPOUND) {
    const found = compound.exec(bare);
    if (found !== null) return found[0];
  }
  return bare.split(/\s+/)[0] ?? bare;
}

/** A teacher's name with the title before it, by the viewer's gender (the teacher's own). */
export function useTeacherTitle(): (name: string) => string {
  return useTitledFor(useMe().data?.gender);
}

/**
 * The same, by a gender the screen already holds (PR #181 CI: the student's home passes the
 * student's own, so it reads no account of its own).
 */
export function useTitledFor(gender: Gender | undefined): (name: string) => string {
  const t = useT();
  return (name) =>
    gender === undefined || alreadyTitled(name, gender)
      ? name
      : t('common.party.titled', { gender, name });
}

/** A teacher party's name, titled; a deleted party's or a withheld name's stand-in is not. */
export function useTeacherName(): (party: NamedParty) => string {
  const name = usePartyName();
  const title = useTeacherTitle();
  return (party) =>
    party.deleted || party.displayNameOrNull === null
      ? name(party, 'teacher')
      : title(party.displayNameOrNull);
}
