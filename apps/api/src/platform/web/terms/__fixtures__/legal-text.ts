// R1 T208 (SRS DEC-143): the owner's legal texts, read as the blocks a page must show. The two
// Markdown files beside the pages' specs (`terms-ar.md` here, `privacy/__fixtures__/privacy-ar.md`)
// are byte copies of `ejazah-tools\legal\` (2026-12-12; 002:T229's additions of 2026-12-18; the
// Terms' line of 002:T247, 2026-12-19, and 004:T109's and 006:T080's, 2026-12-23; the privacy policy of 002:T267, 2026-12-23); the draft banner (everything before the first `---`) is not
// the text, and the date's placeholder is filled as the pages fill it.
//
// A block is a heading, a paragraph, a list item or a table cell, with its text on one line: the
// Markdown's `**` marks and the HTML's tags left out, every run of white space one space.

/** What a page writes for each placeholder of the drafts. */
export const LEGAL_PLACEHOLDERS: Readonly<Record<string, string>> = {
  // The privacy policy's: 002:T267's text, its place written on 2026-12-24 (002:T290).
  '[تاريخ النشر]': '2026-12-24',
};

export type LegalBlockKind = 'h2' | 'p' | 'li' | 'th' | 'td';

/** One block, as `<kind>:<text>`. */
export type LegalBlock = `${LegalBlockKind}:${string}`;

function oneLine(text: string): string {
  return text.replace(/\s+/gu, ' ').trim();
}

/** The Terms' own date (004:T109, 006:T080), the privacy policy's beside it (002:T267). */
export const TERMS_PUBLISHED = '2026-12-24';

function filled(text: string, published: string): string {
  return Object.entries({ ...LEGAL_PLACEHOLDERS, '[تاريخ النشر]': published }).reduce(
    (result, [placeholder, value]) => result.split(placeholder).join(value),
    text,
  );
}

/** The text of a Markdown draft after its banner. */
export function legalTextOf(markdown: string): string {
  const lines = markdown.split('\n');
  const rule = lines.findIndex((line) => line.trim() === '---');
  if (rule === -1) throw new Error('the draft has no `---` after its banner');
  return lines.slice(rule + 1).join('\n');
}

/**
 * The blocks of a Markdown draft, banner left out, placeholders filled; `published` the date its
 * page shows (002:T247: the Terms' own, `TERMS_PUBLISHED`).
 */
export function markdownBlocks(
  markdown: string,
  published: string = LEGAL_PLACEHOLDERS['[تاريخ النشر]'] ?? '',
): LegalBlock[] {
  const blocks: LegalBlock[] = [];
  let inTable = false;
  for (const raw of legalTextOf(markdown).split('\n')) {
    const line = oneLine(filled(raw, published).replace(/\*\*/gu, ''));
    if (line === '') {
      inTable = false;
      continue;
    }
    if (line.startsWith('|')) {
      const cells = line
        .slice(1, line.endsWith('|') ? -1 : undefined)
        .split('|')
        .map(oneLine);
      if (cells.every((cell) => /^-+$/u.test(cell))) continue;
      const kind = inTable ? 'td' : 'th';
      inTable = true;
      for (const cell of cells) blocks.push(`${kind}:${cell}`);
      continue;
    }
    inTable = false;
    if (line.startsWith('## ')) blocks.push(`h2:${oneLine(line.slice(3))}`);
    else if (line.startsWith('- ')) blocks.push(`li:${oneLine(line.slice(2))}`);
    else blocks.push(`p:${line}`);
  }
  return blocks;
}

const ENTITIES: Readonly<Record<string, string>> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
};

/** The blocks of a page's body (its `<header>` left out), tags dropped, entities read. */
export function pageBlocks(page: string): LegalBlock[] {
  const afterHeader = page.slice(page.indexOf('</header>') + '</header>'.length);
  const body = afterHeader.slice(0, afterHeader.lastIndexOf('</main>'));
  const blocks = /<(h2|p|li|th|td)\b[^>]*>([\s\S]*?)<\/\1>/gu;
  return [...body.matchAll(blocks)].map((match): LegalBlock => {
    const kind = match[1] as LegalBlockKind;
    const text = (match[2] ?? '')
      .replace(/<[^>]*>/gu, '')
      .replace(/&(?:amp|lt|gt|quot|#39);/gu, (entity) => ENTITIES[entity] ?? entity);
    return `${kind}:${oneLine(text)}`;
  });
}
