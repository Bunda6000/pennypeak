-- How often the AI helped with an unclear receipt, per person and day (the daily limit).
CREATE TABLE IF NOT EXISTS "ai_usage" (
    "user_id" UUID NOT NULL,
    "day" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "count" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ai_usage_pkey" PRIMARY KEY ("user_id","day","kind")
);

ALTER TABLE "ai_usage" DROP CONSTRAINT IF EXISTS "ai_usage_user_id_fkey";
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Block Supabase's public data API (see 20261107230000_enable_rls).
ALTER TABLE "ai_usage" ENABLE ROW LEVEL SECURITY;
