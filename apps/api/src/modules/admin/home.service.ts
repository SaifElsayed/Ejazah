// T065, T067 (FR-176): `home.summary`, the admin home. Two queue cards, the ones this phase builds:
// the applications waiting for a decision, with the oldest's age in whole hours and how many wait on
// the applicant, and the credentials waiting for review, with the oldest's age (B14d) and how many
// are for a subject added after approval; the other six cards are absent until their phases. Then the newest
// `admin_home_latest_actions` entries of the log, the reads left out (owner's decision 2026-10-21).
//
// The queues' tables are the identity and catalog modules' (R-API-6), read through their entries,
// which `index.ts` binds; the age is counted by `@ijazah/time` from the clock handed in (R-TIME-1).
//
// 003:T109 (SRS DEC-87; Q-B4 (a)): the summary also answers the server's payment mode, handed in by
// `main.ts` from `PAYMENT_MODE`, so the console draws «نسخة تجريبية» in `test`.
//
// 006:T055 (SRS DEC-149): and the exchange rates that wait for a decision or have gone stale, pricing's
// counts on the call's transaction. 006:T065 (FR-813): and the paid orders whose pounds an
// administrator has to record, payments' count. 004:T102 (decision 14): and the eight other queues that
// wait, each counted by the module whose table it is (`home-waiting.ts`), one after another.
//
// 002:T284 (SRS DEC-188): and whether one device at a time is on, so the panel's home can say, above
// everything, that it is still off after Google Play's review.
import type { HomeExchangeRates, HomeSummaryOutput } from '@ijazah/contracts/admin';
import { wholeHoursSince } from '@ijazah/time';
import { z } from 'zod';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { SettingsReader } from '../../platform/settings/settings-reader.js';
import { oneDeviceOn } from '../identity/index.js';
import type { AuditListRow, AuditQueryService } from './audit-query.service.js';

export const LATEST_ACTIONS_SETTING = 'admin_home_latest_actions';

const positiveWhole = z.int().positive();

/** What the two queue cards count, each read by the module whose table it is. */
export interface HomeQueues {
  /** `teacher_profiles`: the applications in review, the oldest's submission, those needing a document. */
  applications(tx: Transaction): Promise<{
    readonly open: number;
    readonly oldestSubmittedAt: Date | null;
    readonly waitingOnApplicant: number;
  }>;
  /** `teacher_credentials`: those pending, and those of them added after approval. */
  credentials(tx: Transaction): Promise<{
    readonly open: number;
    readonly addedSubjects: number;
    readonly oldestSubmittedAt: Date | null;
  }>;
}

/** 004:T102: a queue's open rows and the instant its oldest has waited from, null when empty. */
export interface WaitingQueue {
  readonly open: number;
  readonly oldestAt: Date | null;
}

type ProgrammeItemKind = NonNullable<
  NonNullable<HomeSummaryOutput['waiting']>['programmes']['oldestKind']
>;

/** 004:T102: the eight queues beside the two above, each one read on the call's transaction. */
export interface HomeWaiting {
  cases(tx: Transaction): Promise<WaitingQueue>;
  disputes(tx: Transaction): Promise<WaitingQueue>;
  reviews(tx: Transaction): Promise<WaitingQueue>;
  reports(tx: Transaction): Promise<WaitingQueue>;
  genderFlags(tx: Transaction): Promise<WaitingQueue>;
  ijazahRequests(tx: Transaction): Promise<WaitingQueue>;
  programmes(
    tx: Transaction,
  ): Promise<WaitingQueue & { readonly oldestKind?: ProgrammeItemKind | undefined }>;
  payouts(tx: Transaction): Promise<WaitingQueue>;
}

export interface HomeDependencies {
  readonly settings: SettingsReader;
  readonly audit: Pick<AuditQueryService, 'latest'>;
  readonly queues: HomeQueues;
  /** 003:T109: the server's payment mode (`config.PAYMENT_MODE`). */
  readonly paymentMode: 'test' | 'live';
  /** 006:T055 (SRS DEC-149): pricing's counts; a home built without them answers none. */
  readonly exchangeRates?: ((tx: Transaction) => Promise<HomeExchangeRates>) | undefined;
  /** 006:T065 (FR-813): payments' count of the paid orders whose pounds are to be recorded. */
  readonly paymentsAwaitingEgp?: ((tx: Transaction) => Promise<number>) | undefined;
  /** 004:T102: the eight other queues; a home built without them answers none. */
  readonly waiting?: HomeWaiting | undefined;
  readonly now?: () => Date;
}

