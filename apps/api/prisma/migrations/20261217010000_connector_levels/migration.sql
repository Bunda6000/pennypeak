-- What a connected app may do (ADR-062): read, write (read and add) or full (also edit and delete).
ALTER TABLE "connector_grants" ADD COLUMN "scope" TEXT NOT NULL DEFAULT 'read';
ALTER TABLE "connector_codes" ADD COLUMN "scope" TEXT NOT NULL DEFAULT 'read';

-- Things an app deleted, kept for 30 days so the person can put them back.
CREATE TABLE "connector_trash" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "deleted_by" TEXT NOT NULL,
    "deleted_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "connector_trash_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "connector_trash_user_id_deleted_at_idx" ON "connector_trash"("user_id", "deleted_at");

ALTER TABLE "connector_trash" ADD CONSTRAINT "connector_trash_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Block Supabase's public data API (see 20261107230000_enable_rls).
ALTER TABLE "connector_trash" ENABLE ROW LEVEL SECURITY;
