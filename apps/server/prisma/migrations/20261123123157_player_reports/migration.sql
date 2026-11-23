-- CreateTable
CREATE TABLE "Report" (
    "id" TEXT NOT NULL,
    "kind" VARCHAR(16) NOT NULL,
    "message" VARCHAR(1000) NOT NULL,
    "reporterId" TEXT,
    "suspect" VARCHAR(24),
    "roomId" VARCHAR(32),
    "context" JSONB,
    "status" VARCHAR(16) NOT NULL DEFAULT 'open',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Report_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "Report_createdAt_idx" ON "Report"("createdAt");

-- CreateIndex
CREATE INDEX "Report_kind_status_idx" ON "Report"("kind", "status");

-- CreateIndex
CREATE INDEX "Report_reporterId_createdAt_idx" ON "Report"("reporterId", "createdAt");

-- AddForeignKey
ALTER TABLE "Report" ADD CONSTRAINT "Report_reporterId_fkey" FOREIGN KEY ("reporterId") REFERENCES "Player"("id") ON DELETE SET NULL ON UPDATE CASCADE;
