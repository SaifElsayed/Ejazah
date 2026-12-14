-- T135 of specs/003-booking/tasks.md (Batch R3, the redesign; SRS DEC-131; ERD §4
-- `packages.credential_id`, changelog row 106; the owner's Q5 (a) of 2026-12-12 and his F2 of
-- 2026-12-13). The column, its index and foreign key as `prisma migrate diff` would write them, then
-- by hand the check.
--
-- What it lands: `packages.credential_id`, the approved ijazah an ijazah-track package names (a
-- teacher may hold more than one approved ijazah in the same riwaya, so the package names the
-- ijazah, not the riwaya, and the certificate prints that ijazah's sanad). NULL on every existing
-- package and on every recitation one. That the credential is the teacher's own and approved is the
-- service's, read under the teacher's account lock, which every credential decision takes first.
--
-- NO ROW IS DELETED or changed: the column is new and NULL on every row, so the check holds on every
-- existing row, and the specs of the lanes sharing a database keep passing.

-- AlterTable
ALTER TABLE "packages" ADD COLUMN     "credential_id" UUID;

-- CreateIndex
CREATE INDEX "packages_credential_id_idx" ON "packages"("credential_id");

-- AddForeignKey
ALTER TABLE "packages" ADD CONSTRAINT "packages_credential_id_fkey" FOREIGN KEY ("credential_id") REFERENCES "teacher_credentials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written: ERD §4, row 106. A recitation package names no ijazah.
ALTER TABLE "packages" ADD CONSTRAINT "packages_credential_track_check"
    CHECK ("credential_id" IS NULL OR "track" = 'ijazah_track');
