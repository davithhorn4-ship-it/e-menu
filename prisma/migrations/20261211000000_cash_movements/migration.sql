-- Cash put into / taken out of the drawer during a shift. Additive only.

-- CreateEnum
CREATE TYPE "cash_movement_kind" AS ENUM ('IN', 'OUT');

-- AlterTable
ALTER TABLE "shift_closes" ADD COLUMN "cash_in" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "cash_out" INTEGER NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "cash_movements" (
    "id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "kind" "cash_movement_kind" NOT NULL,
    "amount" INTEGER NOT NULL,
    "currency" "currency" NOT NULL,
    "reason" VARCHAR(200) NOT NULL,
    "created_by_id" TEXT,
    "created_by_name" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "cash_movements_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "cash_movements_branch_id_created_at_idx" ON "cash_movements"("branch_id", "created_at");

-- AddForeignKey
ALTER TABLE "cash_movements" ADD CONSTRAINT "cash_movements_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "cash_movements" ADD CONSTRAINT "cash_movements_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
