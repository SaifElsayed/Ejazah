// 005:T037 (the owner's approval of 2026-12-15): the certificate's Arabic words, the one source the
// template prints from and the request's text fallback (005:T036) shows. The whole paragraph is
// compared, for each of the four gender cases, against the approved text written here by hand.
import { dateColumnOf } from '@ijazah/time';
import { describe, expect, it } from 'vitest';

import { certificateWords, printedDate, type WordsOf } from './certificate-words.js';

const day = (iso: string) => printedDate(dateColumnOf(iso), 'ar');

const ASKED: WordsOf = {
  teacherGender: 'male',
  studentGender: 'male',
  subjectName: 'القرآن الكريم',
  riwaya: 'حفص عن عاصم',
  tariq: 'الشاطبية',
  generations: [['محمد ﷺ'], ['عثمان بن عفان', 'أبي بن كعب'], ['المجيز']],
  completionDate: day('2026-10-13'),
  issued: { date: day('2026-11-17'), certificateNumber: '7K3MQ9TD2XWB8HRN' },
};

const paragraph = (of: WordsOf, name = '{S}') => {
  const { beforeName, afterName } = certificateWords(of);
  return `${beforeName}${name}${afterName}`;
};

const FOR_A_MAN =
  'الحَمْدُ للهِ وَحْدَهُ، وَالصَّلَاةُ وَالسَّلَامُ عَلَى مَنْ لَا نَبِيَّ بَعْدَهُ، أَمَّا بَعْدُ: فَقَدْ قَرَأَ عَلَيَّ / {S} القُرْآنَ الكَرِيمَ كَامِلًا غَيْبًا عَنْ ظَهْرِ قَلْبٍ، بِرِوَايَةِ حَفْصٍ عَنْ عَاصِمٍ مِنْ طَرِيقِ الشَّاطِبِيَّةِ، عَنْ بُعْدٍ عَبْرَ مِنَصَّةِ إِجَازَةٍ، وَكَانَ خَتْمُهُ يَوْمَ الثلاثاء ٢ جمادى الأولى ١٤٤٨ هـ، المُوَافِقَ ١٣ أكتوبر ٢٠٢٦ م، فَأَجَزْتُهُ بِأَنْ يَقْرَأَ وَيُقْرِئَ بِهَا بِشَرْطِهِ المُعْتَبَرِ عِنْدَ أَهْلِهِ، وَأَخْبَرْتُهُ أَنِّي قَرَأْتُ القُرْآنَ الكَرِيمَ كَامِلًا بِسَنَدِي المُتَّصِلِ كَمَا هُوَ مُدَوَّنٌ أَعْلَاهُ، وَأُوصِيهِ بِتَقْوَى اللهِ تَعَالَى، وَتِلَاوَةِ القُرْآنِ العَظِيمِ وَتَعْلِيمِهِ وَالعَمَلِ بِهِ، وَأَلَّا يَنْسَانِي مِنْ صَالِحِ دُعَائِهِ.';
const FOR_A_WOMAN =
  'الحَمْدُ للهِ وَحْدَهُ، وَالصَّلَاةُ وَالسَّلَامُ عَلَى مَنْ لَا نَبِيَّ بَعْدَهُ، أَمَّا بَعْدُ: فَقَدْ قَرَأَتْ عَلَيَّ / {S} القُرْآنَ الكَرِيمَ كَامِلًا غَيْبًا عَنْ ظَهْرِ قَلْبٍ، بِرِوَايَةِ حَفْصٍ عَنْ عَاصِمٍ مِنْ طَرِيقِ الشَّاطِبِيَّةِ، عَنْ بُعْدٍ عَبْرَ مِنَصَّةِ إِجَازَةٍ، وَكَانَ خَتْمُهَا يَوْمَ الثلاثاء ٢ جمادى الأولى ١٤٤٨ هـ، المُوَافِقَ ١٣ أكتوبر ٢٠٢٦ م، فَأَجَزْتُهَا بِأَنْ تَقْرَأَ وَتُقْرِئَ بِهَا بِشَرْطِهِ المُعْتَبَرِ عِنْدَ أَهْلِهِ، وَأَخْبَرْتُهَا أَنِّي قَرَأْتُ القُرْآنَ الكَرِيمَ كَامِلًا بِسَنَدِي المُتَّصِلِ كَمَا هُوَ مُدَوَّنٌ أَعْلَاهُ، وَأُوصِيهَا بِتَقْوَى اللهِ تَعَالَى، وَتِلَاوَةِ القُرْآنِ العَظِيمِ وَتَعْلِيمِهِ وَالعَمَلِ بِهِ، وَأَلَّا تَنْسَانِي مِنْ صَالِحِ دُعَائِهَا.';

