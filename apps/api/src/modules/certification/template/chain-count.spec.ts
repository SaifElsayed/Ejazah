// PR #189's third review, Major 1, and its fourth, Minor 1: a certificate said one generation too many, or three, where the chain
// named the Prophet ﷺ in words the count did not know. Every way below is counted right with him first in
// the chain and with the two generations a chain may name above him.
import { describe, expect, it } from 'vitest';

import { generationsBetween } from './chain-count.js';

const BELOW = [['عثمان بن عفان', 'علي بن أبي طالب'], ['أبو عبد الرحمن السلمي'], ['المجيز']];
const ABOVE = [['رَبُّ العَالَمِينَ ﷻ'], ['جبريل عليه السلام']];

const WAYS = `رسول الله ﷺ
رسول الله
رَسُولُ ٱللَّهِ
رَسُولُ اللّٰهِ
رسول ﷲ
رسول رب العالمين
رسول الله  محمد بن عبد الله
سيدنا رسول الله
سيدنا ومولانا رسول الله
نبي الله محمد
النبي
النبي ﷺ
النبي الكريم
النبي المصطفى
النبي الأمي محمد
النبي محمد
النبي عليه الصلاة والسلام
النبي صلّى الله عليه وسلّم
النبي صَلَّى ٱللَّهُ عَلَيْهِ وَسَلَّمَ
الرسول
الرسول الكريم
الرسول محمد
الرسول عليه الصلاة والسلام
الرَّسُولُ ﷺ سَمِعَهُ مِنْ جِبْرِيلَ عَلَيْهِ السَّلَامُ
المصطفى عليه الصلاة والسلام
الحبيب المصطفى ﷺ
سيدنا محمد
سيدنا ونبينا محمد
سيدنا ومولانا محمد
سيدنا النبي محمد
سيدنا محمد عليه الصلاة والسلام
نبينا محمد
نبينا محمد عليه أفضل الصلاة وأتم التسليم
سيد المرسلين محمد
سيد الخلق ﷺ
خاتم النبيين محمد
أشرف الأنبياء والمرسلين سيدنا محمد
محمد
محمد ﷺ
محمد (ص)
محمد صلعم
محمد رسول الله
محمد بن عبد الله
محمد بن عبد الله ﷺ
محمد بن عبد الله عليه الصلاة والسلام
محمد عليه الصلاة والسلام
محمد صلى الله عليه وسلم
محمد صلى الله عليه وآله وسلم
محمد صلى الله تعالى عليه وسلم
محمد صلى الله وسلم عليه
محمد صلى  الله عليه وسلم
محمد صلي الله عليه وسلم
محمد صل الله عليه وسلم
محمد صلی الله علیه وسلم
محمد صلى اللة علية وسلم
محمد صلى ﷲ عليه وسلم
مُحَمَّدٌ ﷺ
«محمد ﷺ»
\u200Fمحمد ﷺ
1- محمد ﷺ
محمدﷺ
النبيﷺ
رسول اللهﷺ
محمد بن عبدالله ﷺ
خاتم الأنبياء والمرسلين محمد ﷺ
رسول الله ﷺ عن أمين الوحي جبريل عن رب العزة`.split('\n');

describe('the generations between the grantor and the Prophet ﷺ (005:T055)', () => {
  it.each(WAYS)('counts him by «%s»', (way) => {
    expect(generationsBetween([[way], ...BELOW])).toBe(2);
    expect(generationsBetween([...ABOVE, [way], ...BELOW])).toBe(2);
  });

  it.each([
    'الرسول الكريم جبريل عليه السلام',
    'رسول رب العالمين جبريل عليه السلام',
    'رسول الله إلى أنبيائه جبريل عليه السلام',
    'رسول رب العالمين إلى محمد ﷺ جبريل عليه السلام',
    'الرسول من الملائكة جبريل',
  ])('leaves Jibril his own row under «%s»', (jibril) => {
    expect(generationsBetween([['رب العالمين ﷻ'], [jibril], ['محمد ﷺ'], ...BELOW])).toBe(2);
  });

  it.each([
    ['one row for the three', [['الله عز وجل', 'جبريل', 'محمد ﷺ'], ...BELOW]],
    [
      'a sentence of Jibril that names him',
      [['جبريل نزل به على رسول الله ﷺ'], ['محمد ﷺ'], ...BELOW],
    ],
    [
      'the Preserved Tablet, and two angels',
      [['اللوح المحفوظ'], ['ميكائيل', 'إسرافيل'], ['جبرائيل'], ['محمد ﷺ'], ...BELOW],
    ],
    [
      'a Companion described by him',
      [['محمد ﷺ'], ['زيد كاتب رسول الله ﷺ'], ['السلمي'], ['المجيز']],
    ],
    ['a later reader of his name', [['محمد ﷺ'], ['محمد بن عبد الله'], ['محمد'], ['المجيز']]],
  ])('counts two with %s', (_, chain) => {
    expect(generationsBetween(chain)).toBe(2);
  });

  it.each([
    ['a chain that begins with the Companions', BELOW],
    ['a Companion described by him', [['زيد بن ثابت كاتب وحي رسول الله ﷺ'], ...BELOW]],
    ['a later reader who bears his name', [['الشاطبي'], ['محمد بن عبد الله'], ['المجيز']]],
    ['a reader named after him', [['محمد صلاح الدين'], ['محمد عليش'], ['المجيز']]],
    ['a servant of his in a name', [['عبد النبي محمد'], ['عبد رسول الله'], ['المجيز']]],
    ['words it does not know', [...ABOVE, ['Prophet Muhammad'], ...BELOW]],
    ['the grantor alone', [['محمد']]],
  ])('gives no number for %s', (_, chain) => {
    expect(generationsBetween(chain)).toBeNull();
  });

  it.each([
    'المصطفى البحياوي',
    'المصطفى صلاح الدين',
    'خير البشر بن عبد الرشيد',
    'خير الأنام خان',
    'سيد المرسلين خان',
    'محمد عليه رحمة الله',
    'محمد علية',
    'محمد ص. أحمد',
  ])('does not take a reader called «%s» for him', (name) => {
    expect(generationsBetween([[name], ...BELOW])).toBeNull();
  });

  it('counts none between him and the grantor who read to him', () => {
    expect(generationsBetween([['محمد ﷺ'], ['المجيز']])).toBe(0);
  });
});
