-- CreateEnum
CREATE TYPE "qr_kind" AS ENUM ('TABLE', 'BRANCH');

-- CreateEnum
CREATE TYPE "qr_link_type" AS ENUM ('WIFI', 'MAP', 'FACEBOOK', 'TELEGRAM');

-- CreateTable
CREATE TABLE "dining_tables" (
    "id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "kind" "qr_kind" NOT NULL DEFAULT 'TABLE',
    "name" TEXT NOT NULL,
    "area" TEXT NOT NULL DEFAULT '',
    "seats" INTEGER NOT NULL DEFAULT 4,
    "layout_col" INTEGER,
    "layout_row" INTEGER,
    "token" TEXT NOT NULL,
    "token_regenerated_at" TIMESTAMP(3),
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dining_tables_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "qr_links" (
    "id" TEXT NOT NULL,
    "branch_id" TEXT NOT NULL,
    "type" "qr_link_type" NOT NULL,
    "label" TEXT NOT NULL DEFAULT '',
    "wifi_name" TEXT NOT NULL DEFAULT '',
    "wifi_password" TEXT NOT NULL DEFAULT '',
    "url" TEXT NOT NULL DEFAULT '',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "qr_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "dining_tables_token_key" ON "dining_tables"("token");

-- CreateIndex
CREATE INDEX "dining_tables_branch_id_idx" ON "dining_tables"("branch_id");

-- CreateIndex
CREATE INDEX "qr_links_branch_id_idx" ON "qr_links"("branch_id");

-- AddForeignKey
ALTER TABLE "dining_tables" ADD CONSTRAINT "dining_tables_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qr_links" ADD CONSTRAINT "qr_links_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Checks (hand-written)
CREATE UNIQUE INDEX "dining_tables_branch_name_live_key" ON "dining_tables" ("branch_id", lower("name")) WHERE "deleted_at" IS NULL;
ALTER TABLE "dining_tables" ADD CONSTRAINT "dining_tables_name_check" CHECK (length(btrim("name")) BETWEEN 1 AND 40);
ALTER TABLE "dining_tables" ADD CONSTRAINT "dining_tables_seats_check" CHECK ("seats" BETWEEN 0 AND 100);
ALTER TABLE "dining_tables" ADD CONSTRAINT "dining_tables_layout_check" CHECK (("layout_col" IS NULL) = ("layout_row" IS NULL) AND coalesce("layout_col", 0) BETWEEN 0 AND 99 AND coalesce("layout_row", 0) BETWEEN 0 AND 99);
ALTER TABLE "dining_tables" ADD CONSTRAINT "dining_tables_token_check" CHECK ("token" ~ '^[A-Za-z0-9_-]{22,64}$');
