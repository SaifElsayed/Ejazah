// 002:T240 (the owner's round 2, 1): the pictures of an issued certificate's pages, which its own page
// in the app shows. The render job stores them beside the PDF, page 1 last, under keys derived from
// the PDF's, so no column names them: page 1 stored means every page is. A certificate rendered
// before them has none, and its page shows the download alone.
//
// ⚠️ They show what the PDF shows: a link to one is minted by `certificates.link` only, after its
// refusals, and they are removed wherever a generation's PDF is.
import type { StoragePort } from '../../platform/ports/storage/storage.port.js';

export const CERTIFICATE_PAGE_TYPE = 'image/png';

/** The key of a PDF's page, counted from 1: `…/0.pdf` has `…/0.page-1.png`. */
export function certificatePageKey(pdfKey: string, page: number): string {
  return `${pdfKey.replace(/\.pdf$/, '')}.page-${String(page)}.png`;
}

/** The keys of the pages stored beside a PDF, in order; empty when there is none. */
export async function certificatePageKeys(
  storage: Pick<StoragePort, 'exists'>,
  pdfKey: string,
): Promise<readonly string[]> {
  const keys: string[] = [];
  for (let page = 1; await storage.exists(certificatePageKey(pdfKey, page)); page += 1) {
    keys.push(certificatePageKey(pdfKey, page));
  }
  return keys;
}
