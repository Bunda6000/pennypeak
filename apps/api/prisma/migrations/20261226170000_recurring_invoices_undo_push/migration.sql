-- One entry per company, undo of automatic bills, and a choice of notifications (ADR-070).
ALTER TABLE "users"
  ADD COLUMN "push_new_bills" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "push_due_soon" BOOLEAN NOT NULL DEFAULT true,
  ADD COLUMN "push_coach_notes" BOOLEAN NOT NULL DEFAULT true;

ALTER TABLE "inbound_emails"
  ADD COLUMN "auto_applied_at" TIMESTAMP(3),
  ADD COLUMN "undo" JSONB;

ALTER TABLE "obligations" ADD COLUMN "from_invoices" BOOLEAN NOT NULL DEFAULT false;

-- Bills made from an invoice before this change were all entered for one month.
UPDATE "obligations" o SET "from_invoices" = true
FROM "inbound_emails" e
WHERE e."obligation_id" = o."id" AND e."user_id" = o."user_id"
  AND e."status" = 'applied' AND e."kind" = 'invoice'
  AND o."kind" = 'bill' AND o."recurrence" = 'monthly' AND o."start_month" = o."end_month";

-- Those of companies that bill every month go on, so the next invoice continues them.
UPDATE "obligations" SET "end_month" = NULL
WHERE "from_invoices" AND "archived_at" IS NULL AND "id" IN (
  SELECT DISTINCT ON (e."user_id", e."from_address") e."obligation_id"
  FROM "inbound_emails" e
  WHERE e."obligation_id" IS NOT NULL AND e."status" = 'applied' AND e."kind" = 'invoice'
    AND (e."sender" IN ('vodovod', 'telekom') OR e."from_address" ~ '[@.](evn|evnservice)[.]mk$')
  ORDER BY e."user_id", e."from_address", e."received_at" DESC
);
