-- A monthly limit for an everyday category (ADR-075).
CREATE TABLE "category_limits" (
    "user_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "limit_minor" BIGINT NOT NULL,
    -- The last month ("YYYY-MM") a warning was sent for, so there is one a month at most.
    "warned_month" TEXT,

    CONSTRAINT "category_limits_pkey" PRIMARY KEY ("user_id", "category_id")
);

ALTER TABLE "category_limits" ADD CONSTRAINT "category_limits_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "category_limits" ADD CONSTRAINT "category_limits_category_id_user_id_fkey"
  FOREIGN KEY ("category_id", "user_id") REFERENCES "categories"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "users" ADD COLUMN "push_limits" BOOLEAN NOT NULL DEFAULT true;

-- Block Supabase's public data API (see 20261107230000_enable_rls).
ALTER TABLE "category_limits" ENABLE ROW LEVEL SECURITY;
