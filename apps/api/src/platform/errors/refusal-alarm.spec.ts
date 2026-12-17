// 002:T221 (the owner's decision 17 of 2026-12-16): the alarm of refused webhooks. Anyone can post a
// bad one, so the reports are bounded by the hour and not by the sender.
import { describe, expect, it } from 'vitest';

import { RefusalAlarm, WebhookRefusedError } from './refusal-alarm.js';

const MINUTE_MS = 60_000;

function alarmAt(start: string) {
  let now = Date.parse(start);
  const reports: Error[] = [];
  const alarm = new RefusalAlarm('payment', {
    report: (error) => void reports.push(error),
    now: () => new Date(now),
  });
  return { alarm, reports, pass: (ms: number) => void (now += ms) };
}

describe('the refused webhooks’ alarm', () => {
  it('reports the first refusal at once, then one an hour with the count since', () => {
    const { alarm, reports, pass } = alarmAt('2026-12-17T10:00:00Z');
    for (let one = 0; one < 10; one += 1) {
      alarm.note('UNAUTHENTICATED');
      pass(MINUTE_MS / 10);
    }
    expect(reports).toEqual([new WebhookRefusedError('payment', 'UNAUTHENTICATED', 1)]);

    pass(58 * MINUTE_MS);
    alarm.note('UNAUTHENTICATED');
    expect(reports).toHaveLength(1);

    pass(MINUTE_MS);
    alarm.note('VALIDATION_FAILED');
    expect(reports).toHaveLength(2);
    expect(reports[1]).toMatchObject({
      name: 'WebhookRefusedError',
      webhook: 'payment',
      errorCode: 'VALIDATION_FAILED',
      count: 11,
    });
  });

  it('counts again from each report', () => {
    const { alarm, reports, pass } = alarmAt('2026-12-17T10:00:00Z');
    alarm.note('UNAUTHENTICATED');
    pass(60 * MINUTE_MS);
    alarm.note('UNAUTHENTICATED');
    pass(60 * MINUTE_MS);
    alarm.note('UNAUTHENTICATED');
    expect(reports).toMatchObject([{ count: 1 }, { count: 1 }, { count: 1 }]);
  });
});
