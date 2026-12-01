-- History of every SMS/email sent to customers, drivers, packers and staff.
CREATE TABLE "MessageLog" (
    "id" TEXT NOT NULL,
    "channel" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "recipientType" TEXT NOT NULL,
    "customerId" TEXT,
    "driverId" TEXT,
    "packerId" TEXT,
    "staffId" TEXT,
    "recipientName" TEXT NOT NULL,
    "to" TEXT NOT NULL,
    "subject" TEXT,
    "body" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "error" TEXT,
    "sentById" TEXT,
    "retriedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MessageLog_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "MessageLog_customerId_createdAt_idx" ON "MessageLog"("customerId", "createdAt");
CREATE INDEX "MessageLog_driverId_createdAt_idx" ON "MessageLog"("driverId", "createdAt");
CREATE INDEX "MessageLog_packerId_createdAt_idx" ON "MessageLog"("packerId", "createdAt");
CREATE INDEX "MessageLog_staffId_createdAt_idx" ON "MessageLog"("staffId", "createdAt");
CREATE INDEX "MessageLog_createdAt_idx" ON "MessageLog"("createdAt");

ALTER TABLE "MessageLog" ADD CONSTRAINT "MessageLog_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MessageLog" ADD CONSTRAINT "MessageLog_driverId_fkey" FOREIGN KEY ("driverId") REFERENCES "Driver"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MessageLog" ADD CONSTRAINT "MessageLog_packerId_fkey" FOREIGN KEY ("packerId") REFERENCES "Packer"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MessageLog" ADD CONSTRAINT "MessageLog_staffId_fkey" FOREIGN KEY ("staffId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "MessageLog" ADD CONSTRAINT "MessageLog_sentById_fkey" FOREIGN KEY ("sentById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
