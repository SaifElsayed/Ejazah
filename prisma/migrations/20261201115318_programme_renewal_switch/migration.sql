-- 006:T028 amended (B-FA lane r2; SRS DEC-116's note of 2026-12-01; ERD changelog row 92, §15 rule 93
-- as amended; the owner's «لا انا عايز زر التجديد يكون لكل اشتراك», «يبقى شغال ديفولت», typed in the
-- implementing session 2026-12-01). The recitation renewal switch moves from the package to each
-- enrollment's programme row.
--
-- `programmes.renewal_enabled`: NOT NULL DEFAULT true, so every existing programme and every new one
-- (a paid booking, `bookAgain`, a free booking) starts with its switch on; a renewal's programme is
-- written with the switch of the one it renews. Read on a recitation programme only.
--
-- `packages.renewal_enabled` is dropped: added by `20261130235000_free_assessment_and_recitation_programme`
-- (this batch, never released), it has no reader once the switch moved. That migration is left as it is.
--
-- NO ROW IS DELETED. Adding a column with a constant default writes no row; the dropped column held
-- only the switch.
ALTER TABLE "programmes" ADD COLUMN "renewal_enabled" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "packages" DROP COLUMN "renewal_enabled";
