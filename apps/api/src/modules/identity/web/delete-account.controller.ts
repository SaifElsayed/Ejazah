// T083 (FR-141, FR-143 to FR-145, ADR 0015 D2; public-pages.md "The pages"; research R-111): the
// web deletion pages, `GET /delete-account`, `POST /delete-account` and `POST
// /delete-account/confirm`, over T019's helper, which sends the strict policy and the header set,
// strips any cookie, counts `rate_limit_public_page` per client address, reads `?lang=en` and hands
// a POST's URL-encoded fields to the handler. The pages are the boards `DeleteAccountWeb`,
// `DeleteAccountWebCode` and `DeleteAccountWebDone` (docs/design/screens.md), without the phone
// frame they are drawn in, and their words are the phone catalogue's, copied by
// `scripts/build-web-copy.ts` (the B16 check's decision 7).
//
// THE EMAIL STEP answers one page for every well-formed address: the deletion's `requestWebCode`
// does the same work for an unknown address as for an account (R1 T206: a code written and mailed
// to nobody) and mails an `account_deletion` code only to an account, after the commit (T082). The
// page counts the client's address (T172, DEC-103), the platform's one-time-code budget and then
// the e-mail address, in lower case as it is stored, before asking anything, as every
// code-issuing path does (auth.router.ts), so one client cannot spend the budget. A malformed
// address is told so on the email step and asks nothing; that says nothing of any account.
//
// THE CONFIRM STEP runs the same deletion as `account.delete` (FR-141) when the code is right and
// renders the done page, naming the address and the support address of the configuration
// (FR-145); a wrong, expired or spent code, or one that is not six digits, renders the code step
// again with the one generic line. A code is counted under the one-time-code limit by the address,
// as `auth.email.verifySignUpCode` counts it.
//
// T080 of specs/004-sessions (FR-511; the note under T080, N5): when the right code's deletion is
// refused for an ongoing enrollment (`CONFLICT` `active_enrollments`), the confirm step renders the
// refusal page: the line's words and the support address, no count. The code was spent, so a later
// try asks for a new one. Any other failure goes to the error page as before.
//
// THE ADDRESS NEVER TRAVELS IN A URL: both steps are form POSTs, the code step carries it in a
// hidden field, and the only link, «change email», goes back to the first step bare.
//
// HONEST COPY (the B16 check's decision 4). Sessions, payments and the verification page do not
// exist in this phase, so the email step's banner is `honest.info` and the done page's lede
// `honest.doneLede`, and the done page leaves out the ijazahs and records lines; the board's own
// lines stay in the catalogue for the phase that makes them true.
//
// THE GRACE (R1 T206; SRS DEC-136; FR-AUTH-14, FR-AUTH-15 as amended). The confirm step closes the
// account until `account_deletion_grace_days` end, and a sign-in in the app before then may cancel
// it, so the pages say that and not an erasure at once (`grace`): the email step's banner and the
// timeline's second step, the code step's warning and button, and the done page's title, lede,
// days, new-account line and confirmation line (no mail is sent at the closure; the erasure's
// confirmation mail is sent when it happens). The email step asks the waited code requests: a code
// asked before the wait between codes ends (T194; or the lockout or the daily cap, T203) is the
// code step again with the wait in hours, minutes and seconds, the same for every address, and
// writes and mails nothing.
//
// BEFORE ANYTHING IS ASKED (L8-4, the third deep review; Google Play's rule for this page): the email
// step says that a running subscription or an unfinished ijazah request stops the deletion, with the
// support address, and names the grace's days from the setting, so nobody spends a code to learn it.
import { emailAddress, oneTimeCode } from '@ijazah/contracts';
import { addSeconds, wholeHoursSince } from '@ijazah/time';
import { z } from 'zod';

import { DomainError, errorCodes } from '../../../platform/errors/domain-error.js';
import { defaultRateLimits, type RateLimiter } from '../../../platform/guards/rate-limit.guard.js';
import type { Locale } from '../../../platform/http/locale.js';
import { copyOf, fill } from '../../../platform/web/copy.js';
import { html, type SafeHtml } from '../../../platform/web/html.js';
import { renderPage } from '../../../platform/web/page.js';
import type { WebRequest, WebResponse, WebRoute } from '../../../platform/web/route.js';
import type { DeletionService } from '../deletion.service.js';
import { normalizeEmail } from '../one-time-codes.js';

/** Where the email step is served (public-pages.md). */
export const DELETE_ACCOUNT_PATH = '/delete-account';

