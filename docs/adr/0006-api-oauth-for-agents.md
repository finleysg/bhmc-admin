# The API is the OAuth server for agent clients, without Django

Status: accepted

Agents reach the admin through an MCP server on the NestJS API (`POST /mcp`) as well as through the `bhmc` CLI. The operator mostly uses a claude.ai custom connector, which the web, desktop, and mobile apps share, so it works from a phone. claude.ai connectors authenticate with OAuth 2.1 (authorization code with PKCE, discovery, dynamic client registration). They can't use the Django login token the CLI pastes into an `Authorization` header. That token also couldn't be handed over safely, because Django keeps one token per user and deletes it when the user logs out anywhere.

The API is therefore its own OAuth authorization server for agent clients (`src/oauth`), and it does not call Django. Django is being phased out, and ADR 0001 names moving logins off Django as a prerequisite for retiring it. This is the first auth path that will outlast Django.

- **Sign-in** is a page served by the API. It checks the email and password against `auth_user.password`, verifying Django's `pbkdf2_sha256` hash in Node. Any other hash fails, and the user is told to reset their password.
- **Who may connect:** an active user holding any admin role (Event Admin, Club Admin, or superuser). Roles are read from `auth_user_groups` on every MCP request, so removing a role or deactivating the user cuts access at once. Each user sees only the MCP tools their roles allow, the same permissions as the endpoints behind them (ADR 0003).
- **Clients** register dynamically, as public clients with PKCE S256. Redirect URIs are limited to Claude's hosted callback and loopback addresses, so no other site can obtain an operator's token by registering a client.
- **Tokens** are opaque. Access tokens last 1 hour, refresh tokens 30 days. Both are stored hashed in `core_oauthtoken`. Every refresh rotates the refresh token, and presenting a rotated-out refresh token revokes its whole grant. Authorization codes are single-use and last 60 seconds.
- **Tables** (`core_oauthclient`, `core_oauthauthorizationcode`, `core_oauthtoken`) are added by a Django migration, because ADR 0001 still gives Django the schema. They move with the rest of the schema when migrations leave Django.
- **Audit:** MCP changes are recorded with client `mcp`.

## Consequences

- MCP keeps working when Django is down. The admin UI, the public site, and the CLI still depend on Django for auth.
- The API now verifies passwords, so its sign-in page is a password form exposed to the internet. Failed sign-ins are limited per email, in memory, which assumes one API instance.
- Revoking one connection needs a direct database update for now (`revoked_at` on the grant's tokens). An admin page listing and revoking connections is a natural follow-up.
- A future auth design for the whole admin can grow from this server rather than start over.
- Configuration: `PUBLIC_API_URL` (the API's public origin, no path) and `OAUTH_SECRET`. claude.ai requires the API on HTTPS port 443, reachable from Anthropic's network.
