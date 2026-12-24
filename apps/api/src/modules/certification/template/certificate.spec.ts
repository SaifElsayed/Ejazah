// T008 of specs/005-certification (FR-606; FR-IJAZAH-2, FR-IJAZAH-11; R-401; ADR 0004 D1-D3): the
// template compiled by the real Typst 0.15.1, and what it placed read back. 005:T037 (DEC-141): the
// v2 look, read by its frame, its boxes' places on the page and the type the chain took; its words, the
// owner's approval of 2026-12-15, whole in `certificate-words.spec.ts`, here as the page places them.
//
// It runs where `TYPST_BIN` names the binary (CI's unit job installs the pinned one; locally the
// owner-approved binary is set on the command line) and is skipped elsewhere: a condition on the
// environment, as a database spec's tag is (`no-focused-or-skipped-test`, T041).
//
// HOW IT READS. The page count is the PDF's own page tree (`/Type /Pages /Count n`). The words are
// read with `typst eval --in`, which queries the placed document by the template's labels
// (`<body>`, `<closing>`, `<grantor-label>`, `<student-name>`, `<generation>`, `<layout>`, and
// T037's `<frame>`, `<box>`, `<fit>`) and answers JSON; the text is the placed text nodes joined. A PDF's Arabic text layer cannot be
// searched (ADR 0004, «The text layer»), so the labels are how the words are seen.
import { execFileSync } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { afterEach, describe, expect, it } from 'vitest';

import { runTypst } from '../../../platform/typst/run-typst.js';
import {
  CERTIFICATE_FONTS_DIRECTORY,
  CERTIFICATE_LOGO_FILE,
  CERTIFICATE_TEMPLATE_FILE,
  type CertificateCase,
  type CertificateGender,
  type CertificateLanguage,
  type CertificatePreviewCase,
  compileArguments,
  prepareCertificateFolder,
  renderCertificatePdf,
  renderCertificatePages,
  type SignatureImage,
} from './certificate-case.js';

const bin = process.env['TYPST_BIN'];
const TIMEOUT = 60_000;

/** A one-pixel PNG, the signature copy's stand-in. */
const PIXEL_PNG: SignatureImage = {
  body: Uint8Array.from(
    Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
      'base64',
    ),
  ),
  contentType: 'image/png',
};

const ATTESTED = [
  'محمد ﷺ',
  'جبريل عليه السلام',
  'عبد الله بن مسعود',
  'زر بن حبيش',
  'عاصم بن أبي النجود',
];

/** `count` generations of one name each, origin first, the teacher's last. */
function chainOf(count: number): string[][] {
  return Array.from({ length: count }, (_, index) =>
    index === count - 1
      ? ['أحمد بن محمد المُجيز']
      : [`${ATTESTED[index % ATTESTED.length] ?? ''} ${String(index + 1)}`],
  );
}

interface CaseOptions {
  readonly language?: CertificateLanguage;
  readonly teacherGender?: CertificateGender;
  readonly studentGender?: CertificateGender;
  readonly generations?: readonly (readonly string[])[];
  readonly studentName?: string;
  readonly teacherName?: string;
  readonly subjectName?: string;
  readonly riwaya?: string;
  readonly tariq?: string | null;
}

function caseOf(options: CaseOptions = {}): Omit<CertificateCase, 'signatureFile'> {
  const generations = options.generations ?? chainOf(25);
  const language = options.language ?? 'ar';
  return {
    language,
    teacherGender: options.teacherGender ?? 'male',
    studentGender: options.studentGender ?? 'male',
    studentName: options.studentName ?? 'عمر بن خالد الأنصاري',
    teacherName: options.teacherName ?? 'أحمد بن محمد المُجيز',
    subjectName: options.subjectName ?? (language === 'ar' ? 'القرآن الكريم' : 'The Holy Quran'),
    riwaya: options.riwaya ?? 'حفص عن عاصم',
    tariq: options.tariq === undefined ? 'الشاطبية' : options.tariq,
    generations,
    generationCount: String(generations.length),
    completionDate: {
      weekday: 'الأربعاء',
      hijri: '1 Jumada II 1448 AH',
      gregorian: '11 November 2026',
    },
    issueDate: { weekday: 'الثلاثاء', hijri: '7 Jumada II 1448 AH', gregorian: '17 November 2026' },
    certificateNumber: '7K3MQ9TD2XWB8HRN',
  };
}