/** Where the code step posts (public-pages.md). */
export const DELETE_ACCOUNT_CONFIRM_PATH = '/delete-account/confirm';

/** What the pages are built over. */
export interface DeleteAccountRouteDependencies {
  readonly deletion: Pick<DeletionService, 'requestWebCode' | 'confirmWebDeletion' | 'graceDays'>;
  /** The support address the email step and the done page name, from the configuration (FR-145). */
  readonly supportEmail: string;
  /** The process's limiter, for the address-keyed one-time-code limits (public-pages.md). */
  readonly rateLimiter: Pick<RateLimiter, 'check'>;
}

const {
  oneTimeCode: ONE_TIME_CODE_LIMIT,
  oneTimeCodeBudget: ONE_TIME_CODE_BUDGET,
  addressOneTimeCode: ADDRESS_ONE_TIME_CODE_LIMIT,
  addressAuthentication: ADDRESS_AUTHENTICATION_LIMIT,
} = defaultRateLimits;

/** The status of a step rendered again because what was sent cannot be used. */
const UNUSABLE_FORM = errorCodes.VALIDATION_FAILED.status;

/** T080: the status of the refusal page, the deletion's own `CONFLICT`. */
const REFUSED = errorCodes.CONFLICT.status;

/** Where a form posts or a link points, keeping the page's language. */
function hrefOf(path: string, lang: Locale): string {
  return lang === 'en' ? `${path}?lang=en` : path;
}

const infoIcon = html`<svg
  class="icon icon--md"
  data-icon="info"
  viewBox="0 0 24 24"
  aria-hidden="true"
>
  <circle cx="12" cy="12" r="10" />
  <path d="M12 16v-4" />
  <path d="M12 8h.01" />
</svg>`;
const alertIcon = html`<svg
  class="icon icon--md"
  data-icon="triangle-alert"
  viewBox="0 0 24 24"
  aria-hidden="true"
>
  <path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3" />
  <path d="M12 9v4" />
  <path d="M12 17h.01" />
</svg>`;
const trashIcon = html`<svg
  class="icon icon--md"
  data-icon="trash"
  viewBox="0 0 24 24"
  aria-hidden="true"
>
  <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />
</svg>`;
const checkPath = html`<path d="m5 12 5 5 9-10" />`;

/** The page shell: the document, and the screen body the boards draw. */
function screen(lang: Locale, title: string, body: SafeHtml): SafeHtml {
  return renderPage({
    lang,
    title,
    body: html`<div class="screen">
      <main class="screen__body screen__body--bare gap-4">${body}</main>
    </div>`,
  });
}

/** The brand line of the first two steps: the mark, the name and the page's caption. */
function brandLine(lang: Locale): SafeHtml {
  const copy = copyOf(lang);
  return html`<span class="brand"
    ><span class="brand-mark" aria-hidden="true">${copy.web.deleteAccount.brandMark}</span
    ><span class="brand__name">${copy.web.deleteAccount.brandName}</span
    ><span class="text-caption tone-muted">${copy.web.deleteAccount.brandSuffix}</span></span
  >`;
}

/** The two-step timeline, the first step current or done. */
function timeline(lang: Locale, emailDone: boolean): SafeHtml {
  const steps = copyOf(lang).web.deleteAccount.steps;
  const firstRail = emailDone
    ? html`<span class="timeline__marker timeline__marker--done"
          ><svg
            class="icon icon--xs icon--heavy"
            data-icon="check"
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            ${checkPath}
          </svg></span
        ><span class="timeline__line timeline__line--done"></span>`
    : html`<span class="timeline__marker timeline__marker--current">1</span
        ><span class="timeline__line"></span>`;
  const secondItem = emailDone ? 'timeline__item' : 'timeline__item timeline__item--pending';
  const secondMarker = emailDone ? 'timeline__marker--current' : 'timeline__marker--pending';
  return html`<ol class="timeline">
    <li class="timeline__item">
      <span class="timeline__rail">${firstRail}</span>
      <span class="timeline__body"
        ><span class="timeline__title">${steps.email.title}</span
        ><span class="timeline__meta"
          >${emailDone ? steps.email.done : steps.email.meta}</span
        ></span
      >
    </li>
    <li class="${secondItem}">
      <span class="timeline__rail"><span class="timeline__marker ${secondMarker}">2</span></span>
      <span class="timeline__body"
        ><span class="timeline__title">${steps.code.title}</span
        ><span class="timeline__meta">${copyOf(lang).web.deleteAccount.grace.stepMeta}</span></span
      >
    </li>
  </ol>`;
}

