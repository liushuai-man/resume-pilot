CREATE TABLE "job_tasks" (
  "id" TEXT PRIMARY KEY,
  "user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "kind" TEXT NOT NULL CHECK ("kind" IN ('ocr', 'profile', 'match')),
  "job_id" TEXT,
  "profile_id" TEXT,
  "resume_id" TEXT,
  "status" TEXT NOT NULL DEFAULT 'queued' CHECK ("status" IN ('queued', 'running', 'completed', 'failed')),
  "active_key" TEXT UNIQUE,
  "images" BYTEA[] DEFAULT ARRAY[]::BYTEA[],
  "draft" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "job_tasks_user_id_created_at_idx" ON "job_tasks"("user_id", "created_at");
CREATE INDEX "job_tasks_status_created_at_idx" ON "job_tasks"("status", "created_at");
