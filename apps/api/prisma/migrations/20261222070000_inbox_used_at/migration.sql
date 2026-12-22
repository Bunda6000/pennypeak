-- When the first bill arrived at the person's current forwarding address; empty until then.
ALTER TABLE "users" ADD COLUMN "inbox_used_at" TIMESTAMP(3);
