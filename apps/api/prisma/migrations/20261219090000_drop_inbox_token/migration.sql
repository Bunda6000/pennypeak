-- Forwarding addresses are gone: remove the per-user secret that made them.
DROP INDEX "users_inbox_token_key";
ALTER TABLE "users" DROP COLUMN "inbox_token";
