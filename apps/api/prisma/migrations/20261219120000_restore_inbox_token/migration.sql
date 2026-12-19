-- Forwarding is back as the free way for Gmail users (see 20261219090000_drop_inbox_token).
ALTER TABLE "users" ADD COLUMN "inbox_token" TEXT;
CREATE UNIQUE INDEX "users_inbox_token_key" ON "users"("inbox_token");
