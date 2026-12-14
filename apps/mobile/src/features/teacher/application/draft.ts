// T058 (FR-150, FR-155): what the three application steps hold on the device until the
// application is sent. The documents are uploaded as they are picked, so the draft holds their ids
// with the name and size its rows show; nothing else is sent until `submit` (a first application,
// keyed by the draft's idempotency key, so a retry after a lost answer is not a second
// application) or `reapply` (after a rejection). The draft lives in memory, like the onboarding's:
// a relaunch starts the steps again, and the uploaded documents nothing points at are swept by the
// server (T093).
//
// 002:T209 (FR-150 as amended, SRS DEC-131): the draft holds the tracks chosen, not subjects, and the
// ijazahs as a list, each a riwaya of the seeded list with its one PDF (several, up to the cap, two
// in the same riwaya allowed). The identity is one upload with no type chosen: `identityType` stays
// at its first value only because `teacher.application` still requires a type (asked, R3 lane A2).
import type { PackageTrack } from '@ijazah/contracts';
import * as Crypto from 'expo-crypto';
import { useSyncExternalStore } from 'react';

import type { UploadedPdf } from '../../shared/documents';

export interface ApplicationDraft {
  /** A first application, or a new one after a rejection. */
  readonly mode: 'submit' | 'reapply';
  /** `teacher.application.submit`'s key, one per draft (FR-106). */
  readonly idempotencyKey: string;
  /** «ما المسارات التي تدرّسها؟»: one or both, in the order `TRACKS` lists them. */
  readonly tracks: readonly PackageTrack[];
  readonly qualification: string;
  readonly identityType: 'national_id' | 'passport';
  readonly identity: UploadedPdf | undefined;
  /** The ijazahs, in the order they were added: each a riwaya of the list and its one PDF. */
  readonly ijazahs: readonly DraftIjazah[];
}

export interface DraftIjazah {
  readonly riwayaId: string;
  readonly file: UploadedPdf;
}

/** The two tracks, in the order the step lists them and the application sends them. */
export const TRACKS: readonly PackageTrack[] = ['ijazah_track', 'recitation'];

function fresh(mode: ApplicationDraft['mode']): ApplicationDraft {
  return {
    mode,
    idempotencyKey: Crypto.randomUUID(),
    tracks: [],
    qualification: '',
    identityType: 'national_id',
    identity: undefined,
    ijazahs: [],
  };
}

let current: ApplicationDraft = fresh('submit');
const listeners = new Set<() => void>();

function emit(next: ApplicationDraft): void {
  current = next;
  for (const listener of listeners) listener();
}

/** Starts the steps again: a first application, or a reapplication after a rejection. */
export function startApplication(mode: ApplicationDraft['mode']): void {
  emit(fresh(mode));
}

export function updateApplication(patch: Partial<Omit<ApplicationDraft, 'idempotencyKey'>>): void {
  emit({ ...current, ...patch });
}

/** Forgets the draft once the application is sent. */
export function clearApplication(): void {
  emit(fresh('submit'));
}

export function getApplication(): ApplicationDraft {
  return current;
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useApplicationDraft(): ApplicationDraft {
  return useSyncExternalStore(subscribe, getApplication, getApplication);
}

/** Whether the draft asks the ijazah step: only with مسار الإجازة (with مسار الحفظ alone it is skipped). */
export function asksIjazahs(draft: ApplicationDraft): boolean {
  return draft.tracks.includes('ijazah_track');
}

/** Whether the ijazahs are as the tracks need them: at least one with مسار الإجازة, none asked otherwise. */
export function ijazahsComplete(draft: ApplicationDraft): boolean {
  return asksIjazahs(draft) ? draft.ijazahs.length > 0 : true;
}
