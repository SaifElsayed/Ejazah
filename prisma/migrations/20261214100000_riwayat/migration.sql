-- T209 of specs/002-identity/tasks.md (Batch R3, the redesign; SRS DEC-131; ERD §4 `riwayat` and
-- `teacher_credentials`, §15 rule 23 as corrected, changelog row 113; the owner's Q1 (أ) of
-- 2026-12-13 and 2026-12-14, his «في الـmigration» of 2026-12-14 on where the rows go, and his F2
-- of 2026-12-13, «أيوه، أكتر من واحدة»). The table, the column, their indexes and foreign key as
-- `prisma migrate diff` would write them, then by hand the 20 rows, the link and the dropped unique.
--
-- What it lands: `riwayat` (catalog), the fixed list of the 20 riwayat of the ten readings, two per
-- reading, each with its Arabic and English names, its reading in both languages and its order; the
-- rows are inserted here, not by the seed, so a database migrated from empty or with data holds the
-- same list, under the same ids. `teacher_credentials.riwaya_id`, the riwaya a teacher picks at the
-- upload, NULL on every existing row until the link below. `teacher_credentials.subject_id` becomes
-- nullable: deprecated, unset on a new row, kept on an old one.
--
-- THE LINK. An existing credential is linked only where its free-text `riwaya`, as an administrator
-- transcribed it, equals a list row's `name_ar` exactly; any other text (a space, a prefix, another
-- spelling) and a NULL leave the link empty for the administration to set in the panel. The text
-- `riwaya` itself is left as typed, and `updated_at` is not touched: the row was not edited by anyone.
--
-- RULE 23 CORRECTED. The partial unique `(teacher_user_id, subject_id) WHERE status = 'approved'` is
-- dropped with no unique in its place: a teacher may hold more than one approved ijazah in the same
-- riwaya, within `teacher_ijazahs_max`, which the service counts (SRS §3.14).
--
-- NO ROW IS DELETED, and no existing value changes but the new link. Every statement only adds, or
-- relaxes a constraint, so the specs of the lanes sharing a database keep passing.

-- CreateTable
CREATE TABLE "riwayat" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "name_ar" TEXT NOT NULL,
    "name_en" TEXT NOT NULL,
    "reading_ar" TEXT NOT NULL,
    "reading_en" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL,

    CONSTRAINT "riwayat_pkey" PRIMARY KEY ("id")
);

-- AlterTable
ALTER TABLE "teacher_credentials" ADD COLUMN     "riwaya_id" UUID,
ALTER COLUMN "subject_id" DROP NOT NULL;

-- CreateIndex
CREATE UNIQUE INDEX "riwayat_name_ar_key" ON "riwayat"("name_ar");

-- CreateIndex
CREATE UNIQUE INDEX "riwayat_name_en_key" ON "riwayat"("name_en");

-- CreateIndex
CREATE UNIQUE INDEX "riwayat_sort_order_key" ON "riwayat"("sort_order");

-- CreateIndex
CREATE INDEX "teacher_credentials_riwaya_id_idx" ON "teacher_credentials"("riwaya_id");

-- AddForeignKey
ALTER TABLE "teacher_credentials" ADD CONSTRAINT "teacher_credentials_riwaya_id_fkey" FOREIGN KEY ("riwaya_id") REFERENCES "riwayat"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Hand-written: ERD §4, the order runs 1 to 20.
ALTER TABLE "riwayat" ADD CONSTRAINT "riwayat_sort_order_range_check"
    CHECK ("sort_order" BETWEEN 1 AND 20);

