-- Cash payments: what stayed in the drawer in dollars and in riel. Nullable, so older payments stay as they are.
ALTER TABLE "payments" ADD COLUMN "cash_usd" INTEGER,
ADD COLUMN "cash_khr" INTEGER;