/** `DeleteAccountWeb`: the intro, the timeline, the email field; the field in error when told. */
function emailStep(
  lang: Locale,
  facts: { readonly graceDays: number; readonly supportEmail: string },
  invalid?: { readonly email: string },
): WebResponse {
  const copy = copyOf(lang);
  const text = copy.web.deleteAccount;
  const input =
    invalid === undefined
      ? html`<input
          id="email"
          name="email"
          type="email"
          class="input input--ltr"
          autocomplete="email"
          required
        />`
      : html`<input
            id="email"
            name="email"
            type="email"
            class="input input--ltr input--error"
            autocomplete="email"
            required
            value="${invalid.email}"
            aria-invalid="true"
            aria-describedby="email-error"
          />
          <p id="email-error" class="field__error" role="alert">
            ${copy.web.deleteAccount.emailInvalid}
          </p>`;
  return {
    ...(invalid === undefined ? {} : { status: UNUSABLE_FORM }),
    page: screen(
      lang,
      text.title,
      html`${brandLine(lang)}
        <div class="page-intro">
          <h1 class="page-intro__title">${text.title}</h1>
          <p class="page-intro__lede">${text.lede}</p>
        </div>
        ${timeline(lang, false)}
        <form
          id="delete-account"
          class="field"
          method="post"
          action="${hrefOf(DELETE_ACCOUNT_PATH, lang)}"
        >
          <label for="email" class="field__label">${text.email}</label>
          ${input}
        </form>
        <div class="banner banner--info">
          ${infoIcon}
          <p class="grow">
            ${text.grace.info} ${fill(text.grace.days, { days: String(facts.graceDays) })}
          </p>
        </div>
        <div class="banner banner--info">
          ${infoIcon}
          <p class="grow">
            ${text.beforeAsking}
            <span class="ltr">${facts.supportEmail}</span>
          </p>
        </div>
        <button type="submit" form="delete-account" class="btn btn--danger btn--block push">
          ${text.sendCode}
        </button>`,
    ),
  };
}

/** One cell of the code: a digit, its label the catalogue's; the first one named for the label. */
function codeCell(label: string, first: boolean, wrongCode: boolean): SafeHtml {
  const cellClass = wrongCode ? 'otp__cell otp__cell--error' : 'otp__cell';
  return first
    ? html`<input
        id="code"
        name="code"
        type="text"
        inputmode="numeric"
        pattern="[0-9]"
        maxlength="1"
        required
        autocomplete="one-time-code"
        class="${cellClass}"
        aria-label="${label}"
      />`
    : html`<input
        name="code"
        type="text"
        inputmode="numeric"
        pattern="[0-9]"
        maxlength="1"
        required
        class="${cellClass}"
        aria-label="${label}"
      />`;
}

/**
 * `DeleteAccountWebCode`: the code step for `email`, with the generic error when told; with the
 * wait before a new code may be asked, as `h:mm:ss` or `m:ss`, when told (R1 T206).
 */
function codeStep(
  lang: Locale,
  email: string,
  wrongCode: boolean,
  waitSeconds?: number,
): WebResponse {
  const copy = copyOf(lang);
  const text = copy.web.deleteAccount;
  const cells = Object.values(text.code.a11y).map((label, index) =>
    codeCell(label, index === 0, wrongCode),
  );
  const error = wrongCode
    ? html`<p class="field__error" role="alert">${copy.web.deleteAccount.codeInvalid}</p>`
    : null;
  const wait =
    waitSeconds === undefined
      ? null
      : html`<div class="banner banner--info" role="status">
          ${infoIcon}
          <p class="grow">
            ${fill(text.grace.wait, { wait: html`<span class="ltr">${clockOf(waitSeconds)}</span>` })}
          </p>
        </div>`;
  return {
    ...(wrongCode ? { status: UNUSABLE_FORM } : {}),
    page: screen(
      lang,
      text.code.title,
      html`${brandLine(lang)}
        <div class="page-intro">
          <h1 class="page-intro__title">${text.code.title}</h1>
          <p class="page-intro__lede">
            ${fill(text.code.lede, {
              email: html`<span class="ltr tone-default">${email}</span>`,
            })}
          </p>
        </div>
        ${timeline(lang, true)}
        <form
          id="delete-account-code"
          class="field"
          method="post"
          action="${hrefOf(DELETE_ACCOUNT_CONFIRM_PATH, lang)}"
        >
          <input type="hidden" name="email" value="${email}" />
          <label for="code" class="field__label">${text.code.label}</label>
          <div class="otp">${cells}</div>
          ${error}
        </form>
        ${wait}
        <div class="banner banner--danger" role="alert">
          ${alertIcon}
          <p class="grow">${text.grace.codeWarning}</p>
        </div>
        <div class="stack gap-2 push">
          <button type="submit" form="delete-account-code" class="btn btn--danger btn--block">
            ${trashIcon}${text.grace.submit}
          </button>
          <a href="${hrefOf(DELETE_ACCOUNT_PATH, lang)}" class="btn btn--ghost btn--block"
            >${text.code.changeEmail}</a
          >
        </div>`,
    ),
  };
}

