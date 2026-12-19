-- A mailbox the person connected so PennyPeak can read bill emails. Only a refresh token is kept,
-- encrypted by the API (AES-256-GCM); never the emails themselves.
CREATE TABLE "mailbox_connections" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "provider" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "refresh_token_enc" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'active',
    "synced_until" TIMESTAMP(3) NOT NULL,
    "last_synced_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "mailbox_connections_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "mailbox_connections_user_id_key" ON "mailbox_connections"("user_id");

ALTER TABLE "mailbox_connections" ADD CONSTRAINT "mailbox_connections_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Block Supabase's public data API (see 20261107230000_enable_rls).
ALTER TABLE "mailbox_connections" ENABLE ROW LEVEL SECURITY;