-- Hand-written: the 20 rows of ERD §4, in their order, each reading's first rawi first. The ids are
-- fixed, as the seed's subjects are, so every database holds the same list under the same ids.
INSERT INTO "riwayat" ("id", "sort_order", "name_ar", "name_en", "reading_ar", "reading_en") VALUES
    ('01a1231c-0000-7000-8000-000000000201', 1, 'قالون عن نافع', 'Qalun from Nafi''', 'نافع', 'Nafi'''),
    ('01a1231c-0000-7000-8000-000000000202', 2, 'ورش عن نافع', 'Warsh from Nafi''', 'نافع', 'Nafi'''),
    ('01a1231c-0000-7000-8000-000000000203', 3, 'البزي عن ابن كثير', 'al-Bazzi from Ibn Kathir', 'ابن كثير', 'Ibn Kathir'),
    ('01a1231c-0000-7000-8000-000000000204', 4, 'قنبل عن ابن كثير', 'Qunbul from Ibn Kathir', 'ابن كثير', 'Ibn Kathir'),
    ('01a1231c-0000-7000-8000-000000000205', 5, 'الدوري عن أبي عمرو', 'al-Duri from Abu Amr', 'أبو عمرو', 'Abu Amr'),
    ('01a1231c-0000-7000-8000-000000000206', 6, 'السوسي عن أبي عمرو', 'al-Susi from Abu Amr', 'أبو عمرو', 'Abu Amr'),
    ('01a1231c-0000-7000-8000-000000000207', 7, 'هشام عن ابن عامر', 'Hisham from Ibn Amir', 'ابن عامر', 'Ibn Amir'),
    ('01a1231c-0000-7000-8000-000000000208', 8, 'ابن ذكوان عن ابن عامر', 'Ibn Dhakwan from Ibn Amir', 'ابن عامر', 'Ibn Amir'),
    ('01a1231c-0000-7000-8000-000000000209', 9, 'شعبة عن عاصم', 'Shu''bah from Asim', 'عاصم', 'Asim'),
    ('01a1231c-0000-7000-8000-000000000210', 10, 'حفص عن عاصم', 'Hafs from Asim', 'عاصم', 'Asim'),
    ('01a1231c-0000-7000-8000-000000000211', 11, 'خلف عن حمزة', 'Khalaf from Hamzah', 'حمزة', 'Hamzah'),
    ('01a1231c-0000-7000-8000-000000000212', 12, 'خلاد عن حمزة', 'Khallad from Hamzah', 'حمزة', 'Hamzah'),
    ('01a1231c-0000-7000-8000-000000000213', 13, 'أبو الحارث عن الكسائي', 'Abu al-Harith from al-Kisa''i', 'الكسائي', 'al-Kisa''i'),
    ('01a1231c-0000-7000-8000-000000000214', 14, 'الدوري عن الكسائي', 'al-Duri from al-Kisa''i', 'الكسائي', 'al-Kisa''i'),
    ('01a1231c-0000-7000-8000-000000000215', 15, 'ابن وردان عن أبي جعفر', 'Ibn Wardan from Abu Ja''far', 'أبو جعفر', 'Abu Ja''far'),
    ('01a1231c-0000-7000-8000-000000000216', 16, 'ابن جماز عن أبي جعفر', 'Ibn Jammaz from Abu Ja''far', 'أبو جعفر', 'Abu Ja''far'),
    ('01a1231c-0000-7000-8000-000000000217', 17, 'رويس عن يعقوب', 'Ruways from Ya''qub', 'يعقوب', 'Ya''qub'),
    ('01a1231c-0000-7000-8000-000000000218', 18, 'روح عن يعقوب', 'Rawh from Ya''qub', 'يعقوب', 'Ya''qub'),
    ('01a1231c-0000-7000-8000-000000000219', 19, 'إسحاق عن خلف العاشر', 'Ishaq from Khalaf al-Ashir', 'خلف العاشر', 'Khalaf al-Ashir'),
    ('01a1231c-0000-7000-8000-000000000220', 20, 'إدريس عن خلف العاشر', 'Idris from Khalaf al-Ashir', 'خلف العاشر', 'Khalaf al-Ashir');

-- Hand-written: the link, on an exact match of the text with `name_ar` only (see the header).
UPDATE "teacher_credentials" AS "c"
   SET "riwaya_id" = "r"."id"
  FROM "riwayat" AS "r"
 WHERE "c"."riwaya" = "r"."name_ar";

-- Hand-written: rule 23 as corrected, the unique dropped with none in its place (see the header).
DROP INDEX "teacher_credentials_teacher_user_id_subject_id_approved_key";
