// 005:T036: what the worker's `render-certificate-preview` prints, read from the rows as they are when
// it draws, by the two ids its payload carries: the teacher's own ended ijazah-track enrollment, the
// chain of the approved credential its package names (PR #175 r1 D1) with the teacher appended, the
// student's certificate name, the parties' genders, the subject and the signature's key. The read
// that queued it has made the request's checks; what no longer holds here is answered null, and no
// picture is drawn. One read transaction, over before the render starts.
import { dateColumnOf } from '@ijazah/time';

import type { Transaction } from '../../platform/db/prisma.repository.js';
import type { Transactions } from '../../platform/db/transaction.repository.js';
import type { PreviewOwner } from '../../platform/redis/certificate-previews.js';
import { frozenChainOf, type IjazahRequestStore } from './ijazah-request.service.js';
import type { CertificatePreviewCase } from './template/certificate-case.js';
import { printedDate } from './template/certificate-words.js';

export type PreviewSourceStore = Pick<
  IjazahRequestStore,
  | 'enrollmentOf'
  | 'chainOf'
  | 'certificateNameOf'
  | 'signatureKeyOf'
  | 'gendersOf'
  | 'subjectNameOf'
>;

export interface PreviewSource {
  readonly certificate: CertificatePreviewCase;
  readonly signatureStorageKey: string;
}

export function createPreviewSource(transactions: Transactions, store: PreviewSourceStore) {
  return (owner: PreviewOwner, completionDate: string): Promise<PreviewSource | null> =>
    transactions.run(async (tx: Transaction) => {
      const enrollment = await store.enrollmentOf(tx, owner.enrollmentId);
      if (
        enrollment === null ||
        enrollment.teacherUserId !== owner.teacherUserId ||
        enrollment.track !== 'ijazah_track' ||
        enrollment.status !== 'completed'
      ) {
        return null;
      }
      const { teacherUserId, studentUserId, subjectId } = enrollment;
      const chain = await store.chainOf(tx, enrollment);
      const signatureStorageKey = await store.signatureKeyOf(tx, teacherUserId);
      const genders = await store.gendersOf(tx, [teacherUserId, studentUserId]);
      const subjectName = await store.subjectNameOf(tx, subjectId);
      const teacherGender = genders.get(teacherUserId);
      const studentGender = genders.get(studentUserId);
      if (
        chain === null ||
        signatureStorageKey === null ||
        subjectName === null ||
        teacherGender === undefined ||
        studentGender === undefined
      ) {
        return null;
      }
      return {
        signatureStorageKey,
        certificate: {
          language: 'ar',
          teacherGender,
          studentGender,
          // Review 3, L3-1: no name for the teacher after a gender correction, as `preview`.
          studentName:
            teacherGender === studentGender
              ? await store.certificateNameOf(tx, studentUserId)
              : null,
          teacherName: chain.holderName,
          subjectName,
          riwaya: chain.riwaya,
          tariq: chain.tariq,
          generations: frozenChainOf(chain),
          completionDate: printedDate(dateColumnOf(completionDate), 'ar'),
        },
      };
    });
}
