# Board documents live in a private Document Library in the admin, behind a Board role

Status: accepted

The board needs a private place for minutes, bylaws, budgets, financial statements and contracts. We build it into the admin (`/library`) and the NestJS API (`src/library`) rather than run a self-hosted file server or pay for per-user SaaS. The comparison and the feature list are in [the plan](../document-library-plan.md). It follows the MPGA build ([finleysg/mpga-admin#45](https://github.com/finleysg/mpga-admin/pull/45)).

- **Storage:** files live in their own private S3 bucket, under `library/<uuid>` keys. The bucket has Block Public Access and SSE-S3 encryption. Its IAM user can only put and get `library/*`. Nothing is ever public. The browser gets a 5-minute signed URL, which the API issues only after a permission check. Only PDFs and the allowed images are served `inline`; everything else is served as an attachment. Django's public media storage is not used.
- **Board role:** a new Django group, **Board**, managed in club player management like the other roles ([ADR 0003](0003-admin-roles.md)). Roles add up. Board alone opens only the library: it grants no other part of the admin, and over MCP it gets only `whoami` and the library tools. Club Admin alone does not open the library.
- **Document admins** are board members who also hold the **Document Admin** role (superusers pass). Document Admin is its own Django group, managed with the other roles; on its own, without Board, it grants nothing. They manage folders, restricted access, tags, rename, move, Trash and version restores. Other board members view, download, upload, add versions and tag.
- **Restricted folders** are limited by role, not by person: a document admin picks Club Admin, Event Admin, or both, and board members holding one of them can see the folder. Restricted with no roles means document admins only, and document admins always see everything. With nested restrictions, a member must hold a role of every restricted folder from the top down. Every read goes through one visibility check over the whole folder tree, and a hidden item answers 404, so non-members can't tell it exists.
- **Checks:** uploads are 50 MB at most and must be on an extension allowlist (no SVG or HTML). The contents must match the type (magic bytes). The browser's reported type is ignored.
- **Search** is MySQL full-text (`MATCH … AGAINST`, natural language mode) on file names and on text extracted from PDF, Word, Excel, text, CSV and markdown. Extraction runs after the upload commits, in a worker thread that is killed on a timeout or memory limit. A failure leaves the file searchable by name only.
- **Tags** are free-form and belong to the file. Names are unique without regard to case.
- **History:** versions are never deleted, and restoring one adds a new version. Deletes go to Trash: a deleted folder takes its subtree with it as one batch. Every change is in the admin audit history, in the same transaction.
- **Names** are unique within a folder among items not in Trash, ignoring case. The API checks first, and unique indexes on generated columns (folder, lower-cased live name) back it up, so simultaneous writes can't both take a name.
- **Schema:** the `core_library*` tables come from a Django migration, because [ADR 0001](0001-django-retains-schema-and-auth.md) still gives Django the schema.

## Consequences

- Buckets and IAM users are created by `scripts/setup-aws-library.sh`: `bhmc-library` with its `bhmc-library` user for production, and `bhmc-library-test` with a `bhmc-dev` user for development. The public `bhmc` media bucket is unchanged.
- Configuration: `LIBRARY_BUCKET`, `LIBRARY_REGION`, `LIBRARY_ACCESS_KEY_ID`, `LIBRARY_SECRET_ACCESS_KEY` (and `LIBRARY_ENDPOINT` for a local S3-compatible server). Without them the API still boots, and library uploads and downloads answer 503.
- Uploads go from the browser to an admin route handler and on to the API, not through server actions, so the admin's proxy body limit (`experimental.proxyClientMaxBodySize`) and CapRover's nginx `client_max_body_size` must allow 50 MB on the admin and api apps.
- Scanned PDFs with no text layer, PowerPoint files, images and legacy Office files match by name only. OCR is a later phase.
- Office files always download. In-browser previews were evaluated and dropped.
- Removing the Board role ends access on the next request. Signed links already handed out stay valid for up to 5 minutes.
- Existing documents are brought in with a script (`pnpm --filter api library:import`), not an admin page.
- Agents reach the library through MCP (read tools and light writes: tags, rename, move, create folders) and the `bhmc library` CLI, which adds uploads. MCP can't carry file bytes, so uploads stay in the CLI and the admin. Both call `LibraryService` as the acting user, with the same visibility and document-admin checks.
