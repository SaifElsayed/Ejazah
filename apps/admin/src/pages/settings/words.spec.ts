// 002:T291 (the owner, 2026-12-24: «ايه 1440 دقيقة و 120 دقيقة دي … يكتب ساعتين … ولو ساعة 5 دقايق تتكتب
// كده»): a length of time in the panel is said in days, hours and minutes whatever unit its setting is
// stored in, and the change dialog says the unit a number is typed in.
import { describe, expect, it } from 'vitest';

import { type Locale, translate } from '../../i18n';
import { boundsText, typedHint, valueText } from './words';

type Value = Parameters<typeof valueText>[2]['value'];
type Unit = Parameters<typeof valueText>[2]['unit'];

/** Read without the marks that keep a number's direction. */
const plain = (text: string) => text.replaceAll(/[\u2066-\u2069]/gu, '');

const said = (locale: Locale, value: Value, unit: Unit) =>
  plain(valueText((key, values) => translate(locale, key, values), locale, { value, unit }));

const between = (min: number, max: number | null) =>
  ({ shape: 'number', value: { min, minExclusive: false, max } }) as const;

const boundsOf = (locale: Locale, unit: Unit, bounds: ReturnType<typeof between>) =>
  plain(boundsText((key, values) => translate(locale, key, values), locale, { bounds, unit }));

const hintOf = (locale: Locale, unit: Unit, bounds: ReturnType<typeof between>) =>
  plain(typedHint((key, values) => translate(locale, key, values), locale, { bounds, unit }));

describe('a length of time in the panel (002:T291)', () => {
  it.each([
    [1440, 'minutes', 'يوم واحد', '1 day'],
    [2880, 'minutes', 'يومان', '2 days'],
    [120, 'minutes', 'ساعتان', '2 hours'],
    [180, 'minutes', '3 ساعات', '3 hours'],
    [65, 'minutes', 'ساعة واحدة و5 دقائق', '1 hour and 5 minutes'],
    [15, 'minutes', '15 دقيقة', '15 minutes'],
    [0, 'minutes', '0 دقيقة', '0 minutes'],
    [72, 'hours', '3 أيام', '3 days'],
    [36, 'hours', 'يوم واحد و12 ساعة', '1 day and 12 hours'],
    [12, 'hours', '12 ساعة', '12 hours'],
    [300, 'seconds', '5 دقائق', '5 minutes'],
    [90, 'seconds', 'دقيقة واحدة و30 ثانية', '1 minute and 30 seconds'],
    [20, 'seconds', '20 ثانية', '20 seconds'],
    [30, 'days', '30 يومًا', '30 days'],
  ] as const)('says %i %s as «%s»', (value, unit, inArabic, inEnglish) => {
    expect(said('ar', value, unit)).toBe(inArabic);
    expect(said('en', value, unit)).toBe(inEnglish);
  });

  it('says each reminder of the list', () => {
    expect(said('ar', [1440, 120, 15], 'minutes')).toBe('يوم واحد، وساعتان، و15 دقيقة');
    expect(said('en', [1440, 120, 15], 'minutes')).toBe('1 day, 2 hours, 15 minutes');
  });

  it('says a rate limit’s window', () => {
    const limit = { limit: 10, window_seconds: 900 };
    expect(said('ar', limit, 'rate_limit')).toBe('الطلبات: 10 · المدة: 15 دقيقة');
    expect(said('en', limit, 'rate_limit')).toBe('10 per 15 minutes');
  });

  it('leaves what is no length of time as it was', () => {
    expect(said('ar', 1440, 'count')).toBe('1440');
    expect(said('ar', 80, 'percent')).toBe('80%');
    expect(said('ar', 4, 'weeks')).toBe('4 أسابيع');
  });

  it('says the bounds in the same words', () => {
    expect(boundsOf('ar', 'hours', between(1, 71))).toBe(
      'ساعة واحدة على الأقل، ويومان و23 ساعة على الأكثر',
    );
    expect(boundsOf('en', 'hours', between(1, 168))).toBe('From 1 hour to 7 days');
    expect(boundsOf('ar', 'minutes', between(1, null))).toBe('دقيقة واحدة على الأقل');
    expect(boundsOf('ar', 'count', between(1, 10))).toBe('من 1 إلى 10');
  });

  it('says under the field the unit its number is typed in', () => {
    expect(hintOf('ar', 'minutes', between(1, null))).toBe('اكتب العدد بالدقائق · 1 على الأقل');
    expect(hintOf('ar', 'hours', between(1, 168))).toBe('اكتب العدد بالساعات · من 1 إلى 168');
    expect(hintOf('en', 'days', between(1, 28))).toBe('Type a number of days · From 1 to 28');
    expect(hintOf('ar', 'percent', between(0, 100))).toBe('من 0 إلى 100');
  });
});
