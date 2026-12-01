-- Sundays are work-free by default; a row with working = true marks one as a working day.
ALTER TABLE "WorkFreeDay" ADD COLUMN "working" BOOLEAN NOT NULL DEFAULT false;
