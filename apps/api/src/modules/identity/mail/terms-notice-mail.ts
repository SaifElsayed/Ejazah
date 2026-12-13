// R1 T205 as amended (the owner's Q1 (a) of 2026-12-13, after «التطبيقات بتبعتلي عالايميل لكن مش بتقفل
// التطبيق»; SRS FR-AUTH-11, DEC-143; Terms §13 as amended): the notice mail of a new Terms version,
// written as R1 T207's account mails are, Arabic first and English under it, in MSA and with no word
// on encryption. It says what changes (the Terms, by version; the page opens with a summary of the
// changes), the day the version takes effect in the person's zone, that using the app after that day
// is acceptance and «أوافق» in the app accepts before it, and the page's link in both languages.
//
// Plain text: the version, the day and the link are the only values, none of them personal.
import type { RenderedMail } from './code-mail.js';

/** What the notice says: the version, the day it takes effect in the person's zone, and the page. */
export interface TermsNotice {
  readonly version: string;
  /** The effective day, a calendar date in the person's zone (`YYYY-MM-DD`). */
  readonly effectiveDay: string;
  /** The Terms page's origin-qualified address, Arabic; its English page adds `?lang=en`. */
  readonly termsUrl: string;
}

/** The mail to an account that has not accepted the version in force. */
export function renderTermsNoticeMail({
  version,
  effectiveDay,
  termsUrl,
}: TermsNotice): RenderedMail {
  return {
    subject: 'تحديث الشروط والأحكام في إجازة / Ijazah’s Terms and Conditions are changing',
    text: [
      `حدّثنا الشروط والأحكام في إجازة (النسخة ${version}). تجد ملخص التغييرات في أول الصفحة:`,
      termsUrl,
      `تسري النسخة الجديدة يوم ${effectiveDay}، واستمرارك في استخدام التطبيق بعد هذا اليوم يعني موافقتك عليها. ويمكنك الموافقة عليها قبل ذلك بزر «أوافق» في التطبيق.`,
      '',
      `We have updated Ijazah’s Terms and Conditions (version ${version}). A summary of the changes opens the page:`,
      `${termsUrl}?lang=en`,
      `The new version takes effect on ${effectiveDay}. Continuing to use the app after that day means you accept them. You can also accept them before then with “I agree” in the app.`,
    ].join('\n'),
  };
}
