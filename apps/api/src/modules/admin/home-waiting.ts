// 004:T102 (decision 14; M15): the eight queues the home counts beside the applications and the
// credentials, each read by the module whose table it is, through its entry (R-API-6). Each counts
// what its page lists as open. The payouts are the releases the hourly sweep has written, nobody has
// marked and the page would let him pay (L10-7), so their card may be up to an hour behind the page, which works the due ones out.
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { readProgrammeItemQueue } from '../booking/index.js';
import { readIjazahRequestQueue } from '../certification/index.js';
import {
  readCaseQueue,
  readGenderFlagQueue,
  readSessionDisputeQueue,
  readUserReportQueue,
} from '../moderation/index.js';
import { readPayableReleaseQueue } from '../payments/index.js';
import { readReviewQueue } from '../sessions/index.js';
import type { HomeWaiting } from './home.service.js';

export const homeWaitingOver = (settings: SettingsReader): HomeWaiting => ({
  cases: readCaseQueue,
  disputes: readSessionDisputeQueue,
  reviews: readReviewQueue,
  reports: readUserReportQueue,
  genderFlags: readGenderFlagQueue,
  ijazahRequests: readIjazahRequestQueue,
  programmes: readProgrammeItemQueue,
  payouts: (tx) => readPayableReleaseQueue(tx, settings),
});