/**
 * `DeleteAccountWebDone`: the account is closed until the grace ends (R1 T206); the grace's days,
 * how to cancel, the address and the support address named.
 */
function doneStep(
  lang: Locale,
  email: string,
  supportEmail: string,
  graceDays: number,
): WebResponse {
  const copy = copyOf(lang);
  const text = copy.web.deleteAccount;
  return {
    page: screen(
      lang,
      text.grace.doneTitle,
      html`<span class="brand"
          ><span class="brand-mark" aria-hidden="true">${copy.web.deleteAccount.brandMark}</span
          ><span class="brand__name">${text.brandDone}</span></span
        >
        <div class="state-hero">
          <span class="icon-tile icon-tile--2xl"
            ><svg
              class="icon icon--xl icon--medium"
              data-icon="check"
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              ${checkPath}
            </svg></span
          >
          <div class="page-intro text-center">
            <h1 class="page-intro__title">${text.grace.doneTitle}</h1>
            <p class="page-intro__lede">${text.grace.doneLede}</p>
            <p class="page-intro__lede">${fill(text.grace.days, { days: String(graceDays) })}</p>
          </div>
        </div>
        <ul class="stack gap-2 text-callout">
          <li class="row row--top gap-2">
            <span class="tone-success"
              ><svg
                class="icon icon--sm icon--medium"
                data-icon="check"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                ${checkPath}
              </svg></span
            ><span class="grow">${text.grace.newAccount}</span>
          </li>
        </ul>
        <p class="text-caption tone-muted push">
          ${fill(text.grace.confirmation, {
            email: html`<span class="ltr tone-default">${email}</span>`,
            supportEmail: html`<span class="ltr tone-default">${supportEmail}</span>`,
          })}
        </p>`,
    ),
  };
}

/**
 * The deletion's refusals a page tells apart, by the copy key of each cause: T080's ongoing
 * enrollment (`CONFLICT` `active_enrollments`) and 005:T031's undecided ijazah request (`CONFLICT`
 * `pending_ijazah_requests`, FR-630).
 */
const REFUSAL_TEXT = {
  active_enrollments: 'activeEnrollments',
  pending_ijazah_requests: 'pendingIjazahRequests',
} as const;

type RefusalText = (typeof REFUSAL_TEXT)[keyof typeof REFUSAL_TEXT];

/** The copy key of a refusal this page tells apart, or null for any other error. */
function refusalTextOf(error: unknown): RefusalText | null {
  if (!(error instanceof DomainError) || error.code !== 'CONFLICT') return null;
  const cause = (error.details ?? []).find(({ path }) => path === 'cause')?.code;
  return cause !== undefined && Object.hasOwn(REFUSAL_TEXT, cause)
    ? REFUSAL_TEXT[cause as keyof typeof REFUSAL_TEXT]
    : null;
}

/**
 * T080 (FR-511; the note under T080, N5): the deletion refused for an ongoing enrollment, after
 * the right code was spent. The line's words and the support address as its own link, no count
 * and nothing beyond them: the heading is the email step's title. 005:T031: the same page for an
 * undecided ijazah request, in its own words.
 */
function refusedStep(lang: Locale, supportEmail: string, cause: RefusalText): WebResponse {
  const text = copyOf(lang).web.deleteAccount;
  return {
    status: REFUSED,
    page: screen(
      lang,
      text.title,
      html`${brandLine(lang)}
        <div class="page-intro">
          <h1 class="page-intro__title">${text.title}</h1>
        </div>
        <div class="banner banner--warning" role="alert">
          ${alertIcon}
          <p class="grow">${text.refused[cause]}</p>
        </div>
        <a href="mailto:${supportEmail}" class="btn btn--secondary btn--block push"
          ><span class="ltr">${supportEmail}</span></a
        >`,
    ),
  };
}

const EPOCH = new Date(0);

/**
 * R1 T206: a wait in whole seconds as `h:mm:ss`, or `m:ss` under an hour: the instant that many
 * seconds after the epoch, written by the time package, gives the minutes and seconds, and its whole
 * hours since the epoch the hours (no unit is written here, R-MONEY-12).
 */
