-- Manual expenses: not tied to a daily record, carry their own date and who added them.
ALTER TABLE "ExpenseItem" ALTER COLUMN "dailyRecordId" DROP NOT NULL;
ALTER TABLE "ExpenseItem" ADD COLUMN "date" TEXT;
ALTER TABLE "ExpenseItem" ADD COLUMN "createdById" TEXT;
ALTER TABLE "ExpenseItem" ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP;
CREATE INDEX "ExpenseItem_date_idx" ON "ExpenseItem"("date");
ALTER TABLE "ExpenseItem" ADD CONSTRAINT "ExpenseItem_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
