// 006:T056 (SRS DEC-147; FR-805; ADR 0031 D3): the country a request claims, read from its header
// beside the build's. One well-formed value is a claim; anything else (absent, two values, another
// source) is none, never an error, so browsing never depends on it. It is a claim of one request: no
// row of the user, log line or event holds it.
import type { IncomingHttpHeaders } from 'node:http';
import { PRICING_COUNTRY_HEADER } from '@ijazah/contracts';

import type { CountryClaim } from './pricing.ports.js';

const CLAIM = /^([A-Z]{2});(play|test)$/;

export function readCountryClaim(headers: IncomingHttpHeaders): CountryClaim | null {
  const value = headers[PRICING_COUNTRY_HEADER];
  const [, code, source] = (typeof value === 'string' ? CLAIM.exec(value) : null) ?? [];
  return code === undefined ? null : { code, source: source === 'play' ? 'play' : 'test' };
}
