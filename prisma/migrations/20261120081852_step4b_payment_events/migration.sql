-- CreateEnum
CREATE TYPE "callback_result" AS ENUM ('PROCESSED', 'DUPLICATE', 'REJECTED');

-- CreateTable
CREATE TABLE "payment_events" (
    "id" TEXT NOT NULL,
    "payment_id" TEXT,
    "provider" VARCHAR(30) NOT NULL DEFAULT 'BAKONG_KHQR',
    "event_id" VARCHAR(100) NOT NULL,
    "reference" VARCHAR(64) NOT NULL,
    "amount" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "result" "callback_result" NOT NULL,
    "reason" VARCHAR(40) NOT NULL DEFAULT '',
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "payment_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "payment_events_payment_id_idx" ON "payment_events"("payment_id");

-- CreateIndex
CREATE INDEX "payment_events_received_at_idx" ON "payment_events"("received_at");

-- AddForeignKey
ALTER TABLE "payment_events" ADD CONSTRAINT "payment_events_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- Exactly-once callbacks: only one PROCESSED row per provider event (Prisma
-- cannot express a partial unique index). A second delivery of the same event
-- hits this index and is recorded as DUPLICATE instead.
CREATE UNIQUE INDEX "payment_events_processed_uq"
  ON "payment_events" ("provider", "event_id")
  WHERE "result" = 'PROCESSED';
