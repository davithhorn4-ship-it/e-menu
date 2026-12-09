-- Work shifts the owner defines (name + hours), replacing the fixed MORNING / AFTERNOON / FULL_TIME.
CREATE TABLE "staff_shifts" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "start_time" VARCHAR(5) NOT NULL,
    "end_time" VARCHAR(5) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "staff_shifts_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "staff_shifts_name_key" ON "staff_shifts"("name");

-- The three fixed shifts become editable rows.
INSERT INTO "staff_shifts" ("id", "name", "start_time", "end_time", "updated_at") VALUES
  (gen_random_uuid()::text, 'វេនព្រឹក', '07:00', '15:00', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'វេនរសៀល', '15:00', '21:00', CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'ពេញម៉ោង', '07:00', '21:00', CURRENT_TIMESTAMP);

ALTER TABLE "users" ADD COLUMN "staff_shift_id" TEXT;
CREATE INDEX "users_staff_shift_id_idx" ON "users"("staff_shift_id");
ALTER TABLE "users" ADD CONSTRAINT "users_staff_shift_id_fkey" FOREIGN KEY ("staff_shift_id") REFERENCES "staff_shifts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Staff keep the shift they had.
UPDATE "users" u SET "staff_shift_id" = s."id"
FROM "staff_shifts" s
WHERE u."work_shift" IS NOT NULL
  AND s."name" = CASE u."work_shift"::text
    WHEN 'MORNING' THEN 'វេនព្រឹក'
    WHEN 'AFTERNOON' THEN 'វេនរសៀល'
    WHEN 'FULL_TIME' THEN 'ពេញម៉ោង'
  END;

ALTER TABLE "shift_starts" ADD COLUMN "work_shift_name" TEXT;
UPDATE "shift_starts" SET "work_shift_name" = CASE "work_shift"::text
    WHEN 'MORNING' THEN 'វេនព្រឹក'
    WHEN 'AFTERNOON' THEN 'វេនរសៀល'
    WHEN 'FULL_TIME' THEN 'ពេញម៉ោង'
  END
WHERE "work_shift" IS NOT NULL;
