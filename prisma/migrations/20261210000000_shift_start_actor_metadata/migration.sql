ALTER TABLE "shift_starts"
DROP CONSTRAINT "shift_starts_user_id_fkey";

DROP INDEX "shift_starts_user_id_opened_at_idx";

ALTER TABLE "shift_starts"
RENAME COLUMN "user_id" TO "opened_by_id";

ALTER TABLE "shift_starts"
ALTER COLUMN "opened_by_id" DROP NOT NULL;

ALTER TABLE "shift_starts"
ADD COLUMN "opened_by_name" TEXT NOT NULL DEFAULT '';

ALTER TABLE "shift_starts"
ADD CONSTRAINT "shift_starts_opened_by_id_fkey"
FOREIGN KEY ("opened_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "shift_starts_opened_by_id_opened_at_idx" ON "shift_starts"("opened_by_id", "opened_at");
