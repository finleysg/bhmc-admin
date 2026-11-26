# Board Documents for BHMC (in the bhmc admin)

Status: tentative, not scheduled. A proposal to revisit before any implementation; MPGA will get its own separate plan.

## Context

The BHMC board needs a private place for board documents (minutes, bylaws, budgets, financial statements, contracts). Per-user SaaS (Box and similar) is what we're avoiding. I compared self-hosted open source:

- **Nextcloud:** fits, but upkeep is heavy and full-text search needs extra services.
- **OpenCloud:** lighter, but releases move fast and there's no CapRover template.
- **Seafile:** search is Pro-only, and Pro charges per user.
- **Paperless-ngx:** no folders.

The decision is to **build**. MPGA gets its own separate build later, with slightly different requirements; this plan covers only BHMC.

Decisions:

- **Location:** built into the existing bhmc admin (`apps/admin`) and NestJS API (`apps/api`).
- **Sign-in:** the existing bhmc.org login (Django email + password). Emailed sign-in codes come later, as part of moving auth off Django.
- **Access:** a new **Board** role, a Django group managed in club player management like Event Admin and Club Admin (ADR 0003).
- **Document admins:** board members who also hold **Club Admin**. They manage folders, restricted access, rename/move, delete and restore.
- **Members:** all board members can view, download, upload, and add new versions.
- **MCP tools:** a later phase. The service layer is designed so tools can call it, as `apps/api/src/mcp` does today.

What exists today:

- Admin access is gated in the browser only (`apps/admin/lib/auth-context.tsx`, `app/components/admin-role-guard.tsx`); real enforcement is the API's `JwtAuthGuard`.
- The API has no S3 code and accepts no multipart uploads.
- All current admin uploads go to Django's public-URL S3 media storage (`backend/custom_storages.py`), which is unsuitable for private files.

---

## 1. Feature list (v1)

**Access**

- A new Board role (Django group "Board"), granted and revoked in club player management.
- A board member can open only Board Documents in the admin. Event Admin and Club Admin screens are unchanged.
- A Club Admin who is not on the board does not see board documents. Superusers see everything, per ADR 0003.
- Removing the role ends access on the next request, and download links expire within minutes.

**Folders**

- Nested folders, up to 4 levels deep.
- Document admins create, rename, move, and delete folders.
- **Restricted folders:** a document admin limits a folder (and everything below it) to chosen board members, for example an Executive Committee folder. Others don't see it exist.

**Files**

- **Upload:** one or many files at once (drag and drop on laptop, file picker on phone). Up to 50 MB each.
- **Allowed types:** PDF, Word, Excel, PowerPoint, images, text, CSV.
- **Preview:** PDFs and images open in the browser. Office files download in v1.
- **Versions:** upload a new version of a file and earlier versions are kept, each with who and when. Any version can be downloaded. A document admin can restore an earlier version as current, which adds a new version rather than deleting history.
- **Changes by document admins:** rename, move to another folder, delete (moves to Trash), and restore from Trash.

**Search**

- Search by file name and by text inside PDFs, Word, Excel, text and CSV files.
- Results show the folder path and a text snippet, and include only files the searcher can see.
- Scanned PDFs with no text layer match by name only; OCR comes later.

**History and safety**

- Every change is recorded in the admin audit history in the same transaction: create, rename, move, delete, restore, upload, new version, and access change.
- Each file shows its version history.
- Files live in a **private** S3 bucket and are never public. Every download or preview gets a short-lived signed link (5 minutes), issued only after a permission check.

**Not in v1 (later phases):**

- MCP tools (search, list, fetch text) for asking Claude from a phone
- OCR for scanned PDFs
- Office previews (convert to PDF)
- Share links to people without an account
- Email notifications or digests of new documents
- Emailed sign-in codes
- Comments and in-browser editing

## 2. User experience

**Getting in**

- A board member signs in at the admin with their bhmc.org email and password.
- A board-only member lands directly on **Board Documents**. Other admin areas don't appear, and a direct link to them redirects to Board Documents.
- Admins who are also on the board see a **Board Documents** card on the admin home, next to Club and Events.

**Browsing (`/board`)**

- **Laptop:** two panes. The folder tree is on the left with a lock icon on restricted folders. The current folder's contents are on the right: subfolders first, then files with name, type icon, last updated, by whom, size, and version count.
- **Phone:** one column. A breadcrumb trail is at the top, then subfolders, then files. Large tap targets.
- **Toolbar:** search box, **Upload**, and, for document admins, **New folder** and a folder menu (Rename, Move, Restrict access, Delete).
- **Empty folder:** "No documents yet. Upload one."

**Uploading**

- **Upload** opens a dialog: drop zone or file picker, a per-file progress list, and the target folder (defaults to the current one).
- If a file with the same name already exists in the folder, the member chooses between **Add as new version** and **Keep both** (which saves the new one with a " (2)" suffix).

**A file (`/board/files/[id]`)**