const folders: string[] = [];
afterEach(async () => {
  await Promise.all(
    folders.splice(0).map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

interface Compiled {
  readonly pdf: Uint8Array;
  /** The placed text under a label, each match's text joined. */
  readonly textOf: (label: string) => string[];
  /** Each match's value under a metadata label. */
  readonly valuesOf: (label: string) => unknown[];
  /** Where each match stands on its page, in millimetres, with its value when it is metadata. */
  readonly placesOf: (label: string) => Placed[];
}

interface Placed {
  readonly page: number;
  readonly x: number;
  readonly y: number;
  readonly value: { readonly width: number; readonly height: number } | null;
}

/** Concatenates the placed text nodes of a queried element, a space for each space. */
function plainText(node: unknown): string {
  if (Array.isArray(node)) return node.map(plainText).join('');
  if (typeof node !== 'object' || node === null) return '';
  const element = node as Record<string, unknown>;
  if (element['func'] === 'space') return ' ';
  if (element['func'] === 'text' && typeof element['text'] === 'string') return element['text'];
  return Object.entries(element)
    .filter(([key]) => key !== 'label' && key !== 'func' && key !== 'styles')
    .map(([, value]) => plainText(value))
    .join('');
}

async function compile(
  certificate: Omit<CertificateCase, 'signatureFile'> | CertificatePreviewCase,
  signature: SignatureImage | null = PIXEL_PNG,
): Promise<Compiled> {
  const typst = bin ?? '';
  const folder = await mkdtemp(join(tmpdir(), 'certificate-spec-'));
  folders.push(folder);
  const template = await prepareCertificateFolder(folder, certificate, signature);
  const output = join(folder, 'out.pdf');
  await runTypst({ bin: typst, args: compileArguments(folder, template, output) });
  const pdf = new Uint8Array(await readFile(output));
  const query = (expression: string): unknown =>
    JSON.parse(
      execFileSync(
        typst,
        [
          'eval',
          '--root',
          folder,
          '--font-path',
          CERTIFICATE_FONTS_DIRECTORY,
          '--ignore-system-fonts',
          '--format',
          'json',
          '--in',
          template,
          expression,
        ],
        { encoding: 'utf8' },
      ),
    );
  return {
    pdf,
    textOf: (label) => (query(`query(<${label}>)`) as unknown[]).map(plainText),
    valuesOf: (label) => query(`query(<${label}>).map(it => it.value)`) as unknown[],
    placesOf: (label) =>
      query(
        `query(<${label}>).map(it => { let at = it.location().position(); (page: at.page, x: at.x / 1mm, y: at.y / 1mm, value: it.at("value", default: none)) })`,
      ) as Placed[],
  };
}

/** The PDF's own page count, from its page tree. */
function pagesOf(pdf: Uint8Array): number {
  const match = /\/Type\s*\/Pages\s*\/Count\s+(\d+)/.exec(Buffer.from(pdf).toString('latin1'));
  if (match?.[1] === undefined) throw new Error('no page tree in the PDF');
  return Number(match[1]);
}

/** The inside of the frame's gold rule, in millimetres on the A4 page. */
const INSIDE = { left: 17, right: 193, top: 17, bottom: 280 };

/** Every box inside the frame, and no two boxes of a page over each other. */
function expectBoxesApart(boxes: readonly Placed[]): void {
  const placed = boxes.map(({ page, x, y, value }) => ({
    page,
    left: x,
    top: y,
    right: x + (value?.width ?? Number.NaN),
    bottom: y + (value?.height ?? Number.NaN),
  }));
  for (const one of placed) {
    expect(one.left).toBeGreaterThanOrEqual(INSIDE.left);
    expect(one.right).toBeLessThanOrEqual(INSIDE.right);
    expect(one.top).toBeGreaterThanOrEqual(INSIDE.top);
    expect(one.bottom).toBeLessThanOrEqual(INSIDE.bottom);
  }
  const over = placed.filter((one, index) =>
    placed
      .slice(index + 1)
      .some(
        (other) =>
          one.page === other.page &&
          one.left < other.right &&
          other.left < one.right &&
          one.top < other.bottom &&
          other.top < one.bottom,
      ),
  );
  expect(over).toEqual([]);
}

/** The longest transcribed name an administrator can enter (`admin/credentials.ts`: 200). */
const LONGEST_NAME = 'عبد الرحمن بن '.repeat(15).slice(0, 200).trim();
/** The longest certificate name (`certificateName`: 80). */
const LONGEST_PERSON = 'عبد الله بن محمد بن '.repeat(4).slice(0, 80).trim();

describe.skipIf(bin === undefined)('the certificate template (T008)', { timeout: TIMEOUT }, () => {
  it('imports no package and never evaluates a value', async () => {
    const source = await readFile(CERTIFICATE_TEMPLATE_FILE, 'utf8');
    expect(source).not.toMatch(/\beval\s*\(/);
    expect(source).not.toMatch(/#import|@preview|@local/);
  });

  it.each([
    [1, 1, 'one-page'],
    [25, 1, 'one-page'],
    [60, 1, 'one-page'],
    [61, 2, 'flow'],
  ])('a chain of %i generations takes %i page(s), laid out %s', async (count, pages, layout) => {
    const compiled = await compile(caseOf({ generations: chainOf(count) }));
    expect(pagesOf(compiled.pdf)).toBe(pages);
    expect(compiled.valuesOf('layout')).toEqual([layout]);
    expect(compiled.valuesOf('generation')).toHaveLength(count);
  });

  // T037: the v2 look. The frame is on every page, the boxes stand apart inside it, and the approved
  // words are the only words: the picture's stamp, its QR and its platform line are not printed.
  describe('the v2 look (T037)', () => {
    it.each([
      [1, 1],
      [25, 1],
      [28, 1],
      [30, 1],
      [40, 1],
      [60, 1],
      [61, 2],
      [120, 3],
    ])(
      '%i generations stand in the frame on %i page(s), no box over another',
      async (count, pages) => {
        const compiled = await compile(caseOf({ generations: chainOf(count) }));
        expect(pagesOf(compiled.pdf)).toBe(pages);
        expect(compiled.valuesOf('frame')).toEqual(Array.from({ length: pages }, () => 'v2'));
        const boxes = compiled.placesOf('box');
        expect(boxes).toHaveLength(count);
        expectBoxesApart(boxes);
      },
    );

    it('takes the largest type that holds the page: a longer chain never takes a larger one', async () => {
      const sizes: number[] = [];
      for (const count of [1, 25, 40, 60]) {
        const compiled = await compile(caseOf({ generations: chainOf(count) }));
        const [fit] = compiled.valuesOf('fit') as { size: number }[];
        sizes.push(fit?.size ?? Number.NaN);
      }
      const [one, , , sixty] = sizes;
      expect(one).toBe(13);
      expect(sixty).toBeGreaterThanOrEqual(5);
      expect(sizes).toEqual([...sizes].sort((left, right) => right - left));
    });

    it('holds 60 generations of long names, two at the longest, and the longest people, on one page', async () => {
      const long =
        'الشيخ المقرئ العلامة أبو عبد الله محمد بن عبد الرحمن بن إبراهيم بن سليمان الحسيني المصري الشافعي';
      const generations = [
        ...Array.from({ length: 59 }, (_, index) => [
          index === 20 || index === 41 ? LONGEST_NAME : long,
        ]),
        [LONGEST_PERSON],
      ];
      const compiled = await compile(
        caseOf({ generations, studentName: LONGEST_PERSON, teacherName: LONGEST_PERSON }),
      );
      expect(pagesOf(compiled.pdf)).toBe(1);
      expect(compiled.valuesOf('generation')).toEqual(generations);
      expectBoxesApart(compiled.placesOf('box'));
    });

    it('goes on to a following page rather than print a chain too small to read', async () => {
      const generations = [...Array.from({ length: 59 }, () => [LONGEST_NAME]), [LONGEST_PERSON]];
      const compiled = await compile(caseOf({ generations }));
      expect(compiled.valuesOf('layout')).toEqual(['flow']);
      expect(compiled.valuesOf('generation')).toEqual(generations);
      expectBoxesApart(compiled.placesOf('box'));
    });

    it('keeps a word longer than a box inside it', async () => {
      const generations = [['محمد ﷺ'], ...chainOf(30).slice(1, 29), ['أحمد بن محمد المُجيز']];
      generations[20] = ['س'.repeat(200)];
      const compiled = await compile(caseOf({ generations }));
      expect(compiled.valuesOf('generation')).toEqual(generations);
      expectBoxesApart(compiled.placesOf('box'));
    });

    it('draws every name of a generation of several in its own box, at the top and further down', async () => {
      const several = ['عثمان بن عفان', 'علي بن أبي طالب', 'أبي بن كعب', 'زيد بن ثابت'];
      const twenty = Array.from(
        { length: 20 },
        (_, index) => `الشيخ محمد بن أحمد ${String(index + 1)}`,
      );
      const generations = chainOf(30);
      generations[2] = twenty;
      generations[17] = several;
      const compiled = await compile(caseOf({ generations }));
      expect(pagesOf(compiled.pdf)).toBe(1);
      expect(compiled.valuesOf('generation')).toEqual(generations);
      const boxes = compiled.placesOf('box');
      expect(boxes).toHaveLength(28 + 20 + 4);
      expectBoxesApart(boxes);
    });

    it('stands the grantor, the signature and the name at the right of an Arabic page', async () => {
      for (const count of [25, 61]) {
        const compiled = await compile(caseOf({ generations: chainOf(count) }));
        // The name's own place: past the middle when they stand at the right.
        expect(compiled.placesOf('signed-name')[0]?.x).toBeGreaterThan(105);
      }
    });

    // 002:T240 (the owner's round 1, 17): «المجيز» or «المجيزة», under it the name, under that the
    // signature; the certificate and its preview alike, on one page and on a chain that flows.
    it.each([
      ['male', 'المُجِيزُ'],
      ['female', 'المُجِيزَةُ'],
    ] as const)(
      'closes with the label, the name, then the signature (%s)',
      async (gender, label) => {
        for (const count of [25, 61]) {
          const issued = caseOf({ teacherGender: gender, generations: chainOf(count) });
          const { issueDate: _date, certificateNumber: _number, ...preview } = issued;
          for (const certificate of [issued, preview]) {
            const compiled = await compile(certificate);
            expect(compiled.textOf('closing-label')).toEqual([label]);
            const [top, middle, bottom] = ['closing-label', 'signed-name', 'signature'].map(
              (at) => compiled.placesOf(at)[0]?.y ?? Number.NaN,
            );
            expect(middle).toBeGreaterThan(top ?? Number.NaN);
            expect(bottom).toBeGreaterThan(middle ?? Number.NaN);
          }
        }
      },
    );

    it('holds no Arabic sentence of its own, no number of men and no image but the logo and the signature', async () => {
      const source = await readFile(CERTIFICATE_TEMPLATE_FILE, 'utf8');
      const placed = source.replaceAll(/^\s*\/\/.*$/gmu, '');
      // The running header, the document's title and the preview's mark; every other word is the case's.
      expect(placed.match(/[\u0621-\u064A][\u0600-\u06FF ()]*/gu)).toEqual([
        'إجازة',
        'معاينة',
        'معاينة',
        'سند الإجازة (تابع)',
      ]);
      // Two images: the header's logo (005:T055) and the Teacher's signature.
      expect(source.match(/\bimage\([^,]+/g)).toEqual([
        'image(case.signatureFile',
        'image("logo.svg"',
      ]);
    });

    // 005:T055 (the owner, 2026-12-24): the app's logo in place of the star, on every certificate.
    it.each(['ar', 'en'] as const)(
      'carries the app’s own logo in its header (%s)',
      async (language) => {
        const own = (await readFile(CERTIFICATE_LOGO_FILE, 'utf8')).trim();
        const design = await readFile(
          new URL(
            '../../../../../../docs/design/redesign/logo/MushafWordOutline.svg',
            import.meta.url,
          ),
          'utf8',
        );
        expect(design.trim().endsWith(own)).toBe(true);
        expect(own).toMatch(/^<svg /);
        expect((await compile(caseOf({ language }))).placesOf('emblem')).toHaveLength(1);
      },
    );
  });

  it('draws a multi-name generation as one generation holding every name', async () => {
    const companions = ['عثمان بن عفان', 'علي بن أبي طالب', 'أبي بن كعب', 'زيد بن ثابت'];
    const generations = [['محمد ﷺ'], companions, ['زر بن حبيش'], ['أحمد بن محمد المُجيز']];
    const compiled = await compile(caseOf({ generations }));
    expect(compiled.valuesOf('generation')).toEqual(generations);
    expect(pagesOf(compiled.pdf)).toBe(1);
  });

  it.each([
    // Markup that would compile if evaluated, and print other characters.
    ['styling markup', String.raw`عمر *bold* _x_ #text(red)[z] #("a" + "b")`],
    // Markup that would not even compile if evaluated.
    ['code, a label and a reference', String.raw`عمر #eval("1+1") $y$ <l> @r \ ]`],
  ])('prints a name holding %s as its own characters', async (_kind, studentName) => {
    for (const language of ['ar', 'en'] as const) {
      const compiled = await compile(caseOf({ language, studentName }));
      expect(compiled.textOf('student-name')).toEqual([studentName]);
    }
  });

  describe.each([
    {
      teacher: 'male',
      student: 'male',
      ar: [
        'فَقَدْ قَرَأَ عَلَيَّ / عمر بن خالد الأنصاري القُرْآنَ الكَرِيمَ كَامِلًا غَيْبًا عَنْ ظَهْرِ قَلْبٍ',
        'وَكَانَ خَتْمُهُ يَوْمَ الأربعاء',
        'فَأَجَزْتُهُ بِأَنْ يَقْرَأَ وَيُقْرِئَ',
        'وَأَلَّا يَنْسَانِي مِنْ صَالِحِ دُعَائِهِ.',
      ],
      arLabel: 'المُجِيزُ',
      arChain:
        '* السَّنَدُ المُدَوَّنُ أَعْلَاهُ مُتَّصِلٌ مِنَ المُجِيزِ إِلَى رَسُولِ اللهِ ﷺ، وَعَدَدُ الطَّبَقَاتِ بَيْنَهُمَا ٢٣.',
      en: [
        'which he completed',
        'I hereby grant him ijazah',
        'what he read to me',
        'I counsel him',
        'in his prayers',
      ],
      enClosing: 'The grantor, أحمد بن محمد المُجيز, has set his signature below.',
    },
    {
      teacher: 'male',
      student: 'female',
      ar: [
        'فَقَدْ قَرَأَتْ عَلَيَّ / عمر بن خالد الأنصاري القُرْآنَ الكَرِيمَ كَامِلًا غَيْبًا عَنْ ظَهْرِ قَلْبٍ',
        'وَكَانَ خَتْمُهَا يَوْمَ الأربعاء',
        'فَأَجَزْتُهَا بِأَنْ تَقْرَأَ وَتُقْرِئَ',
        'وَأَلَّا تَنْسَانِي مِنْ صَالِحِ دُعَائِهَا.',
      ],
      arLabel: 'المُجِيزُ',
      arChain:
        '* السَّنَدُ المُدَوَّنُ أَعْلَاهُ مُتَّصِلٌ مِنَ المُجِيزِ إِلَى رَسُولِ اللهِ ﷺ، وَعَدَدُ الطَّبَقَاتِ بَيْنَهُمَا ٢٣.',
      en: [
        'which she completed',
        'I hereby grant her ijazah',
        'what she read to me',
        'I counsel her',
        'in her prayers',
      ],
      enClosing: 'The grantor, أحمد بن محمد المُجيز, has set his signature below.',
    },
    {
      teacher: 'female',
      student: 'male',
      ar: [
        'فَقَدْ قَرَأَ عَلَيَّ / عمر بن خالد الأنصاري القُرْآنَ الكَرِيمَ كَامِلًا غَيْبًا عَنْ ظَهْرِ قَلْبٍ',
        'وَكَانَ خَتْمُهُ يَوْمَ الأربعاء',
        'فَأَجَزْتُهُ بِأَنْ يَقْرَأَ وَيُقْرِئَ',
        'وَأَلَّا يَنْسَانِي مِنْ صَالِحِ دُعَائِهِ.',
      ],
      arLabel: 'المُجِيزَةُ',
      arChain:
        '* السَّنَدُ المُدَوَّنُ أَعْلَاهُ مُتَّصِلٌ مِنَ المُجِيزَةِ إِلَى رَسُولِ اللهِ ﷺ، وَعَدَدُ الطَّبَقَاتِ بَيْنَهُمَا ٢٣.',
      en: [
        'which he completed',
        'I hereby grant him ijazah',
        'what he read to me',
        'I counsel him',
        'in his prayers',
      ],
      enClosing: 'The grantor, أحمد بن محمد المُجيز, has set her signature below.',
    },
    {
      teacher: 'female',
      student: 'female',
      ar: [
        'فَقَدْ قَرَأَتْ عَلَيَّ / عمر بن خالد الأنصاري القُرْآنَ الكَرِيمَ كَامِلًا غَيْبًا عَنْ ظَهْرِ قَلْبٍ',
        'وَكَانَ خَتْمُهَا يَوْمَ الأربعاء',
        'فَأَجَزْتُهَا بِأَنْ تَقْرَأَ وَتُقْرِئَ',
        'وَأَلَّا تَنْسَانِي مِنْ صَالِحِ دُعَائِهَا.',
      ],
      arLabel: 'المُجِيزَةُ',
      arChain:
        '* السَّنَدُ المُدَوَّنُ أَعْلَاهُ مُتَّصِلٌ مِنَ المُجِيزَةِ إِلَى رَسُولِ اللهِ ﷺ، وَعَدَدُ الطَّبَقَاتِ بَيْنَهُمَا ٢٣.',
      en: [
        'which she completed',
        'I hereby grant her ijazah',
        'what she read to me',
        'I counsel her',
        'in her prayers',
      ],
      enClosing: 'The grantor, أحمد بن محمد المُجيز, has set her signature below.',
    },
  ] as const)('a $teacher teacher and a $student student', (words) => {
    const genders = {
      teacherGender: words.teacher,
      studentGender: words.student,
    } as const;

    it('prints the Arabic text in their verb forms', async () => {
      const compiled = await compile(caseOf({ ...genders, language: 'ar' }));
      const [body] = compiled.textOf('body');
      for (const phrase of words.ar) expect(body).toContain(phrase);
      // Under the blessing: the label, the signature between, the Teacher's name.
      expect(compiled.textOf('closing')).toEqual([`${words.arLabel}أحمد بن محمد المُجيز`]);
      expect(compiled.textOf('grantor-label')).toEqual([words.arLabel]);
      expect(compiled.textOf('chain-line')).toEqual([words.arChain]);
    });

    it('prints the English text in their pronouns', async () => {
      const compiled = await compile(caseOf({ ...genders, language: 'en' }));
      const [body] = compiled.textOf('body');
      for (const phrase of words.en) expect(body).toContain(phrase);
      expect(compiled.textOf('closing')).toEqual([words.enClosing]);
      // An old English row prints as it did, its count with it.
      expect(compiled.textOf('chain-line')).toEqual(['Generations in the chain: 25']);
      expect(compiled.textOf('blessing')).toEqual([]);
      expect(compiled.textOf('grantor-label')).toEqual(['The grantor']);
    });
  });

  // The owner's approval of 2026-12-15: the basmala above the title, the subject in it, the number in
  // groups of four, and clear space between the title and the platform's lines whatever the names.
  it('heads the page with the basmala, then the subject in the title, and ends with the grouped number', async () => {
    const compiled = await compile(caseOf());
    expect(compiled.textOf('title')).toEqual(['إِجَازَةٌ فِي القُرْآنِ الكَرِيمِ']);
    expect(compiled.textOf('basmala')).toEqual(['بسم الله الرحمن الرحيم']);
    expect(compiled.placesOf('basmala')[0]?.y).toBeLessThan(compiled.placesOf('title')[0]?.y ?? 0);
    expect(compiled.textOf('blessing')).toEqual([
      'وَصَلَّى اللهُ وَسَلَّمَ عَلَى نَبِيِّنَا مُحَمَّدٍ، وَعَلَى آلِهِ وَصَحْبِهِ أَجْمَعِينَ.',
    ]);
    expect(compiled.textOf('dated-line')[0]).toContain(
      'وَمُسَجَّلَةٌ بِرَقْمِ 7K3M-Q9TD-2XWB-8HRN',
    );
  });

  it('keeps the title inside its column, the longest names too, on one page at 60', async () => {
    for (const names of [
      {},
      {
        subjectName: 'القراءات العشر المتواترة من طريقي الشاطبية والدرة والطيبة',
        riwaya: 'أبي الحارث الليث بن خالد البغدادي عن الكسائي الكوفي',
        tariq: 'طيبة النشر في القراءات العشر للإمام ابن الجزري',
      },
    ]) {
      const compiled = await compile(caseOf({ ...names, generations: chainOf(60) }));
      const [width] = compiled.valuesOf('title-width') as number[];
      expect(width).toBeGreaterThan(50);
      // The column is 78 mm, its gutter 3 mm a side.
      expect(width).toBeLessThanOrEqual(78);
      expect(pagesOf(compiled.pdf)).toBe(1);
      expectBoxesApart(compiled.placesOf('box'));
    }
  });

  it('leaves the tariq out in both languages when the credential names none', async () => {
    const arabic = await compile(caseOf({ language: 'ar', tariq: null }));
    expect(arabic.textOf('body')[0]).toContain('بِرِوَايَةِ حَفْصٍ عَنْ عَاصِمٍ، عَنْ بُعْدٍ');
    expect(arabic.textOf('body')[0]).not.toContain('طَرِيقِ');
    const english = await compile(caseOf({ language: 'en', tariq: null }));
    expect(english.textOf('body')[0]).toContain('in the riwaya of حفص عن عاصم, a complete');
    expect(english.textOf('body')[0]).not.toContain('tariq');
  });

  it('renders through the job’s call to PDF bytes, leaving the template as it was', async () => {
    const before = await readFile(CERTIFICATE_TEMPLATE_FILE, 'utf8');
    const pdf = await renderCertificatePdf({
      run: runTypst,
      bin: bin ?? '',
      certificate: caseOf({ language: 'en' }),
      signature: PIXEL_PNG,
    });
    expect(Buffer.from(pdf.subarray(0, 5)).toString('latin1')).toBe('%PDF-');
    expect(pagesOf(pdf)).toBe(1);
    expect(await readFile(CERTIFICATE_TEMPLATE_FILE, 'utf8')).toBe(before);
  });

  // 005:T036: the request's preview is the same certificate, marked, without what the issue gives.
  describe('the preview (T036)', () => {
    function previewOf(options: CaseOptions = {}, named = true): CertificatePreviewCase {
      const { studentName, ...issued } = caseOf(options);
      const fields = Object.entries(issued).filter(
        ([key]) => key !== 'issueDate' && key !== 'certificateNumber' && key !== 'generationCount',
      );
      return {
        ...(Object.fromEntries(fields) as Omit<CertificatePreviewCase, 'studentName'>),
        studentName: named ? studentName : null,
      };
    }

    it('is marked «معاينة» on every page and has no dated line, so no number and no issue date', async () => {
      for (const [count, pages] of [
        [25, 1],
        [61, 2],
      ] as const) {
        const preview = await compile(previewOf({ generations: chainOf(count) }));
        expect(pagesOf(preview.pdf)).toBe(pages);
        expect(preview.valuesOf('preview-mark')).toEqual(
          Array.from({ length: pages }, () => 'معاينة'),
        );
        expect(preview.placesOf('dated-line')).toEqual([]);
        expect(preview.valuesOf('generation')).toHaveLength(count);
      }
      const issued = await compile(caseOf());
      expect(issued.valuesOf('preview-mark')).toEqual([]);
      expect(issued.placesOf('dated-line')).toHaveLength(1);
    });

    it('says the same text as the certificate, in the same place and type', async () => {
      const [preview, issued] = [await compile(previewOf()), await compile(caseOf())];
      expect(preview.textOf('body')).toEqual(issued.textOf('body'));
      expect(preview.textOf('closing')).toEqual(issued.textOf('closing'));
      expect(preview.textOf('chain-line')).toEqual(issued.textOf('chain-line'));
      expect(preview.valuesOf('fit')).toEqual(issued.valuesOf('fit'));
      expect(preview.placesOf('box')).toEqual(issued.placesOf('box'));
    });

    it('leaves a blank where the student has set no certificate name', async () => {
      const preview = await compile(previewOf({}, false));
      expect(preview.placesOf('student-name-blank')).toHaveLength(1);
      expect(preview.textOf('student-name')).toEqual([]);
      const named = await compile(previewOf());
      expect(named.placesOf('student-name-blank')).toEqual([]);
      expect(named.textOf('student-name')).toEqual(['عمر بن خالد الأنصاري']);
    });

    it('is drawn as one PNG a page, in order, and leaves no file behind', async () => {
      const folders = async () =>
        (await readdir(tmpdir())).filter((name) => name.startsWith('ijazah-certificate-')).sort();
      const before = await folders();
      for (const [count, pages] of [
        [25, 1],
        [120, 3],
      ] as const) {
        const images = await renderCertificatePages({
          run: runTypst,
          bin: bin ?? '',
          certificate: previewOf({ generations: chainOf(count) }),
          signature: PIXEL_PNG,
        });
        expect(images).toHaveLength(pages);
        for (const image of images) {
          expect(Buffer.from(image.subarray(0, 8)).toString('latin1')).toBe('\x89PNG\r\n\x1a\n');
          // A4 at the CLI's 144 an inch: wide enough to read the chain once enlarged on a phone.
          const header = Buffer.from(image);
          expect([header.readUInt32BE(16), header.readUInt32BE(20)]).toEqual([1191, 1684]);
        }
      }
      expect(await folders()).toEqual(before);
    });

    it('leaves no file behind when the render fails', async () => {
      const folders = async () =>
        (await readdir(tmpdir())).filter((name) => name.startsWith('ijazah-certificate-')).sort();
      const before = await folders();
      await expect(
        renderCertificatePages({
          run: () => Promise.reject(new Error('no render')),
          bin: bin ?? '',
          certificate: previewOf(),
          signature: PIXEL_PNG,
        }),
      ).rejects.toThrow('no render');
      expect(await folders()).toEqual(before);
    });
  });
});
