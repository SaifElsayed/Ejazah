// 005:T037 (the owner's approval of 2026-12-15, replacing B46's text of 2026-11-17): the certificate's
// Arabic words, the one source of them. The template prints what this answers, and the request's text
// fallback (005:T036) shows its `chainLine` and its closing paragraph, so a teacher whose picture could
// not be drawn reads the sentences they send, not others. The four gender cases in full are
// `ejazah-tools\redesign-build\r4\lane-e\certificate-text.md`.
//
// Every line is a plain string the template places as text (ADR 0004, Consequences). The student's
// verbs and pronouns follow the student's declared gender, the grantor's label the teacher's. The chain
// line gives the number of the generations in between (005:T055), never of «men»: a woman may stand in
// it. An `en` row stored before T038 prints the template's English branch, which takes no word from here.

/** A date as the certificate prints it, in both calendars (FR-IJAZAH-2), and its day of the week. */
export interface PrintedDate {
  readonly weekday: string;
  readonly hijri: string;
  readonly gregorian: string;
}

type Gender = 'male' | 'female';

/** What the words are filled with. The issue's date and number are absent from a preview. */
export interface WordsOf {
  readonly teacherGender: Gender;
  readonly studentGender: Gender;
  readonly subjectName: string;
  readonly riwaya: string;
  readonly tariq: string | null;
  /** Origin first, the teacher's last, as the certificate draws them. */
  readonly generations: readonly (readonly string[])[];
  readonly completionDate: PrintedDate;
  readonly issued: { readonly date: PrintedDate; readonly certificateNumber: string } | null;
}

export interface CertificateWords {
  readonly platform: readonly string[];
  /** What the logo in the header reads, for a reader that cannot see it. */
  readonly emblem: string;
  readonly basmala: string;
  readonly title: string;
  readonly riwaya: string;
  readonly tariq: string | null;
  readonly grantorLabel: string;
  /** The red line under the chain. */
  readonly chainLine: string;
  /** The closing paragraph, in two parts: the student's name stands between them, in red. */
  readonly beforeName: string;
  readonly afterName: string;
  readonly blessing: string;
  /** The issue's line before its number; null on a preview. */
  readonly dated: string | null;
  /** The number in groups of four; null on a preview. */
  readonly number: string | null;
}

/** The names the approved picture prints with their marks; any other name prints as it is stored. */
const VOCALISED: ReadonlyMap<string, { readonly of: string; readonly object?: string }> = new Map([
  ['القرآن الكريم', { of: 'القُرْآنِ الكَرِيمِ', object: 'القُرْآنَ الكَرِيمَ' }],
  ['حفص عن عاصم', { of: 'حَفْصٍ عَنْ عَاصِمٍ' }],
  ['الشاطبية', { of: 'الشَّاطِبِيَّةِ' }],
]);

/** The name after a preposition or an annexed noun. */
const ofName = (name: string): string => VOCALISED.get(name)?.of ?? name;
/** The name as the verb's object. */
const objectName = (name: string): string => VOCALISED.get(name)?.object ?? name;

const STUDENT = {
  male: {
    read: 'قَرَأَ',
    finish: 'خَتْمُهُ',
    granted: 'فَأَجَزْتُهُ',
    recite: 'يَقْرَأَ وَيُقْرِئَ',
    told: 'وَأَخْبَرْتُهُ',
    counsel: 'وَأُوصِيهِ',
    forget: 'يَنْسَانِي',
    prayer: 'دُعَائِهِ',
  },
  female: {
    read: 'قَرَأَتْ',
    finish: 'خَتْمُهَا',
    granted: 'فَأَجَزْتُهَا',
    recite: 'تَقْرَأَ وَتُقْرِئَ',
    told: 'وَأَخْبَرْتُهَا',
    counsel: 'وَأُوصِيهَا',
    forget: 'تَنْسَانِي',
    prayer: 'دُعَائِهَا',
  },
} as const;

const GRANTOR = {
  male: { label: 'المُجِيزُ', of: 'المُجِيزِ' },
  female: { label: 'المُجِيزَةُ', of: 'المُجِيزَةِ' },
} as const;

/** What names the Prophet ﷺ in a transcribed generation, its vowel marks aside. */
const THE_PROPHET = /ﷺ|صل[ىي] الله عليه|رسول الله|^(?:سيدنا|نبينا|النبي) محمد/u;
const MARKS = /[\u064B-\u0652\u0670\u0640]/gu;

/**
 * The generations between the grantor and the Prophet ﷺ, neither of them counted, as the people of the
 * readings count a chain («بيني وبين النبي ﷺ أربعة عشر», Ibn al-Jazari's Nashr): the Companions who
 * share a row are one. A chain that does not name him begins below him.
 */
