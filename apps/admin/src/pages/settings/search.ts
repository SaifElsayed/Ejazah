// 002:T291 (the owner, 2026-12-24: «لازم يكون في بحث في الاعدادات»): a setting is found by any words of
// its name, in the page's language and in any order. The Arabic is read past its marks, its hamzas and
// the word's own «ال», so «الدفع» finds «التذكير بالدفع».

/** A text as the search reads it: one form of each letter, no marks and no punctuation. */
function levelled(text: string): string {
  return text
    .normalize('NFKC')
    .toLowerCase()
    .replaceAll(/[\p{M}\p{Cf}\u0640]/gu, '')
    .replaceAll(/[أإآٱ]/gu, 'ا')
    .replaceAll('ى', 'ي')
    .replaceAll('ة', 'ه')
    .replaceAll(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Whether a name holds every word typed; null while nothing is typed, when every name is shown. */
export function nameSearch(typed: string): ((name: string) => boolean) | null {
  const words = levelled(typed)
    .split(' ')
    .filter((word) => word !== '')
    .map((word) => word.replace(/^ال(?=..)/u, ''));
  if (words.length === 0) return null;
  return (name) => {
    const read = levelled(name);
    return words.every((word) => read.includes(word));
  };
}
