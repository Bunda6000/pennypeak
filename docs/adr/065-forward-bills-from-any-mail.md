# ADR-065: Forward bills from any email provider

Status: accepted

## Context

Connecting a mailbox works for Outlook and Gmail only, needs each provider's approval, and for Gmail a
yearly paid assessment before it can be offered to everyone. People use many other providers. The
server could already take bills sent to a personal address, but no screen showed that address and no
service received the mail.

## Decision

1. **Forwarding is the main way in.** The Review inbox shows the person's own address with a Copy
   button and short steps for Gmail, Outlook, iCloud, Yahoo and others. Outlook and Gmail
   connections come second. Signing in to other mailboxes with a password (IMAP) is not offered: we
   would have to store passwords that open all of a person's mail.
2. **Only bills, not the whole mailbox.** The steps use a rule per company that bills the person.
   Yahoo sells automatic forwarding, so there it is one email at a time.
3. **Resend receives the mail** (`POST /inbound/resend`). Its signature is checked over the exact
   bytes, calls older than five minutes are refused, and the text is fetched with the API key. The
   bills address is looked for in `received_for` first, because forwarded mail keeps the person's own
   address in `to`. `POST /inbound/email` stays for any other service.
4. **Confirming the address.** Providers send a code or link before they forward. It is shown on the
   screen, apart from the bills. A link is offered only over https and on the sender's own site, and
   the app never opens it by itself. The first bill that arrives clears it.
5. **Forwarded by hand.** The company inside the email is taken as the sender, not the person, so
   matching and trusted senders work.
6. **A new address** replaces the old one at once, for when it leaks.
7. **Hidden until it works.** The address is shown only when `INBOX_EMAIL_DOMAIN` and the receiving
   keys are set. It is never shown in device mode, which has no server (ADR-060).

## Settings (pennypeak-api)

`INBOX_EMAIL_DOMAIN` (for example `bills.mijakforge.com`), `RESEND_API_KEY` (full access: a sending
key cannot read received mail) and `RESEND_WEBHOOK_SECRET`.

## Consequences

- Resend keeps received mail for 30 days; the privacy policy says so. We keep only what was read.
- Resend's free plan counts received mail: 100 a day and 3,000 a month for the whole app.
- Attachments are not read, so a bill that is only a PDF is not recognised yet.
- The provider steps name menus we do not control and can go out of date.
