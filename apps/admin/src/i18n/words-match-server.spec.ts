// The third review's L7-2, L7-3 and L7-9: words that said something the server does not do. Each is
// held to what it must name or must not say, in both languages, so a rewording cannot bring it back.
import { describe, expect, it } from 'vitest';

import { type MessageKey, translate } from '.';

const LOCALES = ['ar', 'en'] as const;

describe.each(LOCALES)('what the panel says the server does (%s)', (locale) => {
  const say = (key: MessageKey, values?: Record<string, string | number>) =>
    translate(locale, key, values);

  // L7-2: a remedy is offered with the ruling (the dispute window holds nothing back).
  it.each(['admin.disputes.resolve.effect.remedyLater', 'admin.disputes.revise.effect'] as const)(
    '%s: the remedy is offered at once',
    (key) => {
      expect(say(key)).toMatch(/فورًا|at once/);
      expect(say(key)).not.toMatch(/لا الآن|بعد انقضاء مهلة|not now|once the session.s dispute/);
    },
  );

  // L7-3: nothing reopens an enrollment or a programme these close.
  it.each([
    'admin.cases.decide.endEnrollment.effect',
    'admin.cases.close.suspended.dismiss.effect',
    'admin.programme.effects.noOffer.approve.close',
    'admin.programme.effects.payBlocked.approve.lapse',
  ] as const)('%s: it cannot be undone', (key) => {
    expect(say(key)).toMatch(/لا يمكن التراجع|cannot be undone/);
  });

  // L7-9: where a make-up goes when no make-up time is free is `makeup_end_placement_enabled`'s, so
  // each text names that setting and says both ways.
  it.each([
    'admin.settings.explain.makeup_time_horizon_days',
    'admin.users.record.makeupFallbacksNote',
  ] as const)('%s: names the switch, and what each side does', (key) => {
    expect(say(key, { lead: 24 })).toContain(
      say('admin.settings.keys.makeup_end_placement_enabled'),
    );
    expect(say(key, { lead: 24 })).toMatch(/عند تشغيل.*وعند إيقافه|on, .*with it off/);
  });

  it.each([
    'admin.settings.explain.makeup_fallback_lookback_days',
    'admin.settings.keys.makeup_fallback_lookback_days',
    'admin.users.record.makeupFallbacks',
  ] as const)('%s: says nothing of a time after the package’s end', (key) => {
    expect(say(key, { since: '1' })).not.toMatch(/نهاية الباقة|package.s end/);
  });

  // L7-8: a teacher's standing is changed on his page of `/applications`, a student's on the record.
  it.each([
    'admin.dialogs.confirm.actionReport.effects.closed',
    'admin.disputes.resolve.refused.alreadySuspended',
  ] as const)('%s: names both pages', (key) => {
    expect(say(key)).toContain(say('admin.nav.items.users'));
    expect(say(key)).toContain(say('admin.nav.items.applications'));
  });
});
