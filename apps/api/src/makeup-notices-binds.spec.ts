// 004:T111 and 004:T113 of specs/004-sessions/tasks.md (SRS DEC-194, DEC-196): the make-up notices' writer
// and payments' releases reach every service that asks for them. Both are optional where they are taken,
// so one left out compiles, and tells nobody or closes the correction early. The entrypoints start a
// process when imported, so the source is read (`pricing-binds.spec.ts`' precedent).
import { readFileSync } from 'node:fs';
import path from 'node:path';

import ts from 'typescript';
import { describe, expect, it } from 'vitest';

const here = path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'));

/** The first argument of every call of `callee(…)` in the file, printed on one line, comments left out. */
function argumentsOf(file: string, callee: string): string[] {
  const text = readFileSync(path.join(here, file), 'utf8');
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const printer = ts.createPrinter({ removeComments: true });
  const found: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isCallExpression(node) && node.expression.getText(source) === callee) {
      const [argument] = node.arguments;
      if (argument !== undefined) {
        found.push(
          printer.printNode(ts.EmitHint.Expression, argument, source).replace(/\s+/g, ' '),
        );
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

const ADMIN = 'modules/admin/index.ts';
const SESSIONS = 'modules/sessions/sessions.service.ts';
const SWEEP = 'jobs/advance-remedies.ts';
const PROGRAMMES = 'modules/booking/programmes.service.ts';
const PROGRAMME_SWEEP = 'jobs/advance-programmes.ts';

describe('the make-up notices’ and the releases’ wiring (T111, T113)', () => {
  it.each<[string, string, number, string]>([
    ['main.ts', 'createAdminServices', 1, 'sessionNotices: notificationWriter'],
    ['main.ts', 'sessionsModule.createSessionsServices', 1, 'notifications: notificationWriter'],
    ['worker.ts', 'advanceRemedies', 1, 'notices: notificationWriter'],
    [SESSIONS, 'createRemedyOffer', 1, 'notices: notifications'],
    [SESSIONS, 'createPostponement', 1, 'notices: notifications'],
    [SESSIONS, 'createAssessmentNotHeld', 1, 'notices: notifications'],
    [SESSIONS, 'createRemedyServices', 1, 'notices: notifications'],
    [ADMIN, 'createRemedyOffer', 3, '...notices'],
    [ADMIN, 'createSessionCancel', 1, '...notices'],
    [SWEEP, 'createRemedyOffer', 1, '...told'],
    [SWEEP, 'createRemedyWindows', 1, '...told'],
    [ADMIN, 'createRevisions', 1, 'releases: { releasesOf }'],
    [ADMIN, 'createSessionsMonitor', 1, 'releases: { releasesOf }'],
  ])('%s hands it to each %s', (file, callee, calls, bound) => {
    const found = argumentsOf(file, callee);
    expect(found).toHaveLength(calls);
    for (const argument of found) expect(argument).toContain(bound);
  });
});

// 005:T054 (SRS DEC-201): the opened renewal's writer, by both paths that open one.
describe('the opened renewal’s wiring (005:T054)', () => {
  it.each<[string, string, string]>([
    ['main.ts', 'booking.createBookingServices', 'offerNotices: notificationWriter'],
    ['worker.ts', 'programmeJobs.programmeSweepOver', 'offerNotices: notificationWriter'],
    [PROGRAMME_SWEEP, 'booking.createRenewals', 'notices: offerNotices'],
    // The administrator's reads build one too, which opens nothing.
    [PROGRAMMES, 'createRenewals', 'notices: dependencies.offerNotices'],
  ])('%s hands it to %s', (file, callee, bound) => {
    const found = argumentsOf(file, callee);
    expect(found.filter((argument) => argument.includes(bound))).toHaveLength(1);
  });

  // The requests' own; the worker's `createTimeRequests` is the sweep, which sends none.
  it('the user surface hands the writer to the time requests', () => {
    const [handed] = argumentsOf('modules/booking/booking-slots.service.ts', 'createTimeRequests');
    expect(handed).toContain('notices: offerNotices');
  });

  it('the sweep opens each on an after-commit list of its own', () => {
    expect(argumentsOf(PROGRAMME_SWEEP, 'booking.withOutcomeNotices')).toEqual([
      '(work) => transactions.run(work)',
    ]);
  });
});
