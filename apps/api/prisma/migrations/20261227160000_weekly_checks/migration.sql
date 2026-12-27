-- Weekly balance check instead of logging expenses (ADR-074).
ALTER TYPE "transaction_kind" ADD VALUE IF NOT EXISTS 'weekly';

ALTER TABLE "users"
  ADD COLUMN "push_weekly" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "goals_in_account" BOOLEAN;

CREATE TABLE "weekly_checks" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "day" DATE NOT NULL,
    "taken_at" TIMESTAMP(3) NOT NULL,
    "balance_minor" BIGINT NOT NULL,
    "from_day" DATE,
    "from_at" TIMESTAMP(3),
    "opening_minor" BIGINT NOT NULL DEFAULT 0,
    "income_minor" BIGINT NOT NULL DEFAULT 0,
    "other_minor" BIGINT NOT NULL DEFAULT 0,
    "goals_minor" BIGINT NOT NULL DEFAULT 0,
    "carry_minor" BIGINT NOT NULL DEFAULT 0,
    "out_minor" BIGINT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "weekly_checks_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "weekly_checks_user_id_day_key" ON "weekly_checks"("user_id", "day");

ALTER TABLE "weekly_checks" ADD CONSTRAINT "weekly_checks_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Block Supabase's public data API (see 20261107230000_enable_rls).
ALTER TABLE "weekly_checks" ENABLE ROW LEVEL SECURITY;
