// 003:T133 of specs/003-booking (SRS FR-MAKEUP-1 as amended, B-MK's Q-8 (a) and Q-14 (a)): the
// teacher's words for the statuses T131 added, in Arabic and English: a make-up his dispute withdrew
// (`makeup_withdrawn`) on his day's and his students' badges, and a remedy held until the ruling
// (`held`) on a session's row.
import { afterEach, describe, expect, it } from '@jest/globals';
import { cleanup, screen } from '@testing-library/react-native';

import { inBothDirections } from '../../../design/primitives/__tests__/harness';
import { translate } from '../../../i18n';
import { SessionStatusBadge } from '../students/components/Badges';
import { teacherRemedyRowKey } from './index';

afterEach(async () => {
  await cleanup();
});

describe('the statuses of a withdrawn make-up (003:T131)', () => {
  it('a `makeup_withdrawn` session’s badge reads its own word', async () => {
    await inBothDirections(
      () => <SessionStatusBadge status="makeup_withdrawn" />,
      async (_rendered, direction) => {
        const locale = direction === 'rtl' ? 'ar' : 'en';
        expect(screen.getByText(translate(locale, 'status.session.makeupWithdrawn'))).toBeTruthy();
        expect(screen.queryByText(translate(locale, 'status.session.postponed'))).toBeNull();
      },
    );
  });

  it('a `held` remedy’s row line, neutral', () => {
    expect(teacherRemedyRowKey('held')).toEqual({
      key: 'teacher.counter.row.held',
      tone: 'neutral',
    });
  });
});
