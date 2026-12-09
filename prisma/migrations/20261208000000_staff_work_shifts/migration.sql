CREATE TYPE "work_shifts" AS ENUM ('MORNING', 'AFTERNOON');

ALTER TABLE "users"
ADD COLUMN "work_shift" "work_shifts";
