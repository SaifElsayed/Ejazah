// R1 T200, the server's part (SRS DEC-130; DEC-80 as amended): the Arabic the server writes for a
// person itself (its mails, the panel's audit kind words and target names, the pages it renders)
// says «حلقة», «مسار الحفظ» and «اعتراض», and never «بوابة الدفع» or «المنصة». Every source file
// of `apps/api/src` is read, specs and fixtures left out, its comment lines dropped (a comment
// quoting the owner's words is not user text), and no refused word may stand in what is left.
//
// One folder is not read here: `web/terms/`. R1 T208 copied the owner's Terms of 2026-12-12 into it
// as written, and the legal text says «بوابة الدفع» (section 6) and «النزاعات» (section 12); a legal
// text is copied, never rewritten, so the words wait for the owner. `web/privacy/` is read (T208).
// `web/i18n/` is read: it is generated from the phone catalogue (`scripts/build-web-copy.ts`),
// swept at that source by T200's catalogue test, and read here as well once the integration
// regenerated it.
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

const SOURCE = fileURLToPath(new URL('../../', import.meta.url));

/** The folder whose text another source owns (above). */
const NOT_READ = ['platform/web/terms/'];

/** Each refused word, and the pattern that finds it in any of its forms. */
const REFUSED: readonly (readonly [string, RegExp])[] = [
  // جلسة، الجلسة، جلسات، جلستك، جلساتك، بجلستك…
  ['جلسة', /جلس(?:ة|ات|ت)/u],
  ['مسار التسميع', /مسار\s+التسميع/u],
  ['بوابة الدفع', /بوابة\s+الدفع/u],
  ['نزاع', /نزاع/u],
  ['المنصة', /المنص(?:ة|ّة)/u],
];

/** Every `.ts` and `.html` file under `directory`, specs and fixtures left out. */
function sourceFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return entry.name === '__fixtures__' ? [] : sourceFiles(path);
    const read =
      (entry.name.endsWith('.ts') || entry.name.endsWith('.html')) &&
      !entry.name.endsWith('.spec.ts') &&
      !entry.name.endsWith('.fixtures.ts') &&
      !entry.name.endsWith('.d.ts');
    return read ? [path] : [];
  });
}

/** A line that is only a comment: `//`, or a line of a block comment. */
const COMMENT_LINE = /^\s*(?:\/\/|\/\*|\*)/u;

interface Found {
  readonly file: string;
  readonly line: number;
}

function found(pattern: RegExp): Found[] {
  return sourceFiles(SOURCE).flatMap((path) => {
    const file = relative(SOURCE, path).split('\\').join('/');
    if (NOT_READ.some((folder) => file.startsWith(folder))) return [];
    return readFileSync(path, 'utf8')
      .split('\n')
      .flatMap((text, index) =>
        !COMMENT_LINE.test(text) && pattern.test(text) ? [{ file, line: index + 1 }] : [],
      );
  });
}

describe('the server’s own Arabic user text (R1 T200, SRS DEC-130)', () => {
  it('reads the files that hold it', () => {
    const read = sourceFiles(SOURCE).map((path) => relative(SOURCE, path).split('\\').join('/'));
    expect(read).toEqual(
      expect.arrayContaining([
        'modules/admin/labels/target-label.ts',
        'modules/admin/labels/target-name.ts',
        'modules/identity/mail/code-mail.ts',
        'modules/identity/mail/deletion-mail.ts',
        'modules/identity/mail/admin-invite-mail.ts',
        'platform/web/route.ts',
        'platform/web/stand-in-checkout.ts',
      ]),
    );
  });

  it.each(REFUSED)('never says «%s»', (_word, pattern) => {
    expect(found(pattern)).toEqual([]);
  });
});
