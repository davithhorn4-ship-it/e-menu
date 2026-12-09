CREATE TABLE "shift_starts" (
    "id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "work_shift" "work_shifts",
    "opening_cash" INTEGER NOT NULL,
    "currency" "currency" NOT NULL,
    "opened_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shift_starts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "shift_starts_branch_id_opened_at_idx" ON "shift_starts"("branch_id", "opened_at");
CREATE INDEX "shift_starts_user_id_opened_at_idx" ON "shift_starts"("user_id", "opened_at");

ALTER TABLE "shift_starts"
ADD CONSTRAINT "shift_starts_branch_id_fkey"
FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "shift_starts"
ADD CONSTRAINT "shift_starts_user_id_fkey"
FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
