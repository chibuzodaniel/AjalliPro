-- Advance payments into a customer's or driver's wallet.
CREATE TABLE "WalletDeposit" (
    "id" TEXT NOT NULL,
    "customerId" TEXT,
    "driverId" TEXT,
    "amount" INTEGER NOT NULL,
    "note" TEXT,
    "bankAccountId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WalletDeposit_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "WalletDeposit_customerId_idx" ON "WalletDeposit"("customerId");
CREATE INDEX "WalletDeposit_driverId_idx" ON "WalletDeposit"("driverId");
CREATE INDEX "WalletDeposit_bankAccountId_idx" ON "WalletDeposit"("bankAccountId");

ALTER TABLE "WalletDeposit" ADD CONSTRAINT "WalletDeposit_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WalletDeposit" ADD CONSTRAINT "WalletDeposit_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WalletDeposit" ADD CONSTRAINT "WalletDeposit_bankAccountId_fkey" FOREIGN KEY ("bankAccountId") REFERENCES "BankAccount"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "WalletDeposit" ADD CONSTRAINT "WalletDeposit_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
