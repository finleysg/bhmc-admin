# Document Library for BHMC (in the bhmc admin)

## Context

The BHMC board needs a private place for board documents (minutes, bylaws, budgets, financial statements, contracts). Per-user SaaS (Box and similar) is what we're avoiding. I compared self-hosted open source:

- **Nextcloud:** fits, but upkeep is heavy and full-text search needs extra services.
- **OpenCloud:** lighter, but releases move fast and there's no CapRover template.
- **Seafile:** search is Pro-only, and Pro charges per user.
- **Paperless-ngx:** no folders.

The decision is to **build**. The MPGA version is built and proven ([finleysg/mpga-admin#45](https://github.com/finleysg/mpga-admin/pull/45)), and this plan follows it, including the problems that build found and fixed. The BHMC differences:

- **Stack:** Django owns the schema (ADR 0001), the NestJS API holds the logic, and the admin uses server components and actions (ADR 0005). MPGA uses drizzle and server actions in a single Next app.
- **Roles:** Django auth groups (ADR 0003), so a user can hold several roles. MPGA has a single better-auth role per user.
- **Audit:** the existing `AdminAuditEntry` is used, not a new audit table.
- **Additions:** tags, and a dashboard card.
- **Left out:** publishing to public pages, and Office previews.
- **Import:** a script, not an admin page.

Decisions:

- **Name:** **Document Library**, at `/library` in the admin.
- **Location:** built into the existing bhmc admin (`apps/admin`) and NestJS API (`apps/api`).
- **Sign-in:** the existing bhmc.org login (Django email + password). Emailed sign-in codes come later, as part of moving auth off Django.
- **Access:** a new **Board** role, a Django group managed in club player management like Event Admin and Club Admin (ADR 0003). Roles add up: a user can hold Board, Club Admin and Event Admin at once.
- **Document admins:** board members who also hold **Club Admin**. They manage folders, restricted access, tags, rename/move, delete and restore.
- **Members:** all board members can view, download, upload, add new versions, and tag files.
- **MCP tools:** added after v1. Board members can connect an assistant and get the library tools: search, browse, file text, download links, tags, rename, move and create folders. Uploads go through the `bhmc library upload` CLI instead (see `apps/api/src/mcp/README.md`).

What exists today:

- Admin access is gated in the browser only (`apps/admin/lib/auth-context.tsx`, `app/components/admin-role-guard.tsx`). The API's `JwtAuthGuard` does the real enforcement.
- The API has no S3 code and accepts no multipart uploads.
- All current admin uploads go to Django's S3 media storage, which serves public URLs (`backend/custom_storages.py`). That's unsuitable for private files.

---

## 1. Feature list (v1)

**Access**

- A new Board role (Django group "Board"), granted and revoked in club player management.
- Board members see a **Document Library** card on the admin dashboard. Roles add up:
  - A Board + Club Admin user sees Club, Events and Library.
  - A Board-only user sees only Library and is redirected there from every other area.
  - A Club Admin or Event Admin who is not on the board doesn't see the library.
  - Superusers see everything, per ADR 0003.
- Removing the role ends access on the next request, and download links expire within 5 minutes.

**Folders**

- Nested folders, up to 4 levels deep.
- Document admins create, rename, move, and delete folders.
- **Restricted folders:** a document admin can limit a folder, and everything below it, to chosen board members. For example, an Executive Committee folder. Other members can't tell the folder exists.
  - When restricted folders are nested, a member must be on the list for **every** restricted ancestor to see a folder. Document admins always have access.

**Files**

- **Upload:** one or many files at once (drag and drop on a laptop, file picker on a phone). Up to 50 MB each. Files are sent one at a time, each with its own status.
- **Allowed types:** PDF, Word, Excel, PowerPoint, images (jpg, png, gif and webp, but not SVG), text, CSV, and markdown. The type is checked from the file's contents (magic bytes), not from the browser's reported type.
- **Preview:** PDFs and the allowed image types open in the browser. Every other type is always downloaded as an attachment.
- **Versions:** uploading a new version of a file keeps the earlier versions, each with who uploaded it and when. Any version can be downloaded. A document admin can restore an earlier version as current. Restoring adds a new version; history is never deleted.
- **Changes by document admins:**
  - rename
  - move to another folder (with a warning if the move makes the file visible to more people)
  - delete, which moves it to Trash
  - restore from Trash
- File names must be unique within a folder, among items not in Trash. Rename and move fail with a clear message if the name is already taken.

**Tags**

- Files carry free-form tags, such as `minutes`, `budget`, `2026` or `contracts`. A tag belongs to the file, not to a version.
- Tag names are unique and case-insensitive: `Minutes` and `minutes` are the same tag.
- Any member can add or remove tags on a file, picking an existing tag or creating a new one.
- Document admins tidy the list: rename, merge one tag into another, and delete.
- You can list every visible file with a tag, across all folders. The tag filter combines with search.
- Tag changes are audited.

**Search**

- Search by file name and by the text inside PDF, Word, Excel, text, CSV, and markdown files.
- Results show the folder path and a text snippet. They include only files the searcher can see, and never files in Trash.
- Scanned PDFs with no text layer, PowerPoint files, and images match by name only. If text extraction fails, the upload still succeeds and the file matches by name only.

**History and safety**

- Every change is recorded in the admin audit history, in the same transaction as the change. The recorded changes are:
  - create
  - rename
  - move
  - delete
  - restore
  - upload
  - new version
  - access change
  - tag changes
- Each file shows its version history.
- Files live in a **private** S3 bucket and are never public. Every download or preview uses a short-lived signed link (5 minutes). The link is issued only after a permission check.

**Not in v1 (later phases):**

- OCR for scanned PDFs
- Publish library files to public pages as snapshots (as MPGA does)
- Share links to people without an account
- Email notifications or digests of new documents
- Emailed sign-in codes
- Comments and in-browser editing

Office previews were evaluated and dropped:

- Converting to PDF with LibreOffice
- Microsoft's online viewer
- Rendering in the browser

None looked good enough, so Office files download.

## 2. User experience

**Getting in**

- A board member signs in at the admin with their bhmc.org email and password.
- The admin home (`apps/admin/app/page.tsx`) shows a **Document Library** card next to Club Administration and Event Administration. Each card appears only for the roles that grant it, so a user sees one card per role they hold.
- A Board-only member who opens another admin area by a direct link is redirected to `/library`.

**Browsing (`/library`)**

- **Laptop:** two panes.
  - Left: the folder tree, with a lock icon on restricted folders.
  - Right: the current folder's contents. Subfolders come first, then files, each showing name, type icon, tag chips, last updated, updated by, size, and version count.
- **Phone:** one column. A breadcrumb trail sits at the top, followed by subfolders and then files. Tap targets are large.
- **Toolbar:**
  - a search box
  - a **Tags** filter: a combobox of existing tags that sets `?tag=`
  - **Upload**
  - for document admins: **New folder** and a folder menu (Rename, Move, Restrict access, Delete)
- **Empty folder:** "No documents yet. Upload one."

**Uploading**

- **Upload** opens a dialog with:
  - a drop zone or file picker
  - a list showing each file's status (pending, done, or error)
  - the target folder, which defaults to the current one
- Files over 50 MB or of a disallowed type are rejected before they're sent, with a clear message.
- If a file with the same name already exists in the folder, the member chooses between **Add as new version** and **Keep both**. Keep both saves the new file with a " (2)" suffix.

**A file (`/library/files/[id]`)**

- PDFs and images show an inline preview, using the browser's PDF viewer for PDFs. Office and other files show a type icon and a **Download** button.
- **Details:** folder path, size, current version, who uploaded it and when.
- **Tags:** chips with a remove button, and an add-tag combobox that offers existing tags and "Create ‘x’".
- **Actions:**
  - everyone: Download and **Upload new version**
  - document admins: also Rename, Move, and Delete
- **Version history:** a list (v3, v2, v1) showing each version's uploader, date, and size, with a Download link. Document admins also get **Restore this version**.

**Tag view (`/library?tag=minutes`)**

- A flat list of every visible file with that tag, across folders, each with its folder path. It combines with search (`?tag=minutes&q=budget`).
- Clicking a tag chip anywhere opens this view.

**Search (`/library/search?q=`)**

- Results list each file's name and folder path, with a snippet that highlights the match. Only files the member can see are included.

**Manage tags (`/library/tags`, document admins)**

- Each tag is listed with the number of files that use it, plus actions to **Rename**, **Merge into…** and **Delete**.
- Merging moves the tag's files to the target tag and deletes the merged tag. Deleting a tag removes it from its files.

**Restricting a folder** (document admins)

- **Restrict access** opens a dialog that lists board members with checkboxes. Document admins are always included and are labeled as such.
- After saving, the folder shows the lock icon. Turning the restriction off makes the folder visible to the whole board again.

**Trash (`/library/trash`)**

- Trash is for document admins only. Each deleted file or folder shows who deleted it and when, with a **Restore** button.
- Deleting a folder sends its whole subtree to Trash as one batch, and restoring the folder brings the batch back.
- If you restore an item whose parent folder is still in Trash, it goes to the root, or to a folder the admin picks.
- Nothing is purged automatically in v1.

**Club player management**

- The roles card on a player gains a **Board** checkbox next to Event Admin and Club Admin. This is how a Club Admin adds and removes board members each year.

## 3. Implementation plan

### Schema (Django migration; ADR 0001 still gives Django the schema)

These are new `core` models, not registered in Django admin. They are added in migration `core/00xx_document_library`:

- **`LibraryFolder`:**
  - name, parent (self FK, null for top-level folders), `restricted` (bool)
  - created_by, created_at
  - deleted_at, deleted_by, `deleted_batch_id`
- **`LibraryFolderMember`:** folder FK and user FK (unique together). Lists who may see a restricted folder.
- **`LibraryFile`:**
  - folder FK, name, current_version FK
  - created_by, created_at, updated_by, updated_at
  - deleted_at, deleted_by, `deleted_batch_id`
  - The service enforces that names are unique within a folder, among files not in Trash.
- **`LibraryFileVersion`:**
  - file FK, version (int, unique per file)
  - storage_key, original_filename, content_type, size, sha256
  - uploaded_by, uploaded_at, `restored_from_version` (nullable FK)
- **`LibraryFileText`:** version (one-to-one) and `body` (MEDIUMTEXT, truncated at about 1 MB). Keeping it in its own table keeps large text out of the version rows.
- **`LibraryTag`:** `name` (unique, case-insensitive collation), created_by, created_at.
- **`LibraryFileTag`:** file FK and tag FK (unique together).
- **Indexes:** FULLTEXT indexes on `LibraryFileText.body` and `LibraryFile.name`, created with `RunSQL`.
- **Board group:** a data migration creates the **"Board"** auth group, following `core/migrations/0014_admin_role_groups.py`.
- **Drizzle:** mirror the tables in `apps/api/src/database/schema/core.schema.ts`.

### Roles (`packages/domain`, API, admin)

- Add `"board"` to `AdminRole` and `ADMIN_ROLE_GROUPS` (`packages/domain/src/types/auth/user.ts`). That automatically adds Board to:
  - player roles management: `PlayerRolesService` iterates `ADMIN_ROLE_GROUPS`, and the admin's `player-roles-card.tsx` gets a checkbox
  - the `/me` roles list
- These explicit role lists stay as they are, so Board alone doesn't grant admin access:
  - `hasAdminAccess` in the admin
  - the ADR 0003 role checks
- `canUseAgents` in `src/oauth/oauth.service.ts` was later extended to Board, for the library's MCP tools only.
- **Document admin** = `hasAdminRole(user, ["board"]) && hasAdminRole(user, ["club-admin"])`, implemented as a helper in the library service. A superuser passes it.
- ADR 0003 gains a Board row, and a short note says Club Admin does not imply library access.

### API module (`apps/api/src/library/`)

- **Storage:** `LibraryStorageService` wraps `@aws-sdk/client-s3` and `@aws-sdk/s3-request-presigner`, both pinned to exact versions.
  - **Env vars:** `LIBRARY_BUCKET`, `LIBRARY_REGION`, `LIBRARY_ACCESS_KEY_ID`, `LIBRARY_SECRET_ACCESS_KEY`. These belong to a separate IAM user scoped to one private bucket, with Block Public Access and SSE-S3 encryption.
  - **Methods:**
    - `put(key, body, contentType)`
    - `signedUrl(key, filename, disposition, 300s)`, which sets `ResponseContentDisposition` and `ResponseContentType`. It uses `inline` only for PDFs and the allowed images, and `attachment` for everything else.
  - **Tests:** integration tests override it with a fake, the same way `StripeService` is overridden in `test/integration/support/app.ts`.
- **File checks (`file-types.ts`):** an extension allowlist plus a magic-byte check of the contents. It rejects SVG, and HTML disguised as an image.
- **Text extraction (`extract.ts`, `extract-worker.ts`):**
  - PDF via `unpdf` (pdf.js), Word (.docx) via `mammoth`, Excel via `exceljs` (already a dependency), and txt, csv and md read directly. Other types store no text.
  - Extraction runs **after the upload commits**, in a worker thread that is killed on a timeout or memory limit. MPGA found that pdf parsing can hang. Failures are logged, and the file matches by name only.
- **Repository and service:** `LibraryRepository` and `LibraryService`.
  - **Visibility:** a single `visibleFolderIds(user)` function. It loads the whole folder tree (it's small) and applies the intersection rule for nested restricted folders. Every endpoint and search goes through it, and a hidden item answers 404.
  - **Writes:** each write runs in a transaction that takes a locking read of the folder or file and calls `AuditService.record`.
    - Entity types: `library_folder`, `library_file`, `library_tag`.
    - Operations such as `library.file.upload`, `library.file.version`, `library.folder.access`, `library.file.tags` and `library.tag.merge`.
  - **Upload order:**
    1. Check access, the size, the allowlist and the magic bytes.
    2. Put the object in S3 (key `library/<uuid>`).
    3. Insert the rows and audit entry in one transaction.
    4. Run extraction.

    An orphan S3 object left by a failed transaction is harmless.

  - **Trash:** deleting a folder stamps its whole live subtree with one `deleted_batch_id`, and restoring restores the batch. An item whose parent is still in Trash restores to the root or to a chosen folder.
  - **Tags:**
    - `setFileTags(fileId, names)` normalizes names (trim, collapse spaces), finds or creates each tag, and replaces the file's links.
    - Merge re-points the links, drops any duplicate links, and deletes the source tag.
- **Controller:** `LibraryController`. Every endpoint is `@Roles("board")`, with document-admin checks in the service.

| Endpoint                                                                                                                                                                  | Who       |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------- |
| `GET /library/folders`: the visible tree                                                                                                                                  | board     |
| `GET /library/folders/:id`: subfolders and files (with tags)                                                                                                              | board     |
| `POST /library/folders`, `PATCH /library/folders/:id` (rename, move), `DELETE /library/folders/:id`                                                                       | doc admin |
| `PUT /library/folders/:id/access` `{ restricted, userIds }`                                                                                                               | doc admin |
| `POST /library/folders/:id/files`: multipart (`FilesInterceptor`, memory storage, 50 MB, type allowlist), `onConflict: version \| keep-both`                              | board     |
| `GET /library/files/:id`: detail, versions and tags                                                                                                                       | board     |
| `POST /library/files/:id/versions`: multipart                                                                                                                             | board     |
| `PATCH /library/files/:id` (rename, move), `DELETE /library/files/:id`                                                                                                    | doc admin |
| `POST /library/files/:id/restore-version/:version`                                                                                                                        | doc admin |
| `PUT /library/files/:id/tags` `{ names: string[] }`: creates missing tags                                                                                                 | board     |
| `POST /library/files/bulk-move` `{ fileIds, folderId }`, `POST /library/files/bulk-delete` `{ fileIds }`: all or nothing, up to 500 files                                 | doc admin |
| `POST /library/files/bulk-tags` `{ fileIds, add?, remove? }`: keeps each file's other tags; all or nothing, up to 500 files. All three take `dryRun` and list each change | board     |
| `GET /library/files/:id/versions/:version/url?disposition=inline\|attachment` returns `{ url }`                                                                           | board     |
| `GET /library/search?q=&tag=`: `MATCH … AGAINST` in natural language mode on name and current-version text, and/or a tag filter, with snippet                             | board     |
| `GET /library/tags`: all tags, with counts of visible files                                                                                                               | board     |
| `PATCH /library/tags/:id` (rename), `POST /library/tags/:id/merge` `{ intoId }`, `DELETE /library/tags/:id`                                                               | doc admin |
| `GET /library/trash`, `POST /library/trash/:type/:id/restore`                                                                                                             | doc admin |
| `GET /library/members`: board members, for the access dialog                                                                                                              | doc admin |

- Domain types go in `packages/domain/src/types/library/`.

### Admin app (`apps/admin`)

- **Access:**
  - `auth-context.tsx` gains `hasBoardAccess`.
  - `admin-role-guard.tsx` admits board members. A user with board access but not `hasAdminAccess` is limited to `/library/**` and redirected there from anywhere else.
  - `app/page.tsx` gates each card by its own role: Club Administration, Event Administration, and the new **Document Library** card (`hasBoardAccess`).
- **Pages:**
  - Server components using `apiGet` from `lib/server-api.ts`, styled after `app/club/settings` (ADR 0005).
  - Routes:
    - `app/library/page.tsx` (`?folder=`, `?tag=`)
    - `app/library/files/[fileId]/page.tsx`
    - `app/library/search/page.tsx`
    - `app/library/tags/page.tsx`
    - `app/library/trash/page.tsx`
  - Components go in `app/library/components/`:
    - folder tree
    - file list
    - upload dialog
    - version list
    - access dialog
    - move dialog
    - breadcrumb
    - `tag-chips`
    - `tag-picker` (a shadcn `command` combobox with "Create ‘x’")
- **JSON actions:** server actions in `app/library/actions.ts`, using `apiRequest`. They cover rename, move, delete, restore, access, new folder, set tags, and rename, merge and delete for tags.
- **Uploads:**
  - The client posts `FormData` to the admin route handlers `app/api/library/folders/[id]/files/route.ts` and `app/api/library/files/[id]/versions/route.ts`.
  - These use `fetchFormDataWithAuth` (`lib/api-proxy.ts`) with `apiBaseUrl: API_URL`, so files go to NestJS, not Django.
  - Uploads go through route handlers, not server actions, so the 50 MB limit holds. CapRover's nginx `client_max_body_size` must allow it on the admin and api apps.
  - Uploads show their status per file, one request per file.
- **Preview and download:**
  - `app/api/library/files/[id]/versions/[v]/route.ts` calls the API's `/url` endpoint and answers with a 302 redirect to the signed URL.
  - A PDF preview is an `<iframe>` pointed at that route with `disposition=inline`. Images use an `<img>`. Other types get only a Download link.

### Import (scripted, not in the admin)

We'll import two sources:

- one top-level folder from the existing public S3 bucket
- documents from my Box.com account

Both arrive as a local directory tree:

- **Public bucket:** run `aws s3 sync s3://<bucket>/<folder> ./import/<folder>` first. The source objects are left unchanged.
- **Box:** download the Box folders as a zip export, then unzip them.

The script is `apps/api/src/library/scripts/import-tree.ts`, run with:

`pnpm --filter api library:import -- --source <dir> --into "<Folder>" --actor <email> [--dry-run]`

How it works:

- It boots a Nest application context and calls `LibraryService`. That gives it the same file checks, " (2)" name rule, audit (with the actor), and text extraction as uploads.
- Sub-directories become folders under `--into`, up to 4 levels deep. Anything deeper is reported and skipped.
- It skips any file that is a disallowed type, has contents that don't match its type, or is over 50 MB.
- A **dry run** lists the folders it would create, the files it would import, and every skip with its reason. It changes nothing.
- It is **idempotent**: a file is skipped when its folder already holds a live file with the same name and sha256. A stopped import can be run again.
- Version 1 is dated from the source file's modified time.
- Each imported file gets an audit operation `library.file.import`.
- **Rollback:** delete the imported rows and their bucket objects. Nothing public changes.

### Docs

- **New ADR** `docs/adr/0007-document-library.md`:
  - files are private in their own bucket and reached through the API with signed URLs
  - the Board role, and how it adds to the other roles
  - document admins are Board + Club Admin
  - search is MySQL full-text on extracted text
  - tags are free-form
- `docs/admin-modernization-plan.md`: add the Document Library as a club slice.
- ADR 0003: add the Board role.
- `apps/api/.env.example`: the new variables.

### Deployment

1. Create the private S3 bucket, and an IAM user limited to it (`s3:PutObject` and `s3:GetObject` on `library/*`).
2. Set the four env vars on the API's CapRover app. Confirm nginx `client_max_body_size` is at least 50 MB on the api and admin apps.
3. Deploy in order: **backend first** (the migration and the Board group), then **api**, then **admin**.
4. Grant the Board role to current board members in club player management.
5. Run the import for the public bucket folder and the Box export. Do a dry run of each first.

## Verification

1. **Unit tests (API):**
   - visibility rules: restricted folder, nested restricted folders (the intersection rule), document admin, superuser, non-member
   - the 4-level depth limit
   - the allowlist and magic-byte checks, including SVG and HTML disguised as images
   - text extraction for PDF, Word, Excel and CSV fixtures, and the worker timeout kill
   - upload name conflicts (new version vs keep both), and rename/move collisions
   - tag name normalization and case-insensitive dedupe
   - search and tag filtering
2. **Integration tests (`test/integration/library.int.test.ts`, with fake storage):**
   - **Happy path:** a Board member can browse, upload, add a version, tag a file, search, and filter by tag.
   - **Permissions:**
     - a Club Admin without Board gets 403
     - a Board member without Club Admin can't rename, delete, restrict, or rename/merge/delete tags (403)
   - **Restricted folders:** a restricted folder is invisible to non-members in the tree, folder view, file view, search, tag filter, tag counts and URL endpoints (404).
   - **Tags:** merging re-points the links and removes duplicates.
   - **Audit:** each write records an audit entry, and a forced error rolls back both the change and its audit entry.
   - **Trash:**
     - deleting a folder trashes the batch, and restoring it brings the batch back
     - an item whose parent is still in Trash restores to the root
     - Trash is excluded from search and from tag views
   - **Limits:** a 51 MB file and a disallowed type are refused.
   - **Import script:** run against a temporary directory, it checks folder mapping, skips, the dry run changing nothing, and that a re-run is a no-op.
3. **Admin tests:**
   - the dashboard shows the Document Library card for Board users only, and each other card for its own role
   - guard redirects for board-only users
   - server actions and components for upload, the tag picker, the version list and the access dialog

   Child components with async behavior are mocked, not wrapped in `act()`.

4. **Full checks:** `pnpm format`, `pnpm lint`, `pnpm test`, `pnpm typecheck`, `pnpm build`, and `pnpm test:integration`. Run `pnpm --filter api test:integration:setup` first to apply the migration.
5. **Manual end-to-end:**
   1. Rebuild the containers with `docker compose up -d --build api admin backend`, pointed at a dev bucket or MinIO.
   2. Grant Board to a test user and sign in. Only the Document Library card shows.
   3. Create a folder, upload a PDF and a .docx, and add a version.
   4. Preview the PDF. Confirm the .docx downloads.
   5. Tag both files, then open the tag view.
   6. Search for a word inside the PDF.
   7. Restrict a folder and confirm a second board member can't see it.
   8. Run the import script with `--dry-run`, then for real, against a small sample tree.
   9. Check the audit history.
   10. Test on a phone-sized viewport with the playwright CLI.