- PDFs and images show an inline preview (the browser's PDF viewer). Office files show a type icon and a **Download** button.
- **Details:** folder path, size, current version, uploaded by and when.
- **Actions:** Download, **Upload new version**, and for document admins Rename, Move, and Delete.
- **Version history:** a list of v3, v2, v1, each with uploader, date, size and a Download link. Document admins get **Restore this version**.

**Search (`/board/search?q=`)**

- Results list each file name, its folder path, and a snippet with the match highlighted, scoped to what the member can see.

**Restricting a folder** (document admins)

- **Restrict access** opens a dialog listing board members with checkboxes. Document admins are always included and shown as such.
- Saving shows the lock icon. Turning the restriction off makes the folder visible to the whole board again.

**Trash (`/board/trash`)**

- Document admins only. Deleted files and folders show who deleted them and when, with a **Restore** button.
- Nothing is purged automatically in v1.

**Club player management**

- The roles card on a player gains a **Board** checkbox next to Event Admin and Club Admin. This is how a Club Admin adds and removes board members each year.

## 3. Implementation plan

### Schema (Django migration; ADR 0001 still gives Django the schema)

New `core` models, not registered in Django admin. Migration `core/00xx_board_documents`:

- `BoardFolder`: name, parent (self FK, null for top level), `restricted` (bool), created_by, created_at, deleted_at, deleted_by.
- `BoardFolderMember`: folder FK, user FK (unique together). Lists who may see a restricted folder.
- `BoardFile`: folder FK, name, created_by, created_at, deleted_at, deleted_by. Name is unique per folder among live files.
- `BoardFileVersion`:
  - file FK, version (int, unique per file), storage_key, original_filename, content_type, size, sha256
  - uploaded_by, uploaded_at, `text_content` (LONGTEXT, capped at about 1 MB)
- A FULLTEXT index on `BoardFileVersion.text_content` and on `BoardFile.name`, created with `RunSQL`.
- A data migration that creates the **"Board"** auth group, following `core/migrations/0014_admin_role_groups.py`.
- Mirror the tables in `apps/api/src/database/schema/core.schema.ts`.

### Roles (`packages/domain`, API, admin)

- Add `"board"` to `AdminRole` and `ADMIN_ROLE_GROUPS` (`packages/domain/src/types/auth/user.ts`). That automatically adds Board to:
  - player roles management: `PlayerRolesService` iterates `ADMIN_ROLE_GROUPS`, and the admin's `player-roles-card.tsx` gets a checkbox
  - the `/me` roles list
- Explicit role lists stay as they are: `hasAdminAccess` in the admin, `canUseAgents` in `src/oauth/oauth.service.ts`, and the ADR 0003 role checks. Board alone grants neither admin access nor MCP.
- **Document admin** = `hasAdminRole(user, ["board"]) && hasAdminRole(user, ["club-admin"])`, implemented as a helper in the board-documents service. A superuser passes it.
- ADR 0003 gains a Board row, and a short note says Club Admin does not imply board access.

### API module (`apps/api/src/board-documents/`)

- **Storage:** `BoardStorageService` wraps `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner`, both pinned to exact versions.
  - Env vars: `BOARD_DOCS_BUCKET`, `BOARD_DOCS_REGION`, `BOARD_DOCS_ACCESS_KEY_ID`, `BOARD_DOCS_SECRET_ACCESS_KEY`. These are a separate IAM user scoped to one private bucket with Block Public Access and SSE-S3 encryption.
  - Methods: `put(key, body, contentType)` and `signedUrl(key, filename, disposition, 300s)`.
  - Integration tests override it with a fake, the same way `StripeService` is overridden in `test/integration/support/app.ts`.
- **Text extraction:** `text-extraction.ts`.
  - PDF via `unpdf` (pdf.js), Word (.docx) via `mammoth`, Excel via `exceljs` (already a dependency), text and CSV read directly. Other types store no text.
  - Extraction failures are logged and the file is still stored.
- **Repository and service:** `BoardDocumentsRepository` and `BoardDocumentsService`.
  - **Visibility:** load the folder tree (small), and hide restricted folders and their descendants from users who are neither listed members nor document admins. Every endpoint applies this; a hidden item answers 404.
  - **Writes:** each write runs in a transaction with a locking read of the folder or file and `AuditService.record` (entity types `board_folder`, `board_file`; operations such as `board.file.upload`, `board.file.version`, `board.folder.access`).
  - **Upload order:** extract text, put the object in S3 (key `board/<fileId>/<uuid>`), then insert the version in the transaction. An orphan S3 object left by a failed transaction is harmless.
- **Controller:** `BoardDocumentsController`, all `@Roles("board")`, with document-admin checks in the service.

| Endpoint                                                                                                                                        | Who       |
| ----------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| `GET /board/folders`: the visible tree                                                                                                          | board     |
| `GET /board/folders/:id`: subfolders and files                                                                                                  | board     |
| `POST /board/folders`, `PATCH /board/folders/:id` (rename, move), `DELETE /board/folders/:id`                                                   | doc admin |
| `PUT /board/folders/:id/access` `{ restricted, userIds }`                                                                                       | doc admin |
| `POST /board/folders/:id/files`: multipart (`FilesInterceptor`, memory storage, 50 MB, type allowlist), `onConflict: version \| keep-both`      | board     |
| `GET /board/files/:id`: detail and versions                                                                                                     | board     |
| `POST /board/files/:id/versions`: multipart                                                                                                     | board     |
| `PATCH /board/files/:id` (rename, move), `DELETE /board/files/:id`                                                                              | doc admin |
| `POST /board/files/:id/restore-version/:version`                                                                                                | doc admin |
| `GET /board/files/:id/versions/:version/url?disposition=inline\|attachment` returns `{ url }`                                                   | board     |
| `GET /board/search?q=`: MySQL `MATCH … AGAINST` in natural language mode on name and current-version text, filtered by visibility, with snippet | board     |
| `GET /board/trash`, `POST /board/trash/:type/:id/restore`                                                                                       | doc admin |
| `GET /board/members`: board members, for the access dialog                                                                                      | doc admin |

- Domain types go in `packages/domain/src/types/board-documents/`.

### Admin app (`apps/admin`)

- **Access:**
  - `auth-context.tsx` gains `hasBoardAccess`.
  - `admin-role-guard.tsx` admits board members. A user with board access but not `hasAdminAccess` is limited to `/board/**` and redirected there from anywhere else.
  - `app/page.tsx` shows the Board Documents card for board members.
- **Pages:**
  - Server components using `apiGet` from `lib/server-api.ts`, styled after `app/club/settings` (ADR 0005).
  - Routes: `app/board/page.tsx`, `app/board/folders/[folderId]/page.tsx`, `app/board/files/[fileId]/page.tsx`, `app/board/search/page.tsx`, `app/board/trash/page.tsx`. Components go in `app/board/components/` (folder tree, file list, upload dialog, version list, access dialog, breadcrumb).
- **JSON actions:** server actions in `app/board/actions.ts` using `apiRequest` (rename, move, delete, restore, access, new folder).
- **Uploads:**
  - The client posts `FormData` to admin route handlers `app/api/board/folders/[id]/files/route.ts` and `app/api/board/files/[id]/versions/route.ts`.
  - These use `fetchFormDataWithAuth` (`lib/api-proxy.ts`) with `apiBaseUrl: API_URL`, so files go to NestJS, not Django.
  - Uploads show progress per file, one request per file.
- **Preview and download:**
  - `app/api/board/files/[id]/versions/[v]/route.ts` calls the API's `/url` endpoint and answers with a 302 redirect to the signed URL.
  - A PDF preview is an `<iframe>` pointed at that route with `disposition=inline`; images use an `<img>`.

### Docs

- **New ADR** `docs/adr/0007-board-documents.md`:
  - files are private in their own bucket and reached through the API with signed URLs
  - the Board role
  - document admins are Board + Club Admin
  - search is MySQL full-text on extracted text
- `docs/admin-modernization-plan.md`: add Board Documents as a club slice.
- ADR 0003: add the Board role.
- `apps/api/.env.example`: the new variables.

### Deployment

- Create the private S3 bucket and an IAM user limited to it (s3:PutObject and s3:GetObject on `board/*`).
- Set the four env vars on the API's CapRover app.
- Deploy **backend first** (migration and Board group), then **api**, then **admin**.
- Grant the Board role to current board members in club player management.

## Verification

1. **Unit tests (API):**
   - visibility rules: restricted folder, nested folders, document admin, superuser, non-member
   - text extraction for PDF, Word, Excel and CSV fixtures
   - upload name conflicts (new version vs keep both)
   - search filtering
2. **Integration tests (`test/integration/board-documents.int.test.ts`, fake storage):**
   - a Board member can browse, upload, add a version and search
   - a Club Admin without Board gets 403; a Board member without Club Admin can't rename, delete or restrict (403)
   - a restricted folder is invisible to non-members in the tree, folder view, file view, search and URL endpoints (404)
   - each write records an audit entry
   - delete then restore round-trips
   - a 51 MB file and a disallowed type are refused
3. **Admin tests:** guard redirects for board-only users, and server actions and components for upload, version list and access dialog. Child components with async behavior are mocked rather than wrapped in `act()`.
4. **Full checks:** `pnpm format`, `pnpm lint`, `pnpm test`, `pnpm typecheck`, `pnpm build`, and `pnpm test:integration` (run `pnpm --filter api test:integration:setup` first, to apply the migration).
5. **Manual end-to-end:**
   - Rebuild the containers with `docker compose up -d --build api admin backend`, pointed at a dev bucket or MinIO.
   - Grant Board to a test user and sign in.
   - Create a folder, upload a PDF and a .docx, add a version, preview the PDF, search for a word inside the PDF.
   - Restrict a folder and confirm a second board member can't see it.
   - Check the audit history.
   - Test on a phone-sized viewport with the playwright CLI.
