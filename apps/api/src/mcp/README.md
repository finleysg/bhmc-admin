# MCP server

`POST /mcp` is a Model Context Protocol server (Streamable HTTP, stateless) for agents acting on an operator's behalf, from claude.ai (web, desktop, and the mobile apps), Claude Code, or any MCP client. It offers the same operations as the `bhmc` CLI ([apps/cli](../../../cli/README.md)) and calls the same services as the admin endpoints. Auth is the API's own OAuth server ([src/oauth](../oauth), [ADR 0006](../../../../docs/adr/0006-api-oauth-for-agents.md)).

## Connecting

- **claude.ai:** Customize → Connectors → Add custom connector, URL `https://<api host>/mcp`. Leave the OAuth settings at their defaults. Connect, then sign in with your bhmc.org email and password. Connectors added on claude.ai are also available in the Claude mobile app.
- **Claude Code:** `claude mcp add --transport http bhmc https://<api host>/mcp` (locally `http://localhost:3333/mcp`). Then run `/mcp` to sign in.

Only Event Admins, Club Admins, Board members, and superusers can connect, and each sees only the tools their roles allow. Board alone gets `whoami` and the library tools. Club content tools (documents, club documents, photos, tags) live in `club-tools.ts`; club records (aces, board members, Dam Cup, fee types, policies) and `find_players` in `record-tools.ts`; pre-event preparation in `golf-genius-tools.ts`; results and closeout in `closeout-tools.ts`; the admin's other reports in `report-tools.ts`.

## Tools

| Tool                                                                    | Role                    | CLI equivalent                                  |
| ----------------------------------------------------------------------- | ----------------------- | ----------------------------------------------- |
| `whoami`                                                                | any admin               | `whoami`                                        |
| `get_event_readiness`, `get_season_readiness`                           | Event Admin             | `readiness`                                     |
| `dismiss_readiness_warning`, `restore_readiness_warning`                | Event Admin             | `readiness dismiss/restore`                     |
| `search_registrations`, `inspect_registration`                          | Event Admin             | `inspect registration`                          |
| `roll_forward_season`                                                   | Event Admin             | `season roll-forward`                           |
| `change_season_fee`                                                     | Event Admin             | `fees change`                                   |
| `get_event_preparation`                                                 | Event Admin             | `prep`                                          |
| `sync_golf_genius_event`                                                | Event Admin             | `gg sync-event`                                 |
| `sync_golf_genius_roster`                                               | Event Admin             | `gg roster`                                     |
| `import_golf_genius_tee_sheet`                                          | Event Admin             | `gg teesheet`                                   |
| `get_golf_genius_run`                                                   | Event Admin             | `gg run`                                        |
| `get_event_closeout`                                                    | Event Admin             | `closeout`                                      |
| `import_golf_genius_results`                                            | Event Admin             | `gg import`                                     |
| `close_event`                                                           | Event Admin             | `close`                                         |
| `post_results_pdf`                                                      | Event Admin             | `results-pdf`                                   |
| `get_event_results`, `get_event_points`                                 | Event Admin             | `results`, `points`                             |
| `list_low_scores`, `list_champions`                                     | Event Admin             | `low-scores`, `champions`                       |
| `get_season_payments`                                                   | Event Admin             | MCP only                                        |
| `get_event_payments`, `get_event_finances`, `get_event_report`          | Event Admin             | admin site only                                 |
| `get_event_skins`, `get_event_change_log`, `get_event_notes`            | Event Admin             | admin site only                                 |
| `get_membership_report`                                                 | Club Admin              | admin site only                                 |
| `list_event_players`, `get_event_group`                                 | Event Admin             | `event-players`, `group show`                   |
| `add_event_players`                                                     | Event Admin             | admin site only                                 |
| `list_open_spots`                                                       | Event Admin             | `open-spots`                                    |
| `drop_players`, `move_players`, `replace_player`                        | Event Admin             | `group drop`, `move`, `replace`                 |
| `swap_players`, `set_group_notes`                                       | Event Admin             | `swap`, `group notes`                           |
| `list_library_folders`, `list_library_folder`                           | Board                   | `library folders`, `ls`                         |
| `get_library_file`, `get_library_file_text`                             | Board                   | `library file`, `text`                          |
| `search_library`, `list_library_tags`                                   | Board                   | `library search`, `tags`                        |
| `get_library_download_url`                                              | Board                   | `library url`                                   |
| `set_library_file_tags`                                                 | Board                   | `library tag`                                   |
| `tag_library_files`                                                     | Board                   | `library tag-files`                             |
| `move_library_files`, `delete_library_files`                            | Board (document admins) | `library move`, `delete`                        |
| `update_library_file`, `create_library_folder`, `update_library_folder` | Board (document admins) | `library file-update`, `mkdir`, `folder-update` |

Library uploads (`library upload`, `library add-version`) and posting an event's tee sheet and flights (`documents post`) are CLI only. A tool's arguments are JSON the model writes, so it can't carry a file's bytes. The CLI sends the file from disk.

## Conventions for tools

- **Changes are dry runs unless `apply: true`.** Without it, a tool returns exactly what would change and changes nothing, the same as the CLI's `--apply`. Write tools say so in their description and are annotated `destructiveHint`; read tools are `readOnlyHint`.
- **Tools call services, not HTTP.** Business rules, validation, and transactions stay in the services. A tool passes the `AuditContext` (`{ actorId, client: "mcp" }`) to any service that writes. If the HTTP route clears the public site's cache (`RevalidatePublicEventsInterceptor`), the tool calls `PublicSiteService.revalidate` itself.
- **Each tool declares its roles**, matching the `@EventAdmin()` / `@ClubAdmin()` of the endpoint behind it. An empty list means any admin.
- **Results are JSON text.** A service's `HttpException` or a `ToolError` becomes a tool error with its message, so the agent can explain or retry.
- **To add a tool**, add it to `McpTools.define()` in `mcp-tools.ts`, cover it in `__tests__/mcp-tools.test.ts`, and add the CLI command too when it makes sense there.

List tools are paged ([ADR 0008](../../../../docs/adr/0008-admin-lists-paged-records-addressable.md)): they take `search`, `page`, and `pageSize` (`listInput` and `pagingOf` in `mcp-tool.ts`) and return `{ items, total, page, pageSize }`.
