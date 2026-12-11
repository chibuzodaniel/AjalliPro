-- Weekly "download the summary" alert, sent once Saturday's record is approved.
CREATE TABLE "WeeklySummaryAlert" (
    "id" TEXT NOT NULL,
    "weekEnd" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WeeklySummaryAlert_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WeeklySummaryAlert_weekEnd_key" ON "WeeklySummaryAlert"("weekEnd");
CREATE INDEX "WeeklySummaryAlert_createdAt_idx" ON "WeeklySummaryAlert"("createdAt");