function clockOf(seconds: number): string {
  const instant = addSeconds(EPOCH, seconds);
  const hours = wholeHoursSince(EPOCH, new Date(instant));
  const [, minutes = '00', rest = '00'] = /:(\d\d):(\d\d)Z$/.exec(instant) ?? [];
  return hours > 0 ? `${hours}:${minutes}:${rest}` : `${Number(minutes)}:${rest}`;
}

const waitSecondsSchema = z.coerce.number().int().nonnegative();

/**
 * R1 T206: the seconds of a refused code request (T194's wait, T203's lockout or cap), or null for
 * any other error.
 */
function waitOf(error: unknown): number | null {
  if (!(error instanceof DomainError) || error.code !== 'RATE_LIMITED') return null;
  const seconds = (error.details ?? []).find(({ path }) => path === 'retryAfterSeconds')?.code;
  const parsed = waitSecondsSchema.safeParse(seconds);
  return parsed.success ? parsed.data : null;
}

/** The address a form carries, as typed but for surrounding spaces. */
function emailOf(form: URLSearchParams): string {
  return (form.get('email') ?? '').trim();
}

/** The deletion pages by path, for `main.ts` to mount with the other public pages. */
export function deleteAccountRoutes({
  deletion,
  supportEmail,
  rateLimiter,
}: DeleteAccountRouteDependencies): Readonly<Record<string, WebRoute>> {
  const firstStep = async (lang: Locale, invalid?: { readonly email: string }) =>
    emailStep(lang, { graceDays: await deletion.graceDays(), supportEmail }, invalid);

  const requestCode = async ({ lang, form, clientAddress }: WebRequest): Promise<WebResponse> => {
    const email = emailOf(form);
    if (!emailAddress.safeParse(email).success) return firstStep(lang, { email });
    // Each step's path is its fixed name in a refusal's record (T062); each address is an
    // identifier. The client's address first (T172), so a refused call spends none of the budget.
    await rateLimiter.check(
      ADDRESS_ONE_TIME_CODE_LIMIT,
      { kind: 'identifier', value: clientAddress },
      DELETE_ACCOUNT_PATH,
    );
    await rateLimiter.check(ONE_TIME_CODE_BUDGET, { kind: 'budget' }, DELETE_ACCOUNT_PATH);
    await rateLimiter.check(
      ONE_TIME_CODE_LIMIT,
      { kind: 'identifier', value: normalizeEmail(email) },
      DELETE_ACCOUNT_PATH,
    );
    try {
      await deletion.requestWebCode(email);
    } catch (error: unknown) {
      const wait = waitOf(error);
      if (wait === null) throw error;
      return codeStep(lang, email, false, wait);
    }
    return codeStep(lang, email, false);
  };

  const confirm = async ({ lang, form, clientAddress }: WebRequest): Promise<WebResponse> => {
    const email = emailOf(form);
    // The six cells post six `code` fields; one field holding the whole code reads the same.
    const code = form.getAll('code').join('');
    if (!emailAddress.safeParse(email).success || !oneTimeCode.safeParse(code).success) {
      return codeStep(lang, email, true);
    }
    // T252 (DEC-167): the client address first, as the app's code steps count it, and no budget.
    await rateLimiter.check(
      ADDRESS_AUTHENTICATION_LIMIT,
      { kind: 'identifier', value: clientAddress },
      DELETE_ACCOUNT_CONFIRM_PATH,
    );
    await rateLimiter.check(
      ONE_TIME_CODE_LIMIT,
      { kind: 'identifier', value: normalizeEmail(email) },
      DELETE_ACCOUNT_CONFIRM_PATH,
    );
    let closed: Awaited<ReturnType<typeof deletion.confirmWebDeletion>>;
    try {
      closed = await deletion.confirmWebDeletion(email, code);
    } catch (error: unknown) {
      const refusal = refusalTextOf(error);
      if (refusal !== null) return refusedStep(lang, supportEmail, refusal);
      throw error;
    }
    return closed === null
      ? codeStep(lang, email, true)
      : doneStep(lang, email, supportEmail, closed.graceDays);
  };

  return {
    [DELETE_ACCOUNT_PATH]: {
      methods: ['GET', 'POST'],
      handle: (request) =>
        request.method === 'POST' ? requestCode(request) : firstStep(request.lang),
    },
    [DELETE_ACCOUNT_CONFIRM_PATH]: { methods: ['POST'], handle: confirm },
  };
}
