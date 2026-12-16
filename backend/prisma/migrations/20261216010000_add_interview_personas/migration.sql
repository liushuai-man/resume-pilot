CREATE TABLE "interview_personas" (
  "id" TEXT PRIMARY KEY,
  "user_id" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "name" TEXT NOT NULL,
  "traits" TEXT NOT NULL,
  "style" TEXT NOT NULL,
  "prompt" TEXT NOT NULL,
  "revision" INTEGER NOT NULL DEFAULT 1,
  "deleted_at" TIMESTAMP(3),
  "updated_at" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "interview_personas_user_id_deleted_at_updated_at_idx"
  ON "interview_personas"("user_id", "deleted_at", "updated_at");
