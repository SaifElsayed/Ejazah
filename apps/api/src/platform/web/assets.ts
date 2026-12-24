// T019 (PR #79 review, owner's decision 2026-10-19): the design's two stylesheets, read once at
// start with a content hash, so a page links `tokens.<hash>.css` and the browser's year-long
// `immutable` cache can never serve a stale design: a new build is a new name, and the old name is
// simply never linked again. The bare names stay answerable for a hand-written link, revalidated
// on every request (`no-cache` with an ETag), never cached as immutable.
//
// The copies live in `apps/api/src/platform/web/assets/`, written by `scripts/build-tokens.ts`
// under `check:generated`; they are read from the package root so the built `dist/` (which `tsc`
// emits without assets) serves the same files. A missing file is a build that did not run, and
// stops the start.
//
// 002:T290: the public site's own files, beside its page in `site/`, are served the same way: its
// sheet, its pictures and the design's font. The sheet names its fonts by their hashed names too.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

/** Where the design's stylesheets are served (public-pages.md "The pages"). */
export const DESIGN_ASSETS_PATH = '/public/design';

/** The two stylesheets every page links, in order: the tokens, then the components. */
export const DESIGN_STYLESHEETS = ['tokens.css', 'components.css'] as const;

const SITE_STYLESHEET = 'site.css';

/** 002:T290: what the public site's page shows and its sheet names; the fonts first, for the sheet. */
const SITE_FILES = [
  'IBMPlexSansArabic-Regular.woff2',
  'IBMPlexSansArabic-Medium.woff2',
  'IBMPlexSansArabic-Bold.woff2',
  'logo.svg',
  'play.svg',
  'room.webp',
  'room-en.webp',
  'ijazah.webp',
  'ijazah-en.webp',
  'mushaf.webp',
  'cert.webp',
] as const;

export type SiteFile = (typeof SITE_FILES)[number];

type AssetName = (typeof DESIGN_STYLESHEETS)[number] | typeof SITE_STYLESHEET | SiteFile;

const CONTENT_TYPES: Readonly<Record<string, string>> = {
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.webp': 'image/webp',
  '.woff2': 'font/woff2',
};

/** How many hex characters of the SHA-256 name a build: enough to never collide, short in a link. */
const HASH_LENGTH = 16;

const ASSETS_DIRECTORY = new URL('../../../src/platform/web/assets/', import.meta.url);
const SITE_DIRECTORY = new URL('../../../src/platform/web/site/', import.meta.url);

export interface DesignAsset<Body extends string | Buffer = string | Buffer> {
  /** The bare name, `tokens.css`. */
  readonly name: AssetName;
  /** The name a page links, `tokens.<hash>.css`: immutable, since a new build is a new name. */
  readonly hashedName: string;
  /** The content hash, also the ETag of the bare name. */
  readonly hash: string;
  readonly contentType: string;
  readonly body: Body;
}

function assetOf<Body extends string | Buffer>(name: AssetName, body: Body): DesignAsset<Body> {
  const hash = createHash('sha256').update(body).digest('hex').slice(0, HASH_LENGTH);
  const dot = name.lastIndexOf('.');
  const contentType = CONTENT_TYPES[name.slice(dot)];
  if (contentType === undefined) throw new Error(`assets: no content type for ${name}`);
  const hashedName = `${name.slice(0, dot)}.${hash}${name.slice(dot)}`;
  return { name, hashedName, hash, contentType, body };
}

let loaded: readonly DesignAsset<string>[] | undefined;

/** The two assets, read once on first use. */
export function designAssets(): readonly DesignAsset<string>[] {
  loaded ??= DESIGN_STYLESHEETS.map((name) =>
    assetOf(name, readFileSync(new URL(name, ASSETS_DIRECTORY), 'utf8')),
  );
  return loaded;
}

let loadedSite: ReadonlyMap<string, DesignAsset> | undefined;

/** 002:T290: the site's files by their bare names, read once on first use. */
export function siteAssets(): ReadonlyMap<string, DesignAsset> {
  if (loadedSite === undefined) {
    const files = SITE_FILES.map((name) =>
      assetOf(name, readFileSync(new URL(name, SITE_DIRECTORY))),
    );
    const sheet = files.reduce(
      (css, { name, hashedName }) => css.replaceAll(`url('${name}')`, `url('${hashedName}')`),
      readFileSync(new URL(SITE_STYLESHEET, SITE_DIRECTORY), 'utf8'),
    );
    const all = [...files, assetOf(SITE_STYLESHEET, sheet)];
    loadedSite = new Map(all.map((asset) => [asset.name, asset]));
  }
  return loadedSite;
}

/** 002:T290: the hashed address of one of the site's files, its sheet unless another is named. */
export function siteHref(name: SiteFile | typeof SITE_STYLESHEET = SITE_STYLESHEET): string {
  const asset = siteAssets().get(name);
  if (asset === undefined) throw new Error(`assets: no site file ${name}`);
  return `${DESIGN_ASSETS_PATH}/${asset.hashedName}`;
}

/** The hrefs a page links, hashed. */
export function designStylesheetHrefs(): readonly string[] {
  return designAssets().map((asset) => `${DESIGN_ASSETS_PATH}/${asset.hashedName}`);
}

/** The asset a requested file name denotes, and whether that name is the immutable one. */
export function findDesignAsset(
  file: string,
): { readonly asset: DesignAsset; readonly immutable: boolean } | undefined {
  for (const asset of [...designAssets(), ...siteAssets().values()]) {
    if (file === asset.hashedName) return { asset, immutable: true };
    if (file === asset.name) return { asset, immutable: false };
  }
  return undefined;
}