describe("the certificate's words (T037)", () => {
  it.each([
    ['male', 'male', 'المُجِيزُ', 'المُجِيزِ', FOR_A_MAN],
    ['male', 'female', 'المُجِيزُ', 'المُجِيزِ', FOR_A_WOMAN],
    ['female', 'male', 'المُجِيزَةُ', 'المُجِيزَةِ', FOR_A_MAN],
    ['female', 'female', 'المُجِيزَةُ', 'المُجِيزَةِ', FOR_A_WOMAN],
  ] as const)('a %s teacher and a %s student', (teacherGender, studentGender, label, of, text) => {
    const asked = { ...ASKED, teacherGender, studentGender };
    const words = certificateWords(asked);
    expect(words.grantorLabel).toBe(label);
    expect(words.chainLine).toBe(
      `* السَّنَدُ المُدَوَّنُ أَعْلَاهُ مُتَّصِلٌ مِنَ ${of} إِلَى رَسُولِ اللهِ ﷺ، وَعَدَدُ الطَّبَقَاتِ بَيْنَهُمَا ١.`,
    );
    expect(paragraph(asked)).toBe(text);
  });

  it('heads the certificate with the basmala, the platform, the subject, the riwaya and its tariq', () => {
    expect(certificateWords(ASKED)).toMatchObject({
      platform: [
        'مِنَصَّةُ إِجَازَةٍ',
        'لِتَعْلِيمِ القُرْآنِ الكَرِيمِ',
        'قِسْمُ الإِجَازَاتِ القُرْآنِيَّةِ',
      ],
      basmala: 'بسم الله الرحمن الرحيم',
      title: 'إِجَازَةٌ فِي القُرْآنِ الكَرِيمِ',
      riwaya: 'بِرِوَايَةِ حَفْصٍ عَنْ عَاصِمٍ',
      tariq: 'مِنْ طَرِيقِ الشَّاطِبِيَّةِ',
      blessing:
        'وَصَلَّى اللهُ وَسَلَّمَ عَلَى نَبِيِّنَا مُحَمَّدٍ، وَعَلَى آلِهِ وَصَحْبِهِ أَجْمَعِينَ.',
    });
  });

  it('dates and numbers the issued certificate, its number in groups of four, and never a preview', () => {
    const issued = certificateWords(ASKED);
    expect(issued.dated).toBe(
      'حُرِّرَتْ بِتَارِيخِ ٧ جمادى الآخرة ١٤٤٨ هـ، المُوَافِقِ ١٧ نوفمبر ٢٠٢٦ م، وَمُسَجَّلَةٌ بِرَقْمِ ',
    );
    expect(issued.number).toBe('7K3M-Q9TD-2XWB-8HRN');
    const preview = certificateWords({ ...ASKED, issued: null });
    expect([preview.dated, preview.number]).toEqual([null, null]);
    expect(JSON.stringify(preview)).not.toContain('حُرِّرَتْ');
  });

  it('leaves the tariq out wherever it stands when the credential names none', () => {
    const words = certificateWords({ ...ASKED, tariq: null });
    expect(words.tariq).toBeNull();
    expect(words.afterName).toContain('بِرِوَايَةِ حَفْصٍ عَنْ عَاصِمٍ، عَنْ بُعْدٍ');
    expect(words.afterName).not.toContain('طَرِيقِ');
  });

  it('prints any other name as it is stored', () => {
    const words = certificateWords({
      ...ASKED,
      subjectName: 'التجويد',
      riwaya: 'ورش عن نافع',
      tariq: 'الأزرق',
    });
    expect([words.title, words.riwaya, words.tariq]).toEqual([
      'إِجَازَةٌ فِي التجويد',
      'بِرِوَايَةِ ورش عن نافع',
      'مِنْ طَرِيقِ الأزرق',
    ]);
    expect(words.afterName).toContain(' التجويد كَامِلًا');
  });

  // 005:T055 (the owner, 2026-12-24): the count is back, under a word that takes in a woman.
  it('counts the generations of the chain once, and never its men', () => {
    const day = { weekday: 'اليوم', hijri: 'التاريخ', gregorian: 'التاريخ' };
    const said = JSON.stringify(certificateWords({ ...ASKED, completionDate: day, issued: null }));
    expect(said.match(/\d|[٠-٩]+/gu)).toEqual(['١']);
    expect(said).not.toMatch(/رِجَال|رَجُل|رجال/u);
  });

  it.each([
    // The Prophet ﷺ, two rows of narrators, the grantor.
    ['٢', [['محمد ﷺ'], ['عثمان', 'علي', 'أبي'], ['زر', 'السلمي'], ['المجيز']]],
    // What the chain names above him is not counted.
    [
      '١',
      [['رَبُّ العَالَمِينَ ﷻ'], ['جبريل عليه السلام'], ['رَسُولُ اللهِ'], ['علي'], ['المجيز']],
    ],
    ['١', [['سيدنا محمد صَلَّى اللهُ عَلَيْهِ وَسَلَّمَ'], ['عثمان'], ['المجيز']]],
    ['١', [['جبريل'], ['النبي محمد عليه الصلاة والسلام'], ['عثمان'], ['المجيز']]],
    // A chain that begins with the Companions; a later name is no naming of him.
    ['٢', [['عثمان', 'علي'], ['عبد النبي محمد'], ['المجيز']]],
    ['١٠', [['محمد ﷺ'], ...Array.from({ length: 10 }, () => ['الشيخ']), ['المجيز']]],
    ['١', [['محمد ﷺ'], ['عثمان'], ['محمد رسول الله خان']]],
  ])(
    'counts between the grantor and the Prophet ﷺ, neither of them in it: %s',
    (count, generations) => {
      const { chainLine } = certificateWords({ ...ASKED, generations });
      expect(chainLine).toContain(`ﷺ، وَعَدَدُ الطَّبَقَاتِ بَيْنَهُمَا ${count}.`);
    },
  );

  it('prints a day in both calendars with its weekday, read in UTC', () => {
    expect(day('2026-11-11')).toEqual({
      weekday: 'الأربعاء',
      hijri: '١ جمادى الآخرة ١٤٤٨ هـ',
      gregorian: '١١ نوفمبر ٢٠٢٦',
    });
    expect(printedDate(new Date('2026-11-11T00:00:00.000Z'), 'en')).toMatchObject({
      hijri: '1 Jumada II 1448 AH',
      gregorian: '11 November 2026',
    });
  });
});
