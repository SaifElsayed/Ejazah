// R1 T205 as amended (the owner's Q1 (a) of 2026-12-13; SRS FR-AUTH-11, DEC-143; Terms §13 as amended):
// the notice mail of a new Terms version, Arabic first and English under it, in MSA, as R1 T207's
// account mails are: what changes (the Terms, by version, with the summary at the page's head), the
// day it takes effect in the person's zone, that using the app after it is acceptance, and the page's
// link in both languages. No word on encryption (the owner's rule).
import { describe, expect, it } from 'vitest';

import { renderTermsNoticeMail } from './terms-notice-mail.js';

const notice = {
  version: '2026-12',
  effectiveDay: '2026-12-27',
  termsUrl: 'https://api.ijazah.test/terms',
};

describe('the Terms notice mail (R1 T205)', () => {
  it('says what changes, when, and links the page, Arabic first then English', () => {
    const { subject, text } = renderTermsNoticeMail(notice);
    expect(subject).toBe(
      'تحديث الشروط والأحكام في إجازة / Ijazah’s Terms and Conditions are changing',
    );
    const arabic = text.indexOf('حدّثنا الشروط والأحكام');
    const english = text.indexOf('We have updated');
    expect(arabic).toBe(0);
    expect(english).toBeGreaterThan(arabic);
    expect(text.slice(arabic, english)).toContain('2026-12');
    expect(text.slice(arabic, english)).toContain('2026-12-27');
    expect(text.slice(arabic, english)).toContain('https://api.ijazah.test/terms\n');
    expect(text.slice(english)).toContain('2026-12-27');
    expect(text.slice(english)).toContain('https://api.ijazah.test/terms?lang=en');
  });

  it('says that using the app after the day is acceptance, and «أوافق» in the app before it', () => {
    const { text } = renderTermsNoticeMail(notice);
    expect(text).toContain('استمرارك في استخدام التطبيق بعد هذا اليوم يعني موافقتك عليها');
    expect(text).toContain('«أوافق»');
    expect(text).toContain('Continuing to use the app after that day means you accept them');
  });

  it('names no encryption', () => {
    const { subject, text } = renderTermsNoticeMail(notice);
    expect(`${subject}\n${text}`).not.toMatch(/تشفير|مشفر|encrypt/i);
  });
});
