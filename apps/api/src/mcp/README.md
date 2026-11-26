# MCP server

`POST /mcp` is a Model Context Protocol server (Streamable HTTP, stateless) for agents acting on an operator's behalf, from claude.ai (web, desktop, and the mobile apps), Claude Code, or any MCP client. It offers the same operations as the `bhmc` CLI ([apps/cli](../../../cli/README.md)) and calls the same services as the admin endpoints. Auth is the API's own OAuth server ([src/oauth](../oauth), [ADR 0006](../../../../docs/adr/0006-api-oauth-for-agents.md)).

## Connecting

- **claude.ai:** Customize → Connectors → Add custom connector, URL `https://<api host>/mcp`. Leave the OAuth settings at their defaults. Connect, then sign in with your bhmc.org email and password. Connectors added on claude.ai are also available in the Claude mobile app.
- **Claude Code:** `claude mcp add --transport http bhmc https://<api host>/mcp` (locally `http://localhost:3333/mcp`). Then run `/mcp` to sign in.

Only Event Admins, Club Admins, and superusers can connect, and each sees only the tools their roles allow.

## Tools

| Tool                                                     | Role        | CLI equivalent              |
| -------------------------------------------------------- | ----------- | --------------------------- |
| `whoami`                                                 | any admin   | `whoami`                    |
| `get_event_readiness`, `get_season_readiness`            | Event Admin | `readiness`                 |
| `dismiss_readiness_warning`, `restore_readiness_warning` | Event Admin | `readiness dismiss/restore` |
| `search_registrations`, `inspect_registration`           | Event Admin | `inspect registration`      |
| `roll_forward_season`                                    | Event Admin | `season roll-forward`       |
| `change_season_fee`                                      | Event Admin | `fees change`               |

## Conventions for tools

- **Changes are dry runs unless `apply: true`.** Without it, a tool returns exactly what would change and changes nothing, the same as the CLI's `--apply`. Write tools say so in their description and are annotated `destructiveHint`; read tools are `readOnlyHint`.
- **Tools call services, not HTTP.** Business rules, validation, and transactions stay in the services. A tool passes the `AuditContext` (`{ actorId, client: "mcp" }`) to any service that writes. If the HTTP route clears the public site's cache (`RevalidatePublicEventsInterceptor`), the tool calls `PublicSiteService.revalidate` itself.
- **Each tool declares its roles**, matching the `@EventAdmin()` / `@ClubAdmin()` of the endpoint behind it. An empty list means any admin.
- **Results are JSON text.** A service's `HttpException` or a `ToolError` becomes a tool error with its message, so the agent can explain or retry.
- **To add a tool**, add it to `McpTools.define()` in `mcp-tools.ts`, cover it in `__tests__/mcp-tools.test.ts`, and add the CLI command too when it makes sense there.
