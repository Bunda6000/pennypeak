-- Bills in another currency: what the email says and the rate it was converted at. amount_minor is
-- always in the person's own currency.
ALTER TABLE "inbound_emails"
  ADD COLUMN "foreign_currency" TEXT,
  ADD COLUMN "foreign_minor" BIGINT,
  ADD COLUMN "foreign_rate" DECIMAL(20,10),
  ADD COLUMN "foreign_rate_day" DATE;
