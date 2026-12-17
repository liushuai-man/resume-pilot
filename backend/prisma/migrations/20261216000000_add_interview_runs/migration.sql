CREATE TABLE "interview_runs" (
    "session_id" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "start_key" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "phase" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "result_id" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "interview_runs_pkey" PRIMARY KEY ("session_id"),
    CONSTRAINT "interview_runs_session_id_fkey" FOREIGN KEY ("session_id") REFERENCES "chat_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "interview_runs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
    CONSTRAINT "interview_runs_result_id_fkey" FOREIGN KEY ("result_id") REFERENCES "interview_results"("id") ON DELETE SET NULL ON UPDATE CASCADE
);
CREATE UNIQUE INDEX "interview_runs_result_id_key" ON "interview_runs"("result_id");
CREATE UNIQUE INDEX "interview_runs_user_id_start_key_key" ON "interview_runs"("user_id", "start_key");
CREATE INDEX "interview_runs_user_id_phase_updated_at_idx" ON "interview_runs"("user_id", "phase", "updated_at");
