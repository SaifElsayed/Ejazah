// T029 of specs/005-certification (FR-632; SRS DEC-142): the notification centre's schemas.
import { describe, expect, it } from 'vitest';

import {
  NOTIFICATIONS_PAGE_SIZE,
  notificationsListInput,
  notificationsListOutput,
  notificationsMarkReadInput,
  notificationsUnreadCountInput,
} from './notifications.js';

const ID = '0199f6a0-0000-7000-8000-00000000c001';
const item = {
  notificationId: ID,
  kind: 'session_reminder',
  group: 'today',
  read: false,
  createdAt: '2026-12-15T08:00:00.000Z',
};
const page = { items: [item], timezone: 'Africa/Cairo', answeredAt: '2026-12-15T09:00:00.000Z' };

describe('the notifications namespace (005:T029)', () => {
  it('lists 20 a page', () => {
    expect(NOTIFICATIONS_PAGE_SIZE).toBe(20);
  });

  it('lists a kind it does not know', () => {
    const answer = { ...page, items: [{ ...item, kind: 'a_kind_of_v2' }] };
    expect(notificationsListOutput.parse(answer).items[0]?.kind).toBe('a_kind_of_v2');
  });

  it('strips a title, a name or a text a row would carry', () => {
    const told = { ...item, title: 'x', studentName: 'أحمد', body: 'كلام' };
    expect(notificationsListOutput.parse({ ...page, items: [told] }).items[0]).toEqual(item);
  });

  it('takes no user, gender or page size from the caller', () => {
    for (const extra of [{ userId: ID }, { gender: 'male' }, { limit: 500 }]) {
      expect(notificationsListInput.safeParse(extra).success).toBe(false);
      expect(notificationsUnreadCountInput.safeParse(extra).success).toBe(false);
      expect(notificationsMarkReadInput.safeParse({ notificationId: ID, ...extra }).success).toBe(
        false,
      );
    }
  });

  it('refuses a cursor and an id that are no ids', () => {
    expect(notificationsListInput.safeParse({ cursor: 'x' }).success).toBe(false);
    expect(notificationsMarkReadInput.safeParse({ notificationId: 'x' }).success).toBe(false);
  });
});
