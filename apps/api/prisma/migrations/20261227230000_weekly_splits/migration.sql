-- Sorting a week into categories, and one notification a month per category (ADR-076).
ALTER TABLE "weekly_checks" ADD COLUMN "sort_kept" BOOLEAN;

CREATE TABLE "weekly_splits" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "weekly_check_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "amount_minor" BIGINT NOT NULL,
    "known_minor" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "weekly_splits_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "weekly_splits_weekly_check_id_idx" ON "weekly_splits"("weekly_check_id");
ALTER TABLE "weekly_splits" ADD CONSTRAINT "weekly_splits_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "weekly_splits" ADD CONSTRAINT "weekly_splits_weekly_check_id_fkey"
  FOREIGN KEY ("weekly_check_id") REFERENCES "weekly_checks"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "weekly_splits" ADD CONSTRAINT "weekly_splits_category_id_user_id_fkey"
  FOREIGN KEY ("category_id", "user_id") REFERENCES "categories"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

CREATE TABLE "category_notices" (
    "user_id" UUID NOT NULL,
    "category_id" UUID NOT NULL,
    "month" TEXT NOT NULL,

    CONSTRAINT "category_notices_pkey" PRIMARY KEY ("user_id", "category_id")
);
ALTER TABLE "category_notices" ADD CONSTRAINT "category_notices_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "category_notices" ADD CONSTRAINT "category_notices_category_id_user_id_fkey"
  FOREIGN KEY ("category_id", "user_id") REFERENCES "categories"("id", "user_id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Weeks that were given a category by hand before keep it.
INSERT INTO "weekly_splits" ("id", "user_id", "weekly_check_id", "category_id", "amount_minor")
SELECT gen_random_uuid(), w."user_id", w."id", t."category_id", SUM(t."amount_minor")
FROM "weekly_checks" w
JOIN "transactions" t ON t."user_id" = w."user_id" AND t."kind" = 'weekly'
  AND t."occurred_on" > w."from_day" AND t."occurred_on" <= w."day"
JOIN "categories" c ON c."id" = t."category_id" AND c."name" <> 'Not sorted yet'
WHERE w."out_minor" IS NOT NULL
GROUP BY w."user_id", w."id", t."category_id";
UPDATE "weekly_checks" SET "sort_kept" = false
WHERE "id" IN (SELECT "weekly_check_id" FROM "weekly_splits");

-- Block Supabase's public data API (see 20261107230000_enable_rls).
ALTER TABLE "weekly_splits" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "category_notices" ENABLE ROW LEVEL SECURITY;
