// 005:T036 (contracts/jobs.md; the reviewer's conditions of 2026-12-15): `render-certificate-preview`
// over the in-memory store and a stand-in runner, never the binary.
import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { dateColumnOf } from '@ijazah/time';
import { describe, expect, it } from 'vitest';

import { type PreviewSource, printedDate } from '../modules/certification/index.js';
import { MemoryCertificatePreviews } from '../platform/redis/__fixtures__/certificate-previews.js';
import { PREVIEW_LIFE_MS } from '../platform/redis/certificate-previews.js';
import type { TypstRun } from '../platform/typst/run-typst.js';
import { runOnceAndTwice } from './double-run.js';
import {
  previewJobOf,
  RENDER_CERTIFICATE_PREVIEW,
  renderCertificatePreview,
} from './render-certificate-preview.js';

const OWNER = {
  teacherUserId: '0199d0a0-0000-7000-8000-0000000036a1',
  enrollmentId: '0199d0a0-0000-7000-8000-0000000036e1',
};
const STUDENT_NAME = 'مريم بنت أحمد بن علي';
const SIGNATURE_KEY = 'signatures/one.png';

const sourceOf = (completionDate: string): PreviewSource => ({
  signatureStorageKey: SIGNATURE_KEY,
  certificate: {
    language: 'ar',
    teacherGender: 'female',
    studentGender: 'female',
    studentName: STUDENT_NAME,
    teacherName: 'فاطمة بنت علي',
    subjectName: 'القرآن الكريم',
    riwaya: 'حفص عن عاصم',
    tariq: null,
    generations: [['محمد ﷺ'], ['فاطمة بنت علي']],
    completionDate: printedDate(dateColumnOf(completionDate), 'ar'),
  },
});

function world(
  options: {
    readonly bin?: string | null;
    readonly source?: PreviewSource | null;
    readonly fails?: boolean;
  } = {},
) {
  let now = 1_800_000_000_000;
  const previews = new MemoryCertificatePreviews(() => now);
  const cases: Record<string, unknown>[] = [];
  const lines: { fields: Record<string, unknown>; message: string }[] = [];
  const during: (() => Promise<void>)[] = [];
  const push = (fields: Readonly<Record<string, unknown>>, message: string) =>
    void lines.push({ fields, message });
  const job = renderCertificatePreview({
    previews,
    source: async (_owner, date) =>
      options.source === undefined ? sourceOf(date) : options.source,
    storage: { read: async () => ({ body: new Uint8Array([1]), contentType: 'image/png' }) },
    typstBin: options.bin === null ? undefined : (options.bin ?? '/usr/local/bin/typst'),
    run: async (run: TypstRun) => {
      const folder = run.args[run.args.indexOf('--root') + 1] ?? '';
      cases.push(JSON.parse(await readFile(join(folder, 'case.json'), 'utf8')));
      await during.shift()?.();
      if (options.fails === true) throw new Error(`no render for ${STUDENT_NAME}`);
      await writeFile(join(folder, 'page-1.png'), `page ${String(cases.length)}`);
    },
    log: { info: push, warn: push },
  });
  return {
    previews,
    cases,
    lines,
    during,
    job,
    deliver: () => job.handle(previewJobOf(OWNER).data),
    later: (ms: number) => {
      now += ms;
    },
  };
}

describe('render-certificate-preview (T036)', () => {
  it('is queued by two ids under one fixed id, after every other job, once, leaving no trace', () => {
    expect(previewJobOf(OWNER)).toEqual({
      name: RENDER_CERTIFICATE_PREVIEW,
      data: OWNER,
      options: {
        jobId: `preview-${OWNER.teacherUserId}-${OWNER.enrollmentId}`,
        priority: 1,
        attempts: 1,
        removeOnComplete: true,
        removeOnFail: true,
      },
    });
    expect(previewJobOf(OWNER).options.jobId).not.toContain(':');
  });

  it('draws the ask’s date, marked, with no number and no issue date, and hands the pages over', async () => {
    const { previews, cases, deliver, lines } = world();
    const ask = await previews.ask(OWNER, '2026-11-11');
    await deliver();
    expect(await previews.outcomeOf(OWNER, ask)).toEqual({
      kind: 'drawn',
      pages: [Buffer.from('page 1').toString('base64')],
    });
    expect(cases).toHaveLength(1);
    expect(cases[0]).toMatchObject({
      preview: true,
      studentName: STUDENT_NAME,
      completionDate: { gregorian: '١١ نوفمبر ٢٠٢٦' },
      words: { dated: null, number: null },
    });
    expect(cases[0]).not.toHaveProperty('certificateNumber');
    expect(cases[0]).not.toHaveProperty('issueDate');
    expect(lines).toEqual([]);
  });

  it('draws nothing for an ask that lapsed', async () => {
    const { previews, cases, deliver, lines, later } = world();
    await previews.ask(OWNER, '2026-11-11');
    later(PREVIEW_LIFE_MS);
    await deliver();
    expect(cases).toEqual([]);
    expect(lines.map(({ fields }) => fields)).toEqual([{ ...OWNER, reason: 'no_reader' }]);
  });

  it('keeps nothing when its readers left while it drew', async () => {
    const { previews, during, deliver, lines } = world();
    const ask = await previews.ask(OWNER, '2026-11-11');
    during.push(() => previews.leave(OWNER, ask));
    await deliver();
    expect(previews.held).toBe(0);
    expect(lines.map(({ fields }) => fields)).toEqual([{ ...OWNER, reason: 'reader_left' }]);
  });

  it('draws the date that took the place while it drew, in the same delivery', async () => {
    const { previews, during, deliver, cases } = world();
    await previews.ask(OWNER, '2026-11-11');
    during.push(async () => void (await previews.ask(OWNER, '2026-11-12')));
    await deliver();
    expect(cases.map(({ completionDate }) => completionDate)).toMatchObject([
      { gregorian: '١١ نوفمبر ٢٠٢٦' },
      { gregorian: '١٢ نوفمبر ٢٠٢٦' },
    ]);
    expect(await previews.pending(OWNER)).toBeNull();
  });

  it('is idempotent: a second delivery draws nothing more', async () => {
    const { once, twice } = await runOnceAndTwice({
      world: async () => {
        const one = world();
        await one.previews.ask(OWNER, '2026-11-11');
        return one;
      },
      run: ({ deliver }) => deliver(),
      observe: ({ cases, previews }) => ({ drawn: cases.length, held: previews.held }),
    });
    expect(twice).toEqual(once);
    expect(once).toMatchObject({ drawn: 1 });
  });

  it.each([
    ['the render fails', { fails: true }, 'render_failed'],
    ['TYPST_BIN is not set', { bin: null }, 'render_failed'],
    ['it may no longer be previewed', { source: null }, 'not_previewable'],
  ])('tells the waiting read it failed when %s, by ids only', async (_case, options, reason) => {
    const { previews, deliver, lines } = world(options);
    const ask = await previews.ask(OWNER, '2026-11-11');
    await expect(deliver()).resolves.toBeUndefined();
    expect(await previews.outcomeOf(OWNER, ask)).toEqual({ kind: 'failed' });
    expect(lines).toHaveLength(1);
    expect(lines[0]?.fields).toMatchObject({ ...OWNER, reason });
    const written = JSON.stringify(lines);
    for (const secret of [STUDENT_NAME, 'فاطمة', SIGNATURE_KEY]) {
      expect(written).not.toContain(secret);
    }
  });
});
