-- CreateTable
CREATE TABLE "products" (
    "id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "category_id" TEXT NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "name_km" VARCHAR(120) NOT NULL DEFAULT '',
    "description" VARCHAR(1000) NOT NULL DEFAULT '',
    "description_km" VARCHAR(1000) NOT NULL DEFAULT '',
    "image_url" VARCHAR(500),
    "base_price" INTEGER NOT NULL DEFAULT 0,
    "allergens" VARCHAR(300) NOT NULL DEFAULT '',
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "deleted_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_variants" (
    "id" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "name_km" VARCHAR(80) NOT NULL DEFAULT '',
    "price" INTEGER NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "product_variants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "modifier_groups" (
    "id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "name_km" VARCHAR(80) NOT NULL DEFAULT '',
    "required" BOOLEAN NOT NULL DEFAULT false,
    "min_select" INTEGER NOT NULL DEFAULT 0,
    "max_select" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "modifier_groups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "modifier_options" (
    "id" TEXT NOT NULL,
    "group_id" TEXT NOT NULL,
    "name" VARCHAR(80) NOT NULL,
    "name_km" VARCHAR(80) NOT NULL DEFAULT '',
    "price_delta" INTEGER NOT NULL DEFAULT 0,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "modifier_options_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "product_modifier_groups" (
    "product_id" TEXT NOT NULL,
    "group_id" TEXT NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "product_modifier_groups_pkey" PRIMARY KEY ("product_id","group_id")
);

-- CreateIndex
CREATE INDEX "products_shop_id_category_id_sort_order_idx" ON "products"("shop_id", "category_id", "sort_order");

-- CreateIndex
CREATE INDEX "products_shop_id_is_active_idx" ON "products"("shop_id", "is_active");

-- CreateIndex
CREATE INDEX "product_variants_product_id_sort_order_idx" ON "product_variants"("product_id", "sort_order");

-- CreateIndex
CREATE UNIQUE INDEX "modifier_groups_shop_id_name_key" ON "modifier_groups"("shop_id", "name");

-- CreateIndex
CREATE INDEX "modifier_options_group_id_sort_order_idx" ON "modifier_options"("group_id", "sort_order");

-- CreateIndex
CREATE INDEX "product_modifier_groups_group_id_idx" ON "product_modifier_groups"("group_id");

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "products" ADD CONSTRAINT "products_category_id_fkey" FOREIGN KEY ("category_id") REFERENCES "categories"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_variants" ADD CONSTRAINT "product_variants_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "modifier_groups" ADD CONSTRAINT "modifier_groups_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "modifier_options" ADD CONSTRAINT "modifier_options_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "modifier_groups"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_modifier_groups" ADD CONSTRAINT "product_modifier_groups_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "product_modifier_groups" ADD CONSTRAINT "product_modifier_groups_group_id_fkey" FOREIGN KEY ("group_id") REFERENCES "modifier_groups"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Data rules Prisma cannot express (CHECK constraints). Added by hand; Prisma
-- does not manage CHECK constraints, so later `migrate dev` runs keep them.
-- Money is integer minor units (USD cents / KHR riel), up to 1,000,000,000.
ALTER TABLE "products"
  ADD CONSTRAINT "products_name_check" CHECK (length(btrim("name")) > 0),
  ADD CONSTRAINT "products_base_price_check" CHECK ("base_price" BETWEEN 0 AND 1000000000),
  ADD CONSTRAINT "products_sort_order_check" CHECK ("sort_order" >= 0);

ALTER TABLE "product_variants"
  ADD CONSTRAINT "product_variants_name_check" CHECK (length(btrim("name")) > 0),
  ADD CONSTRAINT "product_variants_price_check" CHECK ("price" BETWEEN 0 AND 1000000000);

-- required = at least one pick; min never above max.
ALTER TABLE "modifier_groups"
  ADD CONSTRAINT "modifier_groups_name_check" CHECK (length(btrim("name")) > 0),
  ADD CONSTRAINT "modifier_groups_select_check" CHECK (
    "min_select" >= 0 AND "max_select" >= 1 AND "max_select" <= 50
    AND "min_select" <= "max_select"
    AND ("required" = ("min_select" >= 1))
  );

-- A choice may lower the price a little (e.g. "no egg" -$0.25) but never below -$10 / -40,000៛.
ALTER TABLE "modifier_options"
  ADD CONSTRAINT "modifier_options_name_check" CHECK (length(btrim("name")) > 0),
  ADD CONSTRAINT "modifier_options_price_delta_check" CHECK ("price_delta" BETWEEN -1000000 AND 1000000000);
