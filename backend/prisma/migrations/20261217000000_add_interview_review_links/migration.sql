CREATE TABLE "interview_review_links" (
  "result_id" TEXT PRIMARY KEY REFERENCES "interview_results"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "chat_session_id" TEXT NOT NULL UNIQUE REFERENCES "chat_sessions"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "user_id" TEXT NOT NULL
);
