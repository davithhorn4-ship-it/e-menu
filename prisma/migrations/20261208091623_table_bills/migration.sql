-- AlterTable
ALTER TABLE "payment_events" ADD COLUMN     "table_bill_id" TEXT;

-- CreateTable
CREATE TABLE "table_bills" (
    "id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "table_id" TEXT,
    "table_name" TEXT NOT NULL DEFAULT '',
    "reference" VARCHAR(64) NOT NULL,
    "method" "payment_method" NOT NULL DEFAULT 'KHQR',
    "status" "payment_attempt_status" NOT NULL DEFAULT 'PENDING',
    "amount" INTEGER NOT NULL,
    "currency" "currency" NOT NULL DEFAULT 'USD',
    "khqr" TEXT NOT NULL DEFAULT '',
    "khqr_md5" VARCHAR(32) NOT NULL DEFAULT '',
    "expires_at" TIMESTAMP(3),
    "paid_at" TIMESTAMP(3),
    "provider_event_id" TEXT,
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "table_bills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "table_bill_orders" (
    "bill_id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "amount" INTEGER NOT NULL,

    CONSTRAINT "table_bill_orders_pkey" PRIMARY KEY ("bill_id","order_id")
);

-- CreateIndex
CREATE UNIQUE INDEX "table_bills_reference_key" ON "table_bills"("reference");

-- CreateIndex
CREATE INDEX "table_bills_status_expires_at_idx" ON "table_bills"("status", "expires_at");

-- CreateIndex
CREATE INDEX "table_bills_branch_id_created_at_idx" ON "table_bills"("branch_id", "created_at");

-- CreateIndex
CREATE INDEX "table_bill_orders_order_id_idx" ON "table_bill_orders"("order_id");

-- AddForeignKey
ALTER TABLE "table_bills" ADD CONSTRAINT "table_bills_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "table_bills" ADD CONSTRAINT "table_bills_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "table_bill_orders" ADD CONSTRAINT "table_bill_orders_bill_id_fkey" FOREIGN KEY ("bill_id") REFERENCES "table_bills"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "table_bill_orders" ADD CONSTRAINT "table_bill_orders_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_events" ADD CONSTRAINT "payment_events_table_bill_id_fkey" FOREIGN KEY ("table_bill_id") REFERENCES "table_bills"("id") ON DELETE SET NULL ON UPDATE CASCADE;
