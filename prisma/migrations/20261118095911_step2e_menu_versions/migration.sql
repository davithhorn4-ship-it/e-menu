-- CreateTable
CREATE TABLE "menu_versions" (
    "id" TEXT NOT NULL,
    "shop_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "snapshot" JSONB NOT NULL,
    "category_count" INTEGER NOT NULL,
    "product_count" INTEGER NOT NULL,
    "published_by_id" TEXT,
    "published_by_name" TEXT NOT NULL DEFAULT '',
    "published_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "menu_versions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "menu_versions_shop_id_version_key" ON "menu_versions"("shop_id", "version");

-- AddForeignKey
ALTER TABLE "menu_versions" ADD CONSTRAINT "menu_versions_shop_id_fkey" FOREIGN KEY ("shop_id") REFERENCES "shops"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "menu_versions" ADD CONSTRAINT "menu_versions_published_by_id_fkey" FOREIGN KEY ("published_by_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Checks (hand-written)
ALTER TABLE "menu_versions" ADD CONSTRAINT "menu_versions_version_check" CHECK ("version" >= 1);
ALTER TABLE "menu_versions" ADD CONSTRAINT "menu_versions_counts_check" CHECK ("category_count" >= 0 AND "product_count" >= 0);
ALTER TABLE "menu_versions" ADD CONSTRAINT "menu_versions_snapshot_check" CHECK (jsonb_typeof("snapshot") = 'object');

-- A published version is frozen: only published_by_id may change (set to NULL when that account is deleted).
CREATE FUNCTION "menu_versions_frozen"() RETURNS trigger AS $$
BEGIN
  IF NEW."shop_id" <> OLD."shop_id" OR NEW."version" <> OLD."version" OR NEW."snapshot" <> OLD."snapshot"
     OR NEW."category_count" <> OLD."category_count" OR NEW."product_count" <> OLD."product_count"
     OR NEW."published_by_name" <> OLD."published_by_name" OR NEW."published_at" <> OLD."published_at" THEN
    RAISE EXCEPTION 'menu_versions rows are frozen';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "menu_versions_frozen" BEFORE UPDATE ON "menu_versions"
  FOR EACH ROW EXECUTE FUNCTION "menu_versions_frozen"();