function generationsBetween(chain: WordsOf['generations']): string {
  const below = chain.slice(0, -1);
  const prophet = below.findIndex((names) =>
    names.some((name) => THE_PROPHET.test(name.replaceAll(MARKS, ''))),
  );
  return new Intl.NumberFormat('ar-EG-u-nu-arab').format(below.length - prophet - 1);
}

/** The number as stored, read in groups of four. */
const grouped = (number: string): string =>
  number.replaceAll('-', '').replace(/.{4}(?=.)/gu, '$&-');

export function certificateWords(of: WordsOf): CertificateWords {
  const student = STUDENT[of.studentGender];
  const grantor = GRANTOR[of.teacherGender];
  const subject = objectName(of.subjectName);
  const riwaya = `بِرِوَايَةِ ${ofName(of.riwaya)}`;
  const tariq = of.tariq === null ? null : `مِنْ طَرِيقِ ${ofName(of.tariq)}`;
  const { weekday, hijri, gregorian } = of.completionDate;
  return {
    platform: [
      'مِنَصَّةُ إِجَازَةٍ',
      'لِتَعْلِيمِ القُرْآنِ الكَرِيمِ',
      'قِسْمُ الإِجَازَاتِ القُرْآنِيَّةِ',
    ],
    emblem: 'إِجَازَة',
    basmala: 'بسم الله الرحمن الرحيم',
    title: `إِجَازَةٌ فِي ${ofName(of.subjectName)}`,
    riwaya,
    tariq,
    grantorLabel: grantor.label,
    chainLine: `* السَّنَدُ المُدَوَّنُ أَعْلَاهُ مُتَّصِلٌ مِنَ ${grantor.of} إِلَى رَسُولِ اللهِ ﷺ، وَعَدَدُ الطَّبَقَاتِ بَيْنَهُمَا ${generationsBetween(of.generations)}.`,
    beforeName: `الحَمْدُ للهِ وَحْدَهُ، وَالصَّلَاةُ وَالسَّلَامُ عَلَى مَنْ لَا نَبِيَّ بَعْدَهُ، أَمَّا بَعْدُ: فَقَدْ ${student.read} عَلَيَّ / `,
    afterName: [
      ` ${subject} كَامِلًا غَيْبًا عَنْ ظَهْرِ قَلْبٍ، ${riwaya}${tariq === null ? '' : ` ${tariq}`}،`,
      `عَنْ بُعْدٍ عَبْرَ مِنَصَّةِ إِجَازَةٍ، وَكَانَ ${student.finish} يَوْمَ ${weekday} ${hijri}،`,
      `المُوَافِقَ ${gregorian} م، ${student.granted} بِأَنْ ${student.recite} بِهَا بِشَرْطِهِ المُعْتَبَرِ`,
      `عِنْدَ أَهْلِهِ، ${student.told} أَنِّي قَرَأْتُ ${subject} كَامِلًا بِسَنَدِي المُتَّصِلِ كَمَا هُوَ مُدَوَّنٌ`,
      `أَعْلَاهُ، ${student.counsel} بِتَقْوَى اللهِ تَعَالَى، وَتِلَاوَةِ القُرْآنِ العَظِيمِ وَتَعْلِيمِهِ وَالعَمَلِ بِهِ،`,
      `وَأَلَّا ${student.forget} مِنْ صَالِحِ ${student.prayer}.`,
    ].join(' '),
    blessing:
      'وَصَلَّى اللهُ وَسَلَّمَ عَلَى نَبِيِّنَا مُحَمَّدٍ، وَعَلَى آلِهِ وَصَحْبِهِ أَجْمَعِينَ.',
    dated:
      of.issued === null
        ? null
        : `حُرِّرَتْ بِتَارِيخِ ${of.issued.date.hijri}، المُوَافِقِ ${of.issued.date.gregorian} م، وَمُسَجَّلَةٌ بِرَقْمِ `,
    number: of.issued === null ? null : grouped(of.issued.certificateNumber),
  };
}

const LOCALES: Readonly<Record<'ar' | 'en', { hijri: string; gregorian: string }>> = {
  ar: { hijri: 'ar-SA-u-ca-islamic-umalqura-nu-arab', gregorian: 'ar-EG-u-ca-gregory-nu-arab' },
  en: { hijri: 'en-GB-u-ca-islamic-umalqura', gregorian: 'en-GB-u-ca-gregory' },
};

/**
 * A calendar day, held as a date column holds it (midnight UTC), in both calendars, with its day of
 * the week, in the certificate's language. The day is read in UTC, so no zone moves it (R-TIME-6).
 */
export function printedDate(day: Date, language: 'ar' | 'en'): PrintedDate {
  const { hijri, gregorian } = LOCALES[language];
  const format = (locale: string) =>
    new Intl.DateTimeFormat(locale, {
      timeZone: 'UTC',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(day);
  return {
    weekday: new Intl.DateTimeFormat(gregorian, { timeZone: 'UTC', weekday: 'long' }).format(day),
    hijri: format(hijri),
    gregorian: format(gregorian),
  };
}
