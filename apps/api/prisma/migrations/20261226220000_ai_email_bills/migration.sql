-- When the person agreed that AI may read the bill emails PennyPeak cannot read; empty = no.
ALTER TABLE "users" ADD COLUMN "ai_email_bills_at" TIMESTAMP(3);

ALTER TABLE "inbound_emails"
  -- The email service's id, to fetch the email again when the person asks AI to read it.
  ADD COLUMN "source_id" TEXT,
  -- PennyPeak could not read it by itself.
  ADD COLUMN "unread" BOOLEAN NOT NULL DEFAULT false,
  -- What AI made of it: "read" or "nothing"; empty when it was not asked.
  ADD COLUMN "ai" TEXT;

CREATE INDEX "inbound_emails_user_id_source_id_idx" ON "inbound_emails"("user_id", "source_id");

-- What the AI provider was paid per month, in millionths of a dollar, for the monthly cap.
CREATE TABLE "ai_spend" (
    "month" TEXT NOT NULL,
    "micro_usd" BIGINT NOT NULL DEFAULT 0,

    CONSTRAINT "ai_spend_pkey" PRIMARY KEY ("month")
);

-- Block Supabase's public data API (see 20261107230000_enable_rls).
ALTER TABLE "ai_spend" ENABLE ROW LEVEL SECURITY;
