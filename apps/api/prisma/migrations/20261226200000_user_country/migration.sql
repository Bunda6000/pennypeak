-- Where the person lives (ISO 3166-1 alpha-2); empty until they say. Helps to read dates and currency
-- signs on new bills.
ALTER TABLE "users" ADD COLUMN "country" CHAR(2);

-- The two days a bill's "01/08/2027" could be, and what the bill is for (electricity, water, ...).
ALTER TABLE "inbound_emails"
  ADD COLUMN "day_options" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  ADD COLUMN "bill_type" TEXT;
