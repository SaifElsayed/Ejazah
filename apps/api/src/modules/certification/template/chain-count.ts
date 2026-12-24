// 005:T055 (the owner, 2026-12-24): the number under a certificate's chain, the generations between the
// grantor and the Prophet ﷺ, neither of them counted, as the people of the readings count a chain. The
// Companions who share a generation are one.
//
// The names are free text an administrator transcribes (FR-ISNAD-2), so he is looked for by every common
// way of writing him, and only where he can stand: first, or under what a chain names above him (the
// Lord of the worlds ﷻ, Jibril). Where he is not found there, no number is given: the certificate is
// permanent, and none is better than a wrong one (PR #189's third review, Major 1; its fourth, Minor 1).

/**
 * A name with its spelling levelled: one form for each letter, no marks, signs or doubled spaces. A
 * joined sign («ﷺ», «ﷲ») reads as its words, apart from the word it is written against.
 */
function levelled(name: string): string {
  return name
    .replaceAll(/[\uFDF0-\uFDFB]/gu, ' $& ')
    .normalize('NFKC')
    .replaceAll(/[\p{M}\p{Cf}\u0640]/gu, '')
    .replaceAll(/[أإآٱ]/gu, 'ا')
    .replaceAll(/[ىیئ]/gu, 'ي')
    .replaceAll(/[ةہە]/gu, 'ه')
    .replaceAll('ک', 'ك')
    .replaceAll(/[^\p{L}]+/gu, ' ')
    .replaceAll(/(^| )عبدالله(?= |$)/gu, '$1عبد الله')
    .trim();
}

const TITLES = '(?:و?(?:سيدنا|نبينا|مولانا|حبيبنا|رسولنا|شفيعنا|الحبيب) )*';
const BLESSING =
  '(?:صلي? الله|صلوات (?:الله|ربي?)|صلعم|ص$|عليه (?:الصلاه|السلام|افضل|وعلي|من الله|صلوات))';
const MESSENGER = '(?:النبي|الرسول|(?:نبي|رسول) (?:الله|رب العالمين))(?: |$)';
/** Titles people are named after too: his only with his blessing or his name beside them. */
const PRAISED =
  '(?:المصطفي|(?:سيد|اشرف|خاتم|امام|خير|افضل) (?:المرسلين|النبيين|الانبياء|الرسل|الخلق|الانام|البشر)(?: والمرسلين)?)';
const MUHAMMAD = `محمد(?: بن عبد الله)?(?:$| ${BLESSING}| (?:رسول الله|نبي الله|النبي|الرسول)(?: |$))`;

const THE_PROPHET = new RegExp(
  `^${TITLES}(?:${MESSENGER}|${MUHAMMAD}|${PRAISED} ${TITLES}(?:${BLESSING}|محمد(?: |$)))`,
  'u',
);
const JIBRIL = 'جبر(?:ا?ي)?يل';
/** «الرسول ﷺ سمعه من جبريل» is the Prophet's row; «الرسول الكريم جبريل» is Jibril's own. */
const HEARD_FROM_JIBRIL = new RegExp(
  `(?:محمد|${BLESSING}).* (?:من|عن) (?:\\p{L}+ ){0,3}${JIBRIL}`,
  'u',
);
const NAMES_JIBRIL = new RegExp(JIBRIL, 'u');
const ABOVE_HIM = new RegExp(
  `^(?:الله|رب|الحق|المولي)(?: |$)|${JIBRIL}|الروح الامين|امين الوحي|اللوح المحفوظ|ميكا(?:ي?يل|ل)|اسرافيل`,
  'u',
);

function isTheProphet(name: string): boolean {
  return THE_PROPHET.test(name) && (!NAMES_JIBRIL.test(name) || HEARD_FROM_JIBRIL.test(name));
}

/** Origin first, the grantor's own generation last; null where the Prophet ﷺ is not found. */
export function generationsBetween(chain: readonly (readonly string[])[]): number | null {
  const below = chain.slice(0, -1).map((names) => names.map(levelled));
  for (const [index, names] of below.entries()) {
    if (names.some(isTheProphet)) return below.length - index - 1;
    if (!names.some((name) => ABOVE_HIM.test(name))) return null;
  }
  return null;
}
