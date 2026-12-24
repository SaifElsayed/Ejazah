// T008 of specs/005-certification (FR-606; FR-IJAZAH-2; R-401; ADR 0004 D1): the case the template
// prints, written as `case.json` beside a copy of `certificate.typ` in a folder of its own, and the
// one call that turns it into a PDF through the kernel's Typst runner.
//
// THE CASE IS DATA (ADR 0004, Consequences): every printed value is a string the template places as
// text, never through `eval`, so a name holding Typst markup prints its characters. The dates and
// the count of generations are formatted by the job (Hijri and Gregorian, FR-IJAZAH-2), never by the
// template. The Arabic words themselves are `certificate-words.ts`'s, written into the case beside the
// fields (005:T037, the owner's approved text of 2026-12-15); the genders choose among them.
//
// THE FOLDER. Typst reads only below `--root`, so each render gets a fresh folder in the system's
// temporary directory holding the template, its logo, the case and the signature copy, no more; the
// fonts come from the vendored Amiri beside this file (`--font-path`), the system's never
// (`--ignore-system-fonts`). The template imports no package, so the compiler fetches nothing. The
// folder is removed when the render settles, whatever its outcome.
//
// 005:T036: THE PREVIEW is the same template over the same case, less the certificate number and the
// issue date (its case never holds them), marked «معاينة» on every page, drawn as one PNG a page.
// ⚠️ It runs the same CLI, so it runs where the certificate's render runs, never in a request
// (R-API-13); nothing calls it yet (`lane-e/t036-design.md`, the owner's answer).
import { copyFile, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { TypstRunner } from '../../../platform/typst/run-typst.js';
import { certificateWords, type PrintedDate } from './certificate-words.js';

export type { PrintedDate };

export type CertificateLanguage = 'ar' | 'en';
export type CertificateGender = 'male' | 'female';

/** `case.json`: everything the template prints, as JSON data. */
export interface CertificateCase {
  readonly language: CertificateLanguage;
  readonly teacherGender: CertificateGender;
  readonly studentGender: CertificateGender;
  readonly studentName: string;
  readonly teacherName: string;
  readonly subjectName: string;
  readonly riwaya: string;
  /** Null when the credential names no tariq: its phrases are left out. */
  readonly tariq: string | null;
  /** Origin first, each generation one or more names, the teacher's last (FR-ISNAD-7). */
  readonly generations: readonly (readonly string[])[];
  /** The number of generations, formatted; printed by the English branch alone (T037). */
  readonly generationCount: string;
  readonly completionDate: PrintedDate;
  readonly issueDate: PrintedDate;
  readonly certificateNumber: string;
  /** The signature copy's file name in the render folder; set by `prepareCertificateFolder`. */
  readonly signatureFile: string | null;
}

/** The teacher's signature copy, as `StoragePort.read` hands it back. */
export interface SignatureImage {
  readonly body: Uint8Array;
  readonly contentType: string;
}

/** The signature types the upload accepts (catalog's `SignatureType`), and the name each is written as. */
const SIGNATURE_FILE_OF: Readonly<Record<string, string>> = {
  'image/png': 'signature.png',
  'image/jpeg': 'signature.jpg',
};

// From src/ and from dist/ alike: four levels up is apps/api (the breached-password list's precedent).
const TEMPLATE_DIRECTORY = fileURLToPath(
  new URL('../../../../src/modules/certification/template/', import.meta.url),
);
export const CERTIFICATE_TEMPLATE_FILE = join(TEMPLATE_DIRECTORY, 'certificate.typ');
export const CERTIFICATE_FONTS_DIRECTORY = join(TEMPLATE_DIRECTORY, 'fonts');
/** 005:T055: the app's logo, the header's emblem; a spec holds it to the design's file. */
export const CERTIFICATE_LOGO_FILE = join(TEMPLATE_DIRECTORY, 'logo.svg');

const TEMPLATE_NAME = 'certificate.typ';
const LOGO_NAME = 'logo.svg';
const CASE_NAME = 'case.json';
const PDF_NAME = 'certificate.pdf';

/** The signature's type is not one the upload accepts; nothing is rendered. */
export class UnsupportedSignatureType extends Error {
  constructor() {
    super('The signature copy is neither a PNG nor a JPEG.');
    this.name = 'UnsupportedSignatureType';
  }
}

/**
 * Writes the template, the case and the signature into `folder`, and answers the path of the
 * template there. The case's `signatureFile` is set here, from the signature handed in.
 */
export async function prepareCertificateFolder(
  folder: string,
  certificate: Omit<CertificateCase, 'signatureFile'> | CertificatePreviewCase,
  signature: SignatureImage | null,
): Promise<string> {
  let signatureFile: string | null = null;
  if (signature !== null) {
    const name = SIGNATURE_FILE_OF[signature.contentType];
    if (name === undefined) throw new UnsupportedSignatureType();
    await writeFile(join(folder, name), signature.body);
    signatureFile = name;
  }
  const template = join(folder, TEMPLATE_NAME);
  await copyFile(CERTIFICATE_TEMPLATE_FILE, template);
  await copyFile(CERTIFICATE_LOGO_FILE, join(folder, LOGO_NAME));
  // A case with no number is the preview's: the template marks it and leaves the dated line out.
  const issued =
    'certificateNumber' in certificate
      ? { date: certificate.issueDate, certificateNumber: certificate.certificateNumber }
      : null;
  const data = {
    ...certificate,
    signatureFile,
    ...(issued === null ? { preview: true } : {}),
    // An `en` row of before T038 prints the template's own English.
    ...(certificate.language === 'ar'
      ? { words: certificateWords({ ...certificate, issued }) }
      : {}),
  };
  await writeFile(join(folder, CASE_NAME), JSON.stringify(data), 'utf8');
  return template;
}

/** The CLI's arguments for one compile of `template` to `output`, the root its folder. */
export function compileArguments(folder: string, template: string, output: string): string[] {
  return [
    'compile',
    '--root',
    folder,
    '--font-path',
    CERTIFICATE_FONTS_DIRECTORY,
    '--ignore-system-fonts',
    template,
    output,
  ];
}

/**
 * 005:T036 (SRS DEC-141; FR-603, FR-IJAZAH-15 as amended): what the request's preview prints. The
 * certificate's case without the number and the issue date, which the issue alone gives; the
 * student's name is null while the student has set none.
 */
export type CertificatePreviewCase = Omit<
  CertificateCase,
  'signatureFile' | 'issueDate' | 'certificateNumber' | 'studentName' | 'generationCount'
> & { readonly studentName: string | null };

export interface RenderCertificatePdf {
  readonly run: TypstRunner;
  /** `TYPST_BIN`. */
  readonly bin: string;
  readonly certificate: Omit<CertificateCase, 'signatureFile'>;
  readonly signature: SignatureImage | null;
}

/** Runs `work` in a folder of its own, gone when it settles, whatever its outcome. */
async function inRenderFolder<T>(work: (folder: string) => Promise<T>): Promise<T> {
  const folder = await mkdtemp(join(tmpdir(), 'ijazah-certificate-'));
  try {
    return await work(folder);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

/** Renders one certificate and answers the PDF's bytes; the folder is gone when it settles. */
export async function renderCertificatePdf({
  run,
  bin,
  certificate,
  signature,
}: RenderCertificatePdf): Promise<Uint8Array> {
  return inRenderFolder(async (folder) => {
    const template = await prepareCertificateFolder(folder, certificate, signature);
    const output = join(folder, PDF_NAME);
    await run({ bin, args: compileArguments(folder, template, output) });
    return new Uint8Array(await readFile(output));
  });
}

/** A page's file: its number, so a chain of any length is read back in order. */
const PREVIEW_PAGE = /^page-(\d+)\.png$/;

export interface RenderCertificatePages {
  readonly run: TypstRunner;
  /** `TYPST_BIN`. */
  readonly bin: string;
  /** The request's preview (T036), or an issued certificate for its own page (002:T240). */
  readonly certificate: CertificatePreviewCase | Omit<CertificateCase, 'signatureFile'>;
  readonly signature: SignatureImage | null;
}

/** Renders the preview, or an issued certificate, and answers its pages, each a PNG, in order. */
export async function renderCertificatePages({
  run,
  bin,
  certificate,
  signature,
}: RenderCertificatePages): Promise<Uint8Array[]> {
  return inRenderFolder(async (folder) => {
    const template = await prepareCertificateFolder(folder, certificate, signature);
    // At the CLI's own density (144 an inch): the chain reads once the picture is enlarged on a phone.
    const args = compileArguments(folder, template, join(folder, 'page-{p}.png'));
    await run({ bin, args });
    const pages = (await readdir(folder))
      .map((name) => ({ name, page: Number(PREVIEW_PAGE.exec(name)?.[1]) }))
      .filter(({ page }) => Number.isInteger(page))
      .sort((left, right) => left.page - right.page);
    return Promise.all(
      pages.map(async ({ name }) => new Uint8Array(await readFile(join(folder, name)))),
    );
  });
}