export class HomeService {
  readonly #settings: SettingsReader;
  readonly #audit: HomeDependencies['audit'];
  readonly #queues: HomeQueues;
  readonly #paymentMode: HomeDependencies['paymentMode'];
  readonly #exchangeRates: HomeDependencies['exchangeRates'];
  readonly #paymentsAwaitingEgp: HomeDependencies['paymentsAwaitingEgp'];
  readonly #waiting: HomeDependencies['waiting'];
  readonly #now: () => Date;

  constructor(dependencies: HomeDependencies) {
    this.#settings = dependencies.settings;
    this.#audit = dependencies.audit;
    this.#queues = dependencies.queues;
    this.#paymentMode = dependencies.paymentMode;
    this.#exchangeRates = dependencies.exchangeRates;
    this.#paymentsAwaitingEgp = dependencies.paymentsAwaitingEgp;
    this.#waiting = dependencies.waiting;
    this.#now = dependencies.now ?? (() => new Date());
  }

  /** 004:T102: the eight queues as the home answers them, one read after another on `tx`. */
  async #waitingOf(
    tx: Transaction,
    waiting: HomeWaiting,
  ): Promise<NonNullable<HomeSummaryOutput['waiting']>> {
    const said = ({ open, oldestAt }: WaitingQueue) => ({
      open,
      ...(oldestAt === null ? {} : { oldestAgeHours: wholeHoursSince(oldestAt, this.#now()) }),
    });
    const cases = said(await waiting.cases(tx));
    const disputes = said(await waiting.disputes(tx));
    const reviews = said(await waiting.reviews(tx));
    const reports = said(await waiting.reports(tx));
    const genderFlags = said(await waiting.genderFlags(tx));
    const ijazahRequests = said(await waiting.ijazahRequests(tx));
    const { oldestKind, ...items } = await waiting.programmes(tx);
    const payouts = said(await waiting.payouts(tx));
    return {
      cases,
      disputes,
      reviews,
      reports,
      genderFlags,
      ijazahRequests,
      programmes: { ...said(items), ...(oldestKind === undefined ? {} : { oldestKind }) },
      payouts,
    };
  }

  /** `home.summary`: the queues that wait and the latest actions. */
  async summary(tx: Transaction): Promise<{
    readonly queues: {
      readonly applications: {
        readonly open: number;
        readonly oldestAgeHours?: number;
        readonly waitingOnApplicant: number;
      };
      readonly credentials: {
        readonly open: number;
        readonly oldestAgeHours?: number;
        readonly addedSubjects: number;
      };
    };
    readonly latestActions: AuditListRow[];
    readonly paymentMode: HomeDependencies['paymentMode'];
    readonly oneDevice: boolean;
    readonly exchangeRates?: HomeExchangeRates;
    readonly paymentsAwaitingEgp?: number;
    readonly waiting?: HomeSummaryOutput['waiting'];
  }> {
    const count = await this.#settings.read(LATEST_ACTIONS_SETTING, positiveWhole);
    const oneDevice = await oneDeviceOn(this.#settings);
    const applications = await this.#queues.applications(tx);
    const credentials = await this.#queues.credentials(tx);
    const latestActions = await this.#audit.latest(tx, count);
    const exchangeRates = await this.#exchangeRates?.(tx);
    const paymentsAwaitingEgp = await this.#paymentsAwaitingEgp?.(tx);
    const waiting =
      this.#waiting === undefined ? undefined : await this.#waitingOf(tx, this.#waiting);
    const oldest = applications.oldestSubmittedAt;
    const oldestCredential = credentials.oldestSubmittedAt;
    return {
      queues: {
        applications: {
          open: applications.open,
          ...(oldest === null ? {} : { oldestAgeHours: wholeHoursSince(oldest, this.#now()) }),
          waitingOnApplicant: applications.waitingOnApplicant,
        },
        credentials: {
          open: credentials.open,
          ...(oldestCredential === null
            ? {}
            : { oldestAgeHours: wholeHoursSince(oldestCredential, this.#now()) }),
          addedSubjects: credentials.addedSubjects,
        },
      },
      latestActions,
      paymentMode: this.#paymentMode,
      oneDevice,
      ...(exchangeRates === undefined ? {} : { exchangeRates }),
      ...(paymentsAwaitingEgp === undefined ? {} : { paymentsAwaitingEgp }),
      ...(waiting === undefined ? {} : { waiting }),
    };
  }
}
