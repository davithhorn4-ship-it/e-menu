-- CreateTable
CREATE TABLE "branch_product_overrides" (
    "branch_id" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "price" INTEGER,
    "sold_out" BOOLEAN NOT NULL DEFAULT false,
    "hidden" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "branch_product_overrides_pkey" PRIMARY KEY ("branch_id","product_id")
);

-- CreateIndex
CREATE INDEX "branch_product_overrides_product_id_idx" ON "branch_product_overrides"("product_id");

-- AddForeignKey
ALTER TABLE "branch_product_overrides" ADD CONSTRAINT "branch_product_overrides_branch_id_fkey" FOREIGN KEY ("branch_id") REFERENCES "branches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "branch_product_overrides" ADD CONSTRAINT "branch_product_overrides_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Data rules Prisma cannot express (CHECK constraints). Added by hand.
ALTER TABLE "branch_product_overrides"
  ADD CONSTRAINT "branch_product_overrides_price_check" CHECK ("price" IS NULL OR "price" BETWEEN 0 AND 1000000000);
