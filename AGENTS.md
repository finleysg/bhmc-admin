# AGENTS.md

## Project Overview

Golf tournament management system for Bunker Hills Men's Club (BHMC). This monorepo contains the admin API, admin web dashboard, public-facing Next.js site (bhmc.org), the `bhmc` admin CLI (`apps/cli`), and an MCP server on the API for agents (`apps/api/src/mcp`).

## Code Style

This project uses TypeScript with strict mode. Always handle possibly-undefined array accesses with non-null assertions or proper guards. Use the full markdown editor component (ContentEditor) for any rich text fields, not simplified alternatives.

## Data

- The NestJS API owns the MySQL database and its schema: change it with a Drizzle migration in `apps/api/drizzle` (see `apps/api/src/database/README.md`).
- `docs/database-schema.drawio` is the maintained diagram of that schema. Any change that adds, removes or alters a table, column or foreign key must update the diagram in the same pull request: the table on its area page, and the overview page if a table or a link between areas changes.

## Registration Flows

- `docs/registration-sequences.drawio` has sequence diagrams of the public site's registration flows: sign-up, payment, cancel and expire, the live tee sheet, and a member managing their group.
- `docs/admin-registration-sequences.drawio` has the admin side: adding, dropping, moving, replacing and swapping players, check-in cash, the registration inspector's repairs, and how the admin site, CLI and MCP make a change.
- Read the page for a flow before changing it. A change to a flow's steps (an endpoint, a status change, a Stripe call, an email, a scheduled job) must update its page in the same pull request, and the overview page if the slot status changes do.

## Build & Development

When the UI package (`packages/ui` or similar) is modified, it must be rebuilt (check for a build/compile step that outputs to `dist/`) before changes will appear in the consuming app. Always rebuild UI packages after editing them.

## Feedback

Use the following tools / commands as feedback on your work.

`pnpm format`
`pnpm lint` (fix warnings and errors, even if pre-existing)
`pnpm test` (fix failures, even if pre-existing)
`pnpm typecheck` (fix failures, even if pre-existing)
`pnpm build` (fix failures -- ALWAYS)
`pnpm test:integration` (local only; API changes. See `apps/api/test/integration/README.md`)

When a change is made to a next app, rebuild the container.

## Commit Message Convention

This project uses [Conventional Commits](https://www.conventionalcommits.org/). All commit messages are validated by commitlint via a husky `commit-msg` hook.

### Format

```
<type>(<scope>): <description>

[optional body]

[optional footer(s)]
```

### Types

| Type       | When to use                                             |
| ---------- | ------------------------------------------------------- |
| `feat`     | A new feature or capability                             |
| `fix`      | A bug fix                                               |
| `docs`     | Documentation-only changes                              |
| `style`    | Formatting, whitespace, missing semicolons, etc.        |
| `refactor` | Code change that neither fixes a bug nor adds a feature |
| `perf`     | Performance improvement                                 |
| `test`     | Adding or updating tests                                |
| `ci`       | CI/CD pipeline changes                                  |
| `chore`    | Maintenance (dependencies, configs, tooling)            |
| `revert`   | Reverting a previous commit                             |

### Scopes (optional)

Use one of: `api`, `admin`, `cli`, `public-next`, `domain`, `eslint-config`, `deps`

Omit the scope when a change spans multiple packages or is repo-wide.

### Examples

```
feat(admin): add player search to event registration
fix(api): handle null handicap in scorecard endpoint
chore(deps): update turbo to v2.9
docs: update README with deployment instructions
ci: add typecheck to GitHub Actions workflow
```
