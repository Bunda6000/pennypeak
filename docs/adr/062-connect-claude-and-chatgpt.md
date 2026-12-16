# ADR-062: Connect PennyPeak to Claude and ChatGPT (read-only)

Status: accepted. Built: backend, Settings > Connect screens (Claude link, ChatGPT steps) and the Allow page at /connect/authorize. Design approved.

## Context

People want to ask Claude or ChatGPT about their own money ("how much did I spend on food?",
"when will I reach my goal?") without leaving the chat. Both support custom connectors that
speak MCP (Model Context Protocol) over HTTPS and sign the person in with OAuth.

## Decision

1. **Cloud accounts only.** Device-only mode has no server, so the connect screen is hidden
   there with one line of explanation (ADR-060).
2. **Read-only first.** The connector can read, never change. Writing (add entries) is a later
   ADR with a confirm step and undo.
3. **One remote MCP server inside the existing API** (`apps/api/src/mcp`, route `/api/v1/mcp`,
   Streamable HTTP, stateless). It reuses the real services, so the numbers match the app
   (ADR-008, ADR-039). No second copy of the money maths.
4. **Tools (all read-only, amounts as in the app's currency, ADR-038):** `get_summary(month)`,
   `list_transactions(from, to, category, limit)`, `get_spending_by_category(month)`,
   `list_goals`, `get_forecast(months)`, `get_health_score`, `list_bills`, `get_savings_ideas`.
   Each tool has a hard row limit and returns only what the question needs.
5. **Sign-in: OAuth 2.1 authorization code + PKCE**, with the metadata and dynamic client
   registration endpoints that Claude and ChatGPT expect. The person signs in on a PennyPeak
   consent page (`/connect/authorize`, a web screen) that says which app asks and what it can see,
   then taps Allow. Metadata is served at `/.well-known/oauth-*` through web rewrites.
   **Apps are not stored.** A client id is a signed note (HMAC with a key derived from
   `JWT_SECRET`) of the app's name and return addresses, so strangers cannot fill a table, and
   only https or localhost return addresses are accepted.
6. **Tokens.** Connector access tokens are a separate kind from web sessions (ADR-004): scope
   `read`, 1 hour, with a rotating refresh token. Only hashes are stored. Table
   `connector_grants` (user, app, hashes, created, last used, revoked) and `connector_codes`
   (single use, 5 minutes). Both belong to a user and are deleted with them (ADR-006, ADR-040).
   Settings: `CONNECTOR_PUBLIC_URL` (default: the web address) is the address apps are told to use.
7. **Control.** Settings > Connect lists connected apps with last use and a Disconnect button
   (revokes at once). "Log out everywhere" and account deletion also revoke grants (ADR-030,
   ADR-040).
8. **Safety.** Rate limit per grant (ADR-037); user isolation unchanged (ADR-006, row-level
   security); every call logged without amounts. Privacy policy gets a paragraph: the chat
   provider receives whatever the person asks about, under its own terms.

## Risks

- Data leaves PennyPeak for the chat provider once the person asks. Mitigated by read-only,
  small result limits, explicit consent and one-tap disconnect.
- Prompt injection through merchant names or notes inside tool results. Tool results are plain
  data, and there are no write tools to abuse.
- OAuth is the largest piece of work (about 60% of the effort).

## Plan

1. ADR and screen design approved.
2. OAuth endpoints, `connector_grants`, consent page, tests.
3. MCP server with the read tools, tests against the real services.
4. Settings > Connect screen, privacy policy text, Play Store data-safety update.
5. Test with Claude and ChatGPT on the deployed API.
