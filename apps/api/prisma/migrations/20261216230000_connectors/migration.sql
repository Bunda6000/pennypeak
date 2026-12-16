-- Apps that connect to PennyPeak with read-only access, e.g. Claude and ChatGPT (ADR-062).
CREATE TABLE "connector_grants" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "client_id" TEXT NOT NULL,
    "client_name" TEXT NOT NULL,
    "access_hash" TEXT NOT NULL,
    "access_expires_at" TIMESTAMP(3) NOT NULL,
    "refresh_hash" TEXT NOT NULL,
    "refresh_expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_used_at" TIMESTAMP(3),
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "connector_grants_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "connector_codes" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "client_id" TEXT NOT NULL,
    "client_name" TEXT NOT NULL,
    "code_hash" TEXT NOT NULL,
    "redirect_uri" TEXT NOT NULL,
    "code_challenge" TEXT NOT NULL,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "used_at" TIMESTAMP(3),

    CONSTRAINT "connector_codes_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "connector_grants_access_hash_key" ON "connector_grants"("access_hash");
CREATE UNIQUE INDEX "connector_grants_refresh_hash_key" ON "connector_grants"("refresh_hash");
CREATE INDEX "connector_grants_user_id_idx" ON "connector_grants"("user_id");
CREATE UNIQUE INDEX "connector_codes_code_hash_key" ON "connector_codes"("code_hash");

ALTER TABLE "connector_grants" ADD CONSTRAINT "connector_grants_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "connector_codes" ADD CONSTRAINT "connector_codes_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Block Supabase's public data API (see 20261107230000_enable_rls).
ALTER TABLE "connector_grants" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "connector_codes" ENABLE ROW LEVEL SECURITY;
