// R1 T207 (SRS DEC-138; FR-AUTH-1 and FR-AUTH-13 as amended; ADR 0012 D3 as amended): the two mails
// an address receives about its own account, written as the code mails are, Arabic first and English
// under it (owner's decision 2026-10-20), in MSA and with no word on encryption. Only the mailbox
// reads them, so they may say what no answer to the request does.
//
// THE ACCOUNT EXISTS: a sign-up asked on an address that has an account; the address is mailed this
// instead of a code, so the request's answer is every address's. It names no sign-in method: the
// account's own way, and «نسيت كلمة المرور؟» for a forgotten password.
//
// GOOGLE ADDED (F1, the owner's «أ: يتبعت إيميل» of 2026-12-13): a Google sign-in was linked to the
// account's password, against a takeover, with support to contact if it was not the person.
//
// Plain text: the support address is the only value, and it is the process's own setting.
import type { RenderedMail } from './code-mail.js';

interface SupportLine {
  readonly ar: string;
  readonly en: string;
}

function supportLines(supportEmail: string | undefined): SupportLine {
  return supportEmail === undefined
    ? { ar: 'تواصل مع الدعم.', en: 'contact support.' }
    : { ar: `تواصل مع الدعم: ${supportEmail}`, en: `contact support: ${supportEmail}` };
}

/** The mail to an address in use that a sign-up was asked for. */
export function renderAccountExistsMail(supportEmail: string | undefined): RenderedMail {
  const support = supportLines(supportEmail);
  return {
    subject: 'لديك حساب في إجازة / You already have an account on Ijazah',
    text: [
      'لديك حساب في إجازة بهذا البريد.',
      'طُلب إنشاء حساب جديد بهذا البريد، ولم يُنشأ حساب جديد.',
      'لتسجيل الدخول، افتح التطبيق وسجّل الدخول بالطريقة التي أنشأت بها حسابك. إذا نسيت كلمة المرور فاختر «نسيت كلمة المرور؟» في صفحة الدخول.',
      `إذا لم تطلب ذلك فتجاهل هذه الرسالة، أو ${support.ar}`,
      '',
      'You already have an account on Ijazah with this email.',
      'Someone asked to create a new account with this email, and no new account was created.',
      'To sign in, open the app and sign in the way you created your account. If you forgot your password, choose “Forgot password?” on the sign-in page.',
      `If this was not you, ignore this email or ${support.en}`,
    ].join('\n'),
  };
}

/** The mail to an account a Google sign-in was linked to (F1). */
export function renderGoogleLinkedMail(supportEmail: string | undefined): RenderedMail {
  const support = supportLines(supportEmail);
  return {
    subject:
      'أُضيف الدخول بحساب Google إلى حسابك في إجازة / Google sign-in was added to your Ijazah account',
    text: [
      'أُضيف الدخول بحساب Google إلى حسابك في إجازة، ويمكنك الدخول به أو بالبريد وكلمة المرور.',
      `إذا لم تكن أنت، ف${support.ar}`,
      '',
      'Google sign-in was added to your Ijazah account. You can sign in with it or with your email and password.',
      `If this was not you, ${support.en}`,
    ].join('\n'),
  };
}
