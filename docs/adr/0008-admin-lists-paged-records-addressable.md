# Admin lists page on the server, and every record has its own URL

Status: accepted

The first slice 9 screens listed records in two ways (tables and plain lists) and edited them in two ways (dialogs over the list, and separate pages). Every list loaded all of its rows. That works for 14 board members and fails for 1,500 documents or a growing photo gallery. A record that is only editable in a dialog has no address: it can't be linked, bookmarked, or opened in a new tab, and Back doesn't close it.

Admin screens (with [ADR 0005](0005-admin-server-components-and-actions.md)) follow one shape:

- **A listing page** (`/<area>/<things>`) is a server component. It reads its search, filters, page, and page size from `searchParams` and calls a paged API endpoint. It renders with the list kit in `app/components/list`: `ListPage` (heading, "New" link, filters, results, pagination), `ListFilters` (a debounced search box and selects, kept in the URL), and `DataTable` (a table on wider screens, cards on phones; each row links to its record). A change to the search or a filter returns to page 1.
- **Every record has a detail page** (`/<things>/[id]`) that shows and edits it with an uncontrolled form and a Server Action. Deleting is on the detail page, behind a confirmation. New records are created on `/<things>/new` with the same form. Saving a new record opens its detail page; deleting returns to the list it was opened from (`returnTo`).
- **Dialogs are for confirmations only**, never for editing a record.
- **A read-only list** (for example, contact messages) still has detail pages but no `/new`; its page leaves out ListPage's `newHref`.
- **The API pages every list endpoint.** It accepts `page` (1-based) and `pageSize` (25, 50, or 100) with `q` and the list's filters, and returns `Page<T>` (`{ items, total, page, pageSize }`, `@repo/domain/types`). `parsePaging` and `toPage` (`apps/api/src/common/paging.ts`) do the parsing; the repository runs the same filter for the page and for the count. A select that needs every option (fee types in event setup, tags in a picker) calls an unpaged `GET /<resource>/choices` instead, which returns `{ id, name }[]` and is only for small, bounded sets.

## Enforcement

- `ListPage` takes a `Page<T>`, so a list can't render without server-side paging.
- ESLint (`apps/admin/eslint.config.js`) forbids importing `@/components/shadcn/table`, `@tanstack/react-table`, and the old `@/components/pagination` outside the list kit and a named allowlist of legacy lists, reports, and editing grids.
- `apps/admin/__tests__/routes.test.ts` fails when a page that renders `ListPage` has no dynamic `[...]` detail route beside it, or passes `newHref` without a `/new` page.
- Each paged API endpoint's integration test covers `page`, `pageSize`, `total`, a filter, and a rejected page size.

## Consequences

- The slice 9 aces pages (`app/club/aces`) are the reference implementation for lists, detail pages, and /new pages.
- Older lists (announcements, players, events, reports) keep their current form until they are next touched; then they move to the kit and leave the ESLint allowlist.
- MCP list tools and CLI list commands take the same `q`, filters, `page`, and `pageSize`, and return or print the `Page`.
- File uploads still post multipart forms through the admin's `app/api` upload routes, because Server Actions can't carry large files; only the page shape changes.
