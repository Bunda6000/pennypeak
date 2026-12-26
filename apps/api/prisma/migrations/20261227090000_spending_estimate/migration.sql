-- One rough number for what was spent since the start of the month (ADR-073).
ALTER TYPE "transaction_kind" ADD VALUE IF NOT EXISTS 'estimate';
