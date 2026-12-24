// 005:T055 (the owner, 2026-12-24): the number under a certificate's chain, the generations between the
// grantor and the Prophet ﷺ, neither of them counted, as the people of the readings count a chain. The
// Companions who share a generation are one.
//
// The names are free text an administrator transcribes (FR-ISNAD-2), so he is looked for by every common
// way of writing him, and only where he can stand: first, or under what a chain names above him (the
// Lord of the worlds ﷻ, Jibril). Where he is not found there, no number is given: the certificate is
// permanent, and none is better than a wrong one (PR #189's third review, Major 1).

/** A name with its spelling levelled: one form for each letter, no marks, signs or doubled spaces. */
function levelled(name: string): string {
  return name
    .normalize('NFKC')
    .replaceAll(/[\p{M}\p{Cf}\u0640]/gu, '')
    .replaceAll(/[أإآٱ]/gu, 'ا')
    .replaceAll(/[ىیئ]/gu, 'ي')
    .replaceAll(/[ةہە]/gu, 'ه')
    .replaceAll('ک', 'ك')
    .replaceAll(/[^\p{L}]+/gu, ' ')
    .trim();
}

const PROPHETS = '(?:المرسلين|النبيين|الانبياء|الرسل|الخلق|الانام|البشر)';
const TITLES = '(?:و?(?:سيدنا|نبينا|مولانا|حبيبنا|رسولنا|شفيعنا|الحبيب) )*';
const NAMED = `(?:النبي|الرسول|المصطفي|(?:نبي|رسول) (?:الله|رب العالمين)|(?:سيد|اشرف|خاتم|امام|خير|افضل) ${PROPHETS})(?: |$)`;
const BLESSED = '(?:رسول الله|نبي الله|النبي|الرسول|صلي?|صلوات|صلعم|ص|عليه)(?: |$)';

/** «ﷺ» itself reads as its words once levelled. */
const THE_PROPHET = new RegExp(
  `^${TITLES}(?:${NAMED}|محمد(?: بن عبد الله)?(?:$| ${BLESSED}))`,
  'u',
);
const ABOVE_HIM =
  /^(?:الله|رب|الحق|المولي)(?: |$)|جبر(?:ا?ي)?يل|الروح الامين|امين الوحي|اللوح المحفوظ|ميكا(?:ي?يل|ل)|اسرافيل/u;

/** Origin first, the grantor's own generation last; null where the Prophet ﷺ is not found. */
export function generationsBetween(chain: readonly (readonly string[])[]): number | null {
  const below = chain.slice(0, -1).map((names) => names.map(levelled));
  for (const [index, names] of below.entries()) {
    if (names.some((name) => THE_PROPHET.test(name))) return below.length - index - 1;
    if (!names.some((name) => ABOVE_HIM.test(name))) return null;
  }
  return null;
}
