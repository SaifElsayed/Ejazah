// 002:T251 (SRS DEC-166; FR-PAYG-14, FR-DISC-5 and §3.7.1 as amended): whether a teacher must hold a
// payout account the gateway verified before a student sees or books them. In `live` payment mode, yes.
// In `test` the gateway verifies no one (its onboarding is `003:` T128, after the contract) and no money
// is paid out, so an approved teacher is admitted without one.
//
// NOTHING IS STORED. The mode is read where the predicate is built, so the day the server runs in
// `live` the requirement is back for every teacher by itself, and no row says «verified» of an account
// nobody checked. Only the visibility predicate asks this: `teacher.payout.get`, the session and the
// checkout's payee go on reading the account as it is.
//
// The predicate is functions every module calls by name on its own transaction, with no constructor
// to take the mode by, so each process binds it once at its start, as `bindEgpView` is bound
// (`payout-requirement-binds.spec.ts` holds both). Unbound, the account is required.

/** `config.PAYMENT_MODE` (`env.schema.ts`), handed in by each process. */
export type PaymentMode = 'test' | 'live';

let bound: PaymentMode | undefined;

/** Binds the process's payment mode; `undefined` requires the account. */
export function bindPayoutRequirement(mode: PaymentMode | undefined): void {
  bound = mode;
}

/** Whether the predicate asks for a payout account the gateway verified. */
export function payoutRequired(): boolean {
  return bound !== 'test';
}
