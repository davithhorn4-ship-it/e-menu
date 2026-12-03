-- CreateEnum
CREATE TYPE "order_source" AS ENUM ('GUEST', 'STAFF');

-- CreateEnum
CREATE TYPE "service_type" AS ENUM ('DINE_IN', 'TAKEAWAY');

-- CreateEnum
CREATE TYPE "pay_mode" AS ENUM ('NOW', 'LATER');

-- CreateEnum
CREATE TYPE "payment_status" AS ENUM ('PENDING', 'UNPAID', 'PAID', 'FAILED', 'EXPIRED', 'REFUNDED', 'PART_REFUNDED');

-- CreateEnum
CREATE TYPE "kitchen_status" AS ENUM ('NOT_RELEASED', 'RECEIVED', 'PREPARING', 'READY', 'SERVED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "payment_method" AS ENUM ('KHQR', 'CASH');

-- CreateEnum
CREATE TYPE "payment_attempt_status" AS ENUM ('PENDING', 'PAID', 'FAILED', 'EXPIRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "order_event_type" AS ENUM ('CREATED', 'PAYMENT_PENDING', 'PAY_LATER', 'PAID', 'PAYMENT_FAILED', 'PAYMENT_EXPIRED', 'NEW_PAYMENT', 'RECEIVED', 'PREPARING', 'READY', 'SERVED', 'CANCELLED', 'REFUNDED', 'TICKET_PRINTED', 'CLEARED');

-- CreateEnum
CREATE TYPE "call_reason" AS ENUM ('HELP', 'BILL', 'WATER');

-- CreateEnum
CREATE TYPE "call_status" AS ENUM ('OPEN', 'DONE');

-- CreateEnum
CREATE TYPE "ticket_language" AS ENUM ('km', 'en', 'both');

-- CreateTable
CREATE TABLE "orders" (
    "id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "table_id" TEXT,
    "menu_version_id" TEXT,
    "shift_close_id" TEXT,
    "order_no" VARCHAR(20) NOT NULL,
    "view_token_hash" TEXT NOT NULL,
    "source" "order_source" NOT NULL DEFAULT 'GUEST',
    "service_type" "service_type" NOT NULL DEFAULT 'DINE_IN',
    "pay_mode" "pay_mode" NOT NULL DEFAULT 'NOW',
    "table_name" TEXT NOT NULL DEFAULT '',
    "customer_name" VARCHAR(60) NOT NULL DEFAULT '',
    "note" VARCHAR(300) NOT NULL DEFAULT '',
    "subtotal" INTEGER NOT NULL,
    "service" INTEGER NOT NULL DEFAULT 0,
    "tax" INTEGER NOT NULL DEFAULT 0,
    "total" INTEGER NOT NULL,
    "refunded_amount" INTEGER NOT NULL DEFAULT 0,
    "currency" "currency" NOT NULL DEFAULT 'USD',
    "payment_status" "payment_status" NOT NULL DEFAULT 'PENDING',
    "kitchen_status" "kitchen_status" NOT NULL DEFAULT 'NOT_RELEASED',
    "paid_at" TIMESTAMP(3),
    "kitchen_printed_at" TIMESTAMP(3),
    "print_count" INTEGER NOT NULL DEFAULT 0,
    "cleared_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_items" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "product_id" TEXT,
    "variant_id" TEXT,
    "name" VARCHAR(120) NOT NULL,
    "name_km" VARCHAR(120) NOT NULL DEFAULT '',
    "variant_name" VARCHAR(80) NOT NULL DEFAULT '',
    "variant_name_km" VARCHAR(80) NOT NULL DEFAULT '',
    "unit_price" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL,
    "line_total" INTEGER NOT NULL,
    "note" VARCHAR(200) NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "order_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_item_options" (
    "id" TEXT NOT NULL,
    "order_item_id" TEXT NOT NULL,
    "option_id" TEXT,
    "name" VARCHAR(80) NOT NULL,
    "name_km" VARCHAR(80) NOT NULL DEFAULT '',
    "price_delta" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "order_item_options_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "order_events" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "type" "order_event_type" NOT NULL,
    "actor_id" TEXT,
    "amount" INTEGER,
    "note" VARCHAR(300) NOT NULL DEFAULT '',
    "at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "order_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payments" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "attempt" INTEGER NOT NULL,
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
    "bank_ref" TEXT,
    "collected_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "refunds" (
    "id" TEXT NOT NULL,
    "order_id" TEXT NOT NULL,
    "payment_id" TEXT,
    "amount" INTEGER NOT NULL,
    "reason" VARCHAR(200) NOT NULL DEFAULT '',
    "created_by_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "service_calls" (
    "id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "table_id" TEXT,
    "table_name" TEXT NOT NULL DEFAULT '',
    "reason" "call_reason" NOT NULL DEFAULT 'HELP',
    "status" "call_status" NOT NULL DEFAULT 'OPEN',
    "handled_by_id" TEXT,
    "handled_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "service_calls_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shift_closes" (
    "id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "close_no" VARCHAR(20) NOT NULL,
    "opened_at" TIMESTAMP(3) NOT NULL,
    "closed_at" TIMESTAMP(3) NOT NULL,
    "closed_by_id" TEXT,
    "closed_by_name" TEXT NOT NULL DEFAULT '',
    "currency" "currency" NOT NULL DEFAULT 'USD',
    "opening_cash" INTEGER NOT NULL,
    "expected_cash" INTEGER NOT NULL,
    "counted_cash" INTEGER NOT NULL,
    "difference" INTEGER NOT NULL,
    "cash_count" JSONB NOT NULL,
    "counted_usd" INTEGER NOT NULL,
    "counted_khr" INTEGER NOT NULL,
    "exchange_rate" INTEGER NOT NULL,
    "bank_expected" INTEGER NOT NULL,
    "bank_reported" INTEGER,
    "bank_difference" INTEGER,
    "paid_orders" INTEGER NOT NULL,
    "gross" INTEGER NOT NULL,
    "tax" INTEGER NOT NULL,
    "service" INTEGER NOT NULL,
    "cash_sales" INTEGER NOT NULL,
    "khqr_sales" INTEGER NOT NULL,
    "refunds" INTEGER NOT NULL,
    "cash_refunds" INTEGER NOT NULL,
    "net" INTEGER NOT NULL,
    "collected" INTEGER NOT NULL,
    "unpaid_orders" INTEGER NOT NULL,
    "unpaid_total" INTEGER NOT NULL,
    "note" VARCHAR(300) NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shift_closes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "print_settings" (
    "branch_id" TEXT NOT NULL,
    "paper_width" INTEGER NOT NULL DEFAULT 80,
    "auto_print" BOOLEAN NOT NULL DEFAULT true,
    "copies" INTEGER NOT NULL DEFAULT 1,
    "start_preparing_on_print" BOOLEAN NOT NULL DEFAULT true,
    "ticket_language" "ticket_language" NOT NULL DEFAULT 'both',
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "print_settings_pkey" PRIMARY KEY ("branch_id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "branch_id" TEXT,
    "actor_id" TEXT,
    "actor_name" TEXT NOT NULL DEFAULT '',
    "action" VARCHAR(40) NOT NULL,
    "target" VARCHAR(120) NOT NULL DEFAULT '',
    "summary" VARCHAR(300) NOT NULL DEFAULT '',
    "request_id" VARCHAR(64),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "orders_view_token_hash_key" ON "orders"("view_token_hash");

-- CreateIndex
CREATE INDEX "orders_branch_id_created_at_idx" ON "orders"("branch_id", "created_at");

-- CreateIndex
CREATE INDEX "orders_branch_id_payment_status_idx" ON "orders"("branch_id", "payment_status");

-- CreateIndex
CREATE INDEX "orders_branch_id_kitchen_status_idx" ON "orders"("branch_id", "kitchen_status");

-- CreateIndex
CREATE INDEX "orders_shop_id_paid_at_idx" ON "orders"("shop_id", "paid_at");

-- CreateIndex
CREATE UNIQUE INDEX "orders_branch_id_order_no_key" ON "orders"("branch_id", "order_no");

-- CreateIndex
CREATE INDEX "order_items_order_id_idx" ON "order_items"("order_id");

-- CreateIndex
CREATE INDEX "order_items_product_id_idx" ON "order_items"("product_id");

-- CreateIndex
CREATE INDEX "order_item_options_order_item_id_idx" ON "order_item_options"("order_item_id");

-- CreateIndex
CREATE INDEX "order_events_order_id_at_idx" ON "order_events"("order_id", "at");

-- CreateIndex
CREATE UNIQUE INDEX "payments_reference_key" ON "payments"("reference");

-- CreateIndex
CREATE INDEX "payments_status_expires_at_idx" ON "payments"("status", "expires_at");

-- CreateIndex
CREATE UNIQUE INDEX "payments_order_id_attempt_key" ON "payments"("order_id", "attempt");

-- CreateIndex
CREATE INDEX "refunds_order_id_idx" ON "refunds"("order_id");

-- CreateIndex
CREATE INDEX "refunds_created_at_idx" ON "refunds"("created_at");

-- CreateIndex
CREATE INDEX "service_calls_table_id_status_created_at_idx" ON "service_calls"("table_id", "status", "created_at");

-- CreateIndex
CREATE INDEX "service_calls_branch_id_status_idx" ON "service_calls"("branch_id", "status");

-- CreateIndex
CREATE INDEX "shift_closes_branch_id_closed_at_idx" ON "shift_closes"("branch_id", "closed_at");

-- CreateIndex
CREATE UNIQUE INDEX "shift_closes_branch_id_close_no_key" ON "shift_closes"("branch_id", "close_no");

-- CreateIndex
CREATE INDEX "audit_logs_shop_id_created_at_idx" ON "audit_logs"("shop_id", "created_at");

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_table_id_fkey" FOREIGN KEY ("table_id") REFERENCES "dining_tables"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_menu_version_id_fkey" FOREIGN KEY ("menu_version_id") REFERENCES "menu_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "orders" ADD CONSTRAINT "orders_shift_close_id_fkey" FOREIGN KEY ("shift_close_id") REFERENCES "shift_closes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_items" ADD CONSTRAINT "order_items_variant_id_fkey" FOREIGN KEY ("variant_id") REFERENCES "product_variants"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_item_options" ADD CONSTRAINT "order_item_options_order_item_id_fkey" FOREIGN KEY ("order_item_id") REFERENCES "order_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_item_options" ADD CONSTRAINT "order_item_options_option_id_fkey" FOREIGN KEY ("option_id") REFERENCES "modifier_options"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_events" ADD CONSTRAINT "order_events_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "order_events" ADD CONSTRAINT "order_events_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payments" ADD CONSTRAINT "payments_collected_by_id_fkey" FOREIGN KEY ("collected_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "refunds" ADD CONSTRAINT "refunds_created_by_id_fkey" FOREIGN KEY ("created_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_calls" ADD CONSTRAINT "service_calls_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_calls" ADD CONSTRAINT "service_calls_table_id_fkey" FOREIGN KEY ("table_id") REFERENCES "dining_tables"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "service_calls" ADD CONSTRAINT "service_calls_handled_by_id_fkey" FOREIGN KEY ("handled_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_closes" ADD CONSTRAINT "shift_closes_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shift_closes" ADD CONSTRAINT "shift_closes_closed_by_id_fkey" FOREIGN KEY ("closed_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "print_settings" ADD CONSTRAINT "print_settings_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_actor_id_fkey" FOREIGN KEY ("actor_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Data rules Prisma cannot express (CHECK constraints). Added by hand; Prisma
-- does not manage CHECK constraints, so later `migrate dev` runs keep them.
ALTER TABLE "orders"
  ADD CONSTRAINT "orders_amounts_check" CHECK ("subtotal" >= 0 AND "service" >= 0 AND "tax" >= 0 AND "total" >= 0),
  ADD CONSTRAINT "orders_refunded_amount_check" CHECK ("refunded_amount" BETWEEN 0 AND "total");
ALTER TABLE "order_items"
  ADD CONSTRAINT "order_items_quantity_check" CHECK ("quantity" > 0),
  ADD CONSTRAINT "order_items_prices_check" CHECK ("unit_price" >= 0 AND "line_total" >= 0);
ALTER TABLE "payments"
  ADD CONSTRAINT "payments_attempt_check" CHECK ("attempt" >= 1),
  ADD CONSTRAINT "payments_amount_check" CHECK ("amount" >= 0);
ALTER TABLE "refunds"
  ADD CONSTRAINT "refunds_amount_check" CHECK ("amount" > 0);
ALTER TABLE "shift_closes"
  ADD CONSTRAINT "shift_closes_period_check" CHECK ("closed_at" >= "opened_at"),
  ADD CONSTRAINT "shift_closes_cash_check" CHECK ("opening_cash" >= 0 AND "counted_cash" >= 0);
ALTER TABLE "print_settings"
  ADD CONSTRAINT "print_settings_paper_width_check" CHECK ("paper_width" IN (58, 80)),
  ADD CONSTRAINT "print_settings_copies_check" CHECK ("copies" BETWEEN 1 AND 5);
