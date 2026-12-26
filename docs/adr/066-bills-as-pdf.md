# ADR-066: Read bills that arrive as a PDF

Status: accepted

## Context

Many companies send the bill as a PDF, with an email that says only "your invoice is attached". Those
emails were dropped or shown without an amount.

## Decision

1. **Only when needed.** A PDF is downloaded only when the email itself does not say how much and by
   when. What the email says wins; the PDF fills in the rest. Several PDFs that are bills of their own
   become separate items.
2. **All three ways in:** forwarded mail (Resend), Gmail and Outlook. From a connected mailbox, which
   holds all of a person's mail, a PDF is opened only when the email or the file name looks like a bill.
3. **Text, not pictures.** `unpdf` (pdf.js for servers) gives the pieces of text and their place on the
   page; `pdfPageLines` (shared) puts them in lines and gives each label the value printed below it.
   The bill scanner on the phone uses the same step.
4. **A bill we cannot read is still shown** (a scan, a password, a broken file), without an amount, so
   that it is not missed. The person can pick the bill it belongs to.
5. **Limits:** the first 3 PDFs, 5 MB each, the first 5 pages, about 8 seconds each. The file is read
   in memory and never stored or logged.
6. **German and French** labels, months and "1 234,50" amounts are understood, in emails as well.
7. An email without a bill number is not filed twice within a day.

## Consequences

- Scanned PDFs are not read on the server; the person can scan them in the app, which can.
- Layouts we have not seen can be read wrongly. The person confirms each one unless they chose to
  trust the sender.
- Not part of device mode, which receives no email (ADR-060).
