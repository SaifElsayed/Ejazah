// 006:T060, 006:T061 and 006:T065 of specs/006-programme (FR-808, FR-815, FR-817): the composition roots
// bind the frozen quotes to every service that prices or takes a payment, the confirm step of an order of
// 0, and the audit's reasons. Each dependency is optional, so one left out compiles and prices nothing.
// The entrypoints start a process when imported, so their source is read, as
// `advance-programmes-binds.spec.ts` does.
import { readFileSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

function sourceOf(file: string): ts.SourceFile {
  const text = readFileSync(path.join(here, file), 'utf8');
  return ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
}

/** A call's first argument, an object literal: each property's name and its value's text. */
type Bound = ReadonlyMap<string, string>;

/** Every call of `callee({ … })` in the file, by its argument's properties. */
function callsOf(file: string, callee: string): Bound[] {
  const found: Bound[] = [];
  const source = sourceOf(file);
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && node.expression.getText(source) === callee) {
      const [argument] = node.arguments;
      const properties = new Map<string, string>();
      if (argument !== undefined && ts.isObjectLiteralExpression(argument)) {
        for (const property of argument.properties) {
          if (ts.isPropertyAssignment(property)) {
            properties.set(property.name.getText(source), printed(property.initializer, source));
          } else if (ts.isShorthandPropertyAssignment(property)) {
            properties.set(property.name.text, property.name.text);
          }
        }
      }
      found.push(properties);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** A value as the printer writes it, comments left out, on one line. */
function printed(node: ts.Node, source: ts.SourceFile): string {
  return ts
    .createPrinter({ removeComments: true })
    .printNode(ts.EmitHint.Expression, node, source)
    .replace(/\s+/g, ' ');
}

const QUOTED: readonly (readonly [string, string])[] = [
  ['main.ts', 'booking.createBookingServices'],
  ['main.ts', 'booking.createFreeAssessmentServices'],
  ['main.ts', 'booking.createBookAgainServices'],
  ['main.ts', 'payments.createCheckoutServices'],
  ['main.ts', 'createZeroOrders'],
  ['worker.ts', 'confirmEnrollment'],
  ['worker.ts', 'programmeJobs.programmeSweepOver'],
];

describe('the frozen quotes reach every service that prices (006:T060)', () => {
  it.each(QUOTED)('%s hands them to %s', (file, callee) => {
    const [call, ...more] = callsOf(file, callee);
    expect(more).toEqual([]);
    expect(call?.get('quotes')).toBe('quotes');
  });

  it.each(['main.ts', 'worker.ts'])('%s builds them over the rates and the discounts', (file) => {
    const [call, ...more] = callsOf(file, 'pricing.createQuotes');
    expect(more).toEqual([]);
    expect(call?.get('rates')).toBe('pricing.ratesInForce');
    expect(call?.has('discounts')).toBe(true);
    expect(call?.get('paidAdditions')).toBe('payments.paidAdditionsOf');
  });
});

// 006:T080 (SRS DEC-186): left out of one, a fee would be carried and not said, or said and not taken off.
describe('an earlier assessment’s fee reaches every service that carries it (006:T080)', () => {
  it.each([
    ['booking.createDiscoveryServices', 'assessmentFeeKept'],
    ['booking.createBookingServices', 'assessmentFeeKept'],
    ['booking.createBookAgainServices', 'feeKept'],
  ])('main.ts hands payments’ answer to %s', (callee, name) => {
    const [call, ...more] = callsOf('main.ts', callee);
    expect(more).toEqual([]);
    expect(call?.get(name)).toBe('payments.assessmentFeeKeptOf');
    expect(call?.get('quotes')).toBe('quotes');
  });
});

describe('the assessment’s fee under review reaches the student’s page (006:T082)', () => {
  it('main.ts hands payments’ answer among the programme’s reads', () => {
    const [call] = callsOf('main.ts', 'booking.createBookingServices');
    expect(call?.get('programmeReads')).toContain('feeReviewOf: payments.assessmentFeeReviewOf');
  });
});

// 006:T079 and T080 (the second review of PR #187): the panel's page and the ruling ask payments as the
// offer and the decision do.
describe('the assessment’s fee is asked of payments wherever it is said (006:T079, T080)', () => {
  it('main.ts binds both answers', () => {
    const [side] = callsOf('main.ts', 'booking.createEnrollmentSide');
    expect(side?.get('feeStands')).toBe('payments.assessmentFeeStandsOf');
    // 006:T082: unbound, an objection won after a dropout's case was closed asks for nothing, in silence.
    expect(side?.get('feeLeftByDropout')).toBe('payments.feeLeftByDropoutOf');
    const [reads] = callsOf('main.ts', 'booking.createProgrammeAdminReads');
    expect(reads?.get('payments')).toContain('feeStands: payments.assessmentFeeStandsOf');
    expect(reads?.get('payments')).toContain('feeKept: payments.assessmentFeeKeptOf');
  });
});

describe('a ruling asks payments what a closed end is left owing (006:T084)', () => {
  it('main.ts binds the answer', () => {
    const [side] = callsOf('main.ts', 'booking.createEnrollmentSide');
    expect(side?.get('refundLeftByEnd')).toBe('payments.refundLeftByEndOf');
  });
});

describe('the checkout prices in the hold’s country and settles an order of 0 (006:T059, T061)', () => {
  it('main.ts binds both', () => {
    const [call] = callsOf('main.ts', 'payments.createCheckoutServices');
    expect(call?.get('countries')).toBe('payableCountries');
    expect(call?.get('prices')).toContain('pricing.createPriceTerms(');
    expect(call?.get('zeroOrders')).toMatch(/^createZeroOrders\(/);
  });
});

describe('why each pricing act was done (006:T065)', () => {
  it.each(['pricing.createPricingCountriesAdmin', 'pricing.createDiscountAdministration'])(
    'main.ts hands the audit’s reasons to %s',
    (callee) => {
      expect(callsOf('main.ts', callee).map((call) => call.get('reasons'))).toEqual([
        'pricingReasons',
      ]);
    },
  );
});
