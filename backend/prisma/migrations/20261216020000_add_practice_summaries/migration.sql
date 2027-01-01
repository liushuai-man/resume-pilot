CREATE TABLE "practice_summaries" (
    "session_id" TEXT PRIMARY KEY REFERENCES "interview_runs"("session_id") ON DELETE CASCADE ON UPDATE CASCADE,
    "user_id" TEXT NOT NULL,
    "goal" TEXT NOT NULL,
    "attempts" JSONB NOT NULL,
    "summary" TEXT NOT NULL,
    "completed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX "practice_summaries_user_id_completed_at_idx" ON "practice_summaries"("user_id", "completed_at");
