# ADR-062: Connect PennyPeak to Claude and ChatGPT

Status: accepted. Built: backend, Settings > Connect screens (Claude link, ChatGPT steps), the Allow page at /connect/authorize, and three access levels with a Trash. Design approved.

## Context

People want to ask Claude or ChatGPT about their own money ("how much did I spend on food?",
"when will I reach my goal?") without leaving the chat. Both support custom connectors that
speak MCP (Model Context Protocol) over HTTPS and sign the person in with OAuth.

## Decision

1. **Cloud accounts only.** Device-only mode has no server, so the connect screen is hidden
   there with one line of explanation (ADR-060).
2. **The person chooses the access level on the Allow page**, one of three, read only by default:
   - **Read only** (`read`): reads everything, changes nothing.
   - **Read and add** (`write`): also adds expenses and income and marks bills paid. No edit, no delete.
   - **Full access** (`full`): also adds, edits and deletes expenses, income and goals, and changes
     bills (enter the invoice, undo a payment). Never the account, email or password. An obligation
     itself cannot be deleted, and an expense that paid a bill cannot be deleted (undo the payment).
     The level is stored on the code and the grant and kept on refresh. It cannot be raised later:
     the person disconnects and connects again. Existing connections stay read only. The server
     checks the level on every call, so a tool above the level is refused even if the app asks for it
     by name; `tools/list` shows only the tools the level allows.
3. **One remote MCP server inside the existing API** (`apps/api/src/mcp`, route `/api/v1/mcp`,
   Streamable HTTP, stateless). It reuses the real services, so the numbers match the app
   (ADR-008, ADR-039). No second copy of the money maths.
4. **Tools (amounts as in the app's currency, ADR-038).** Read: `get_summary(month)`,
   `list_transactions(from, to, category, limit)`, `get_spending_by_category(month)`,
   `list_goals`, `get_forecast(months)`, `get_health_score`, `list_bills`, `get_savings_ideas`,
   `list_categories`. Each read tool has a hard row limit and returns only what the question needs.
   Write: `add_expense`, `add_income`, `mark_bill_paid`. Full: `update_expense`, `update_income`,
   `update_goal`, `update_bill`, `undo_bill_payment`, `delete_expense`, `delete_income`,
   `delete_goal`. Writes use the same shared validation as the app. Updates return what the item was
   before, so a chat can change it back. Entries an app adds are labelled "Added by <app>" (in the
   note of an expense, after the name of an income).
5. **Sign-in: OAuth 2.1 authorization code + PKCE**, with the metadata and dynamic client
   registration endpoints that Claude and ChatGPT expect. The person signs in on a PennyPeak
   consent page (`/connect/authorize`, a web screen) that says which app asks and what it can see,
   then taps Allow. Metadata is served at `/.well-known/oauth-*` through web rewrites.
   **Apps are not stored.** A client id is a signed note (HMAC with a key derived from
   `JWT_SECRET`) of the app's name and return addresses, so strangers cannot fill a table, and
   only https or localhost return addresses are accepted.
6. **Tokens.** Connector access tokens are a separate kind from web sessions (ADR-004): scope
   `read`, `write` or `full`, 1 hour, with a rotating refresh token. Only hashes are stored. Table
   `connector_grants` (user, app, hashes, created, last used, revoked) and `connector_codes`
   (single use, 5 minutes). Both belong to a user and are deleted with them (ADR-006, ADR-040).
   Settings: `CONNECTOR_PUBLIC_URL` (default: the web address) is the address apps are told to use.
7. **Control.** Settings > Connect lists connected apps with their level, last use and a Disconnect
   button (revokes at once). **Trash:** a delete by an app first copies the row to `connector_trash`
   (expenses, income, goals with their saved amounts), kept 30 days and purged by the nightly job.
   Settings > Connect lists it with Restore. A failed delete removes the copy again. "Log out everywhere" and account deletion also revoke grants (ADR-030,
   ADR-040).
8. **Safety.** Rate limit per grant (ADR-037); user isolation unchanged (ADR-006, row-level
   security); every call logged without amounts. Privacy policy gets a paragraph: the chat
   provider receives whatever the person asks about, under its own terms.

## Risks

- Data leaves PennyPeak for the chat provider once the person asks. Mitigated by the default read
  only level, small result limits, explicit consent and one-tap disconnect.
- Prompt injection through merchant names or notes inside tool results. With write or full access
  an injected instruction could add or change data. Mitigated by the read-only default, a clear
  warning on full access, labels on what apps add, before-values on edits, and the 30-day Trash.
  Account, email and password are out of reach at every level.
- OAuth is the largest piece of work (about 60% of the effort).

## Plan

1. ADR and screen design approved.
2. OAuth endpoints, `connector_grants`, consent page, tests.
3. MCP server with the read tools, tests against the real services.
4. Settings > Connect screen, privacy policy text, Play Store data-safety update.
5. Test with Claude and ChatGPT on the deployed API.
