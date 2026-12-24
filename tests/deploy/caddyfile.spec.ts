// 002:T147 (W7; research R-18, SRS NFR-SEC-11; the owner's Q-T1 (a), 2026-11-19): the
// administrator panel's host is a committed Caddy site block, `deploy/Caddyfile`, serving the
// panel's build as static files with the browser security headers and a closed Content Security
// Policy. The panel's session token sits in `sessionStorage`, so a script injected into the page
// could read it: the policy runs only the panel's own scripts, and no other site may frame it.
//
// The file is read, never run: no Caddy binary is installed for the suite. The deploy days check
// the same file with `caddy validate` and the served headers with `curl -I` (docs/RUNBOOK.md,
// «Hosted deploy»). The panel's site block is read, its comments set aside, and, since T188, the
// API's site block and the proxies Caddy trusts; since 002:T267, the public site's.
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const caddyfile = readFileSync(resolve(repositoryRoot, 'deploy/Caddyfile'), 'utf8');

/** The file's lines with comments and surrounding blanks removed, empty lines dropped. */
function significantLines(text: string): string[] {
  return text
    .split('\n')
    .map((line) => line.replace(/(^|\s)#.*$/, '').trim())
    .filter((line) => line !== '');
}

/** The lines inside the block that `opener` opens, up to its own closing brace. */
function blockAfter(lines: readonly string[], opener: string): string[] {
  const start = lines.indexOf(opener);
  if (start === -1) return [];
  const inside: string[] = [];
  let depth = 1;
  for (const line of lines.slice(start + 1)) {
    if (line.endsWith('{')) depth += 1;
    if (line === '}') depth -= 1;
    if (depth === 0) return inside;
    inside.push(line);
  }
  return [];
}

const site = blockAfter(significantLines(caddyfile), '{$ADMIN_SITE} {');
const headerLines = blockAfter(site, 'header {');

/** The file's lines as Caddy reads them: a line ending in `\` goes on in the next one. */
const joinedLines = significantLines(caddyfile.replaceAll(/\\\n/g, ' '));
const servers = blockAfter(blockAfter(joinedLines, '{'), 'servers {');
const apiSite = blockAfter(joinedLines, '{$API_SITE} {');

/** The `name` option of Caddy's `servers` block: each line's words after the name. */
const serverOption = (name: string) =>
  servers
    .map((line) => line.split(/\s+/))
    .flatMap(([first, ...rest]) => (first === name ? [rest] : []));

/** Cloudflare's published ranges, read on cloudflare.com/ips on 2026-12-08. */
const CLOUDFLARE_RANGES = [
  '103.21.244.0/22',
  '103.22.200.0/22',
  '103.31.4.0/22',
  '104.16.0.0/13',
  '104.24.0.0/14',
  '108.162.192.0/18',
  '131.0.72.0/22',
  '141.101.64.0/18',
  '162.158.0.0/15',
  '172.64.0.0/13',
  '173.245.48.0/20',
  '188.114.96.0/20',
  '190.93.240.0/20',
  '197.234.240.0/22',
  '198.41.128.0/17',
  '2400:cb00::/32',
  '2606:4700::/32',
  '2803:f800::/32',
  '2405:b500::/32',
  '2405:8100::/32',
  '2a06:98c0::/29',
  '2c0f:f248::/32',
];

/** The header block's fields: name to value, quotes removed; a `-Name` removal maps to ''. */
const headers = new Map(
  headerLines.map((line) => {
    const [name = '', ...rest] = line.split(/\s+/);
    return [name, rest.join(' ').replace(/^"(.*)"$/, '$1')] as const;
  }),
);

/** The policy's directives: name to its sources. */
const policy = new Map(
  (headers.get('Content-Security-Policy') ?? '')
    .split(';')
    .map((directive) => directive.trim().split(/\s+/))
    .filter(([name]) => name !== undefined && name !== '')
    .map(([name = '', ...sources]) => [name, sources] as const),
);

describe('the API’s host behind Cloudflare, deploy/Caddyfile (T188)', () => {
  it('trusts Cloudflare’s published ranges as its client, and nothing else', () => {
    const [trusted = [], ...more] = serverOption('trusted_proxies');
    expect(more).toEqual([]);
    const [source, ...ranges] = trusted;
    expect(source).toBe('static');
    expect([...ranges].sort()).toEqual([...CLOUDFLARE_RANGES].sort());
  });

  it('reads the person’s address of a trusted client from CF-Connecting-IP only', () => {
    expect(serverOption('client_ip_headers')).toEqual([['CF-Connecting-IP']]);
  });

  it('proxies to the API with the person’s address as the only X-Forwarded-For', () => {
    expect(blockAfter(apiSite, 'reverse_proxy {$API_UPSTREAM} {')).toEqual([
      'header_up X-Forwarded-For {client_ip}',
    ]);
  });

  it('compresses nothing of the API’s, so a live stream is not held back', () => {
    expect(apiSite.length).toBeGreaterThan(0);
    expect(apiSite.filter((line) => line.startsWith('encode'))).toEqual([]);
  });
});

// 002:T267: the legal pages on the domain itself.

// 002:T290: the site's own pages, and the bare address is its home page.
describe('the public site, deploy/Caddyfile (T267)', () => {
  const webSite = blockAfter(joinedLines, '{$WEB_SITE:web-site-unset.invalid:80} {');

  it('proxies the site’s page, the legal ones, their stylesheets and nothing else of the API’s', () => {
    const [pages = '', ...more] = webSite.filter((line) => line.startsWith('@pages '));
    expect(more).toEqual([]);
    expect(pages.split(/\s+/).slice(1)).toEqual([
      'path',
      '/home',
      '/terms',
      '/privacy',
      '/delete-account',
      '/delete-account/confirm',
      '/public/design/*',
    ]);
    expect(webSite.filter((line) => line.startsWith('reverse_proxy'))).toHaveLength(2);
    const handled = blockAfter(webSite, 'handle @pages {');
    expect(blockAfter(handled, 'reverse_proxy {$API_UPSTREAM} {')).toEqual([
      'header_up X-Forwarded-For {client_ip}',
    ]);
  });

  // T269 (PR #185 r2): a site with no name makes Caddy refuse the whole file, the API and the panel too.
  it('has a name that answers nobody while WEB_SITE is unset, with no certificate to ask for', () => {
    expect(webSite).not.toEqual([]);
    expect(caddyfile).not.toContain('{$WEB_SITE} {');
  });

  it('opens the home page at the bare address and answers 404 elsewhere', () => {
    expect(blockAfter(webSite, 'handle / {')).toEqual([
      'rewrite * /home',
      'reverse_proxy {$API_UPSTREAM} {',
      'header_up X-Forwarded-For {client_ip}',
      '}',
    ]);
    expect(blockAfter(webSite, 'handle {')).toEqual(['respond 404']);
  });
});

describe('the administrator panel’s host, deploy/Caddyfile (T147)', () => {
  it('serves the panel’s build as static files, every unknown path the panel’s page for its router', () => {
    expect(site).toContain('root * {$ADMIN_BUILD_ROOT}');
    expect(site).toContain('try_files {path} /index.html');
    expect(site).toContain('file_server');
  });

  it('sends the browser security headers and drops the Server header', () => {
    expect(headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(headers.get('Referrer-Policy')).toBe('no-referrer');
    expect(headers.get('Strict-Transport-Security')).toBe('max-age=31536000');
    expect(headers.get('X-Frame-Options')).toBe('DENY');
    expect(headers.has('-Server')).toBe(true);
  });

  it('sends a policy that allows only what the panel loads, the origins as environment placeholders', () => {
    expect(Object.fromEntries(policy)).toEqual({
      'default-src': ["'self'"],
      'script-src': ["'self'"],
      'style-src': ["'self'"],
      'img-src': ["'self'", '{$STORAGE_ORIGIN}'],
      'font-src': ["'self'"],
      // 002:T221: the panel's crash reports leave through the last one.
      'connect-src': ["'self'", '{$API_ORIGIN}', '{$STORAGE_ORIGIN}', '{$SENTRY_ORIGIN}'],
      'worker-src': ["'self'"],
      'frame-ancestors': ["'none'"],
      'base-uri': ["'none'"],
      'form-action': ["'none'"],
    });
  });

  it('allows no inline code, no evaluation, no wildcard and no origin written into the file', () => {
    const sources = [...policy.values()].flat();
    expect(sources).not.toContain("'unsafe-inline'");
    expect(sources).not.toContain("'unsafe-eval'");
    expect(sources.filter((source) => source.includes('*'))).toEqual([]);
    expect(caddyfile).not.toMatch(/'unsafe-(inline|eval|hashes)'/);
    expect(caddyfile).not.toMatch(/https?:\/\//);
  });
});
