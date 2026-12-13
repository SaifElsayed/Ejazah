// R1 T206 (SRS DEC-136; FR-AUTH-14 as amended): the landing of a sign-in during a deletion's grace.
// Its own entry, not this folder's `index.ts`: the root draws the landing, and the folder's entry
// loads the sign-in providers' native modules with the deletion's proof (api.ts).
export { useCancelDeletion } from './cancel';
export { DeletionPending } from './components/DeletionPending';
