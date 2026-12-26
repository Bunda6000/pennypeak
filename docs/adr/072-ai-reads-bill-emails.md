# ADR-072: AI reads the bill emails PennyPeak cannot

Status: accepted (26 December 2026). Builds on ADR-057, ADR-065, ADR-066 and ADR-071.

## Context

Emails in languages the reader does not know (Italian, Polish, Turkish, Japanese and others) were
shown for review, but the person had to type everything.

## Decision

- **Opt-in.** The card offers "Read it with AI". The first time a sheet says what is sent and to
  whom; `users.ai_email_bills_at` keeps when the person agreed. Off again in Settings.
- **Only what we cannot read.** Forwarded emails whose kind or amount was not read. Pasted mail and
  connected mailboxes are never sent.
- **Less data.** Links, email addresses, IBANs, card numbers and runs of 8 or more digits are taken
  out; the text is cut at 8,000 characters.
- **Checked answers.** An amount, date or number that is not written in the email is refused.
  "01/08/2027" is read by our own rules (ADR-071). Nothing AI read is ever applied without the
  person, also from trusted senders; the amount and date can be corrected.
- **The text is still not kept.** Only the email service's id is, so the email can be fetched again
  for 29 days when the person asks later. The id also stops an email that is delivered twice.
- **Limits.** 10 emails a day per person (UTC day), counted before asking and given back when the
  provider fails. All AI features together stop at a monthly cap (`ai_spend`): $10, or
  `AI_MONTHLY_CAP_USD`. Prices in `ai-budget.ts` are those of Claude Haiku 5.5; change them with the
  model.

## Consequences

- Names and addresses in the text are not removed; the consent and the privacy policy say so.
- Scanned PDFs without text are still typed in by hand.
- An email with several bills that cannot be read is not offered to AI.
- The cap can be passed by the few requests that run at the same moment.
