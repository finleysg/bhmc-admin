# API integration tests

Local-only tests that boot the real NestJS `AppModule` against a real MySQL database (`bhmc_test`) and call it over HTTP. They are not part of `pnpm test` or CI. They replace the old browser end-to-end suite ([ADR 0004](../../../../docs/adr/0004-api-integration-tests-replace-e2e.md)).

## Running

```bash
docker compose up -d mysql
pnpm --filter api test:integration:setup    # once
pnpm test:integration
```

`setup-db.sh` creates `bhmc_test`, empty. Each run applies the API's migrations to it, so it matches production except for the differences [ADR 0010](../../../../docs/adr/0010-api-owns-schema-migrations.md) lists. Run the setup again to start over, for example after switching away from a branch with its own migration. Tests never write to `bhmc_test`: each run copies it to one database per Jest worker (`bhmc_1_test`, `bhmc_2_test`, …), so test files run side by side without sharing data. If a run is denied access to `bhmc_1_test`, run the setup again; it grants that access. The suite refuses to run against a database whose name does not end in `_test`. Override the connection with `INTEGRATION_DATABASE_URL`.

## Writing a test

- Name files `*.int.test.ts`. Files run in parallel, each worker with its own database; tests within a file run in order. Add `-i` to run files one at a time.
- `createTestApp()` boots the app. Only the sign-in token check, `MailService`, `StripeService`, the library's `LibraryStorageService`, and the public `MediaStorageService` are replaced. `t.http(user).post(url)` sends a request as `user`. `t.mail`, `t.stripe`, `t.storage`, and `t.media` are auto-mocks: every method is a `jest.fn()` you can assert on.
- Call `resetDb()` in `beforeEach` (or `beforeAll` for read-only suites). It empties the tables in `RESET_TABLES` (`support/db.ts`). Add a table there when your test, or the code it calls, writes to it.
- Seed with the factories in `support/factories.ts` (`createUser({ roles })`, `createEvent()`, `createRegistration()`). Add factories as you need them, and give them the minimum the API requires.
- Assert on the response and on database rows (`testDb()`), not on internal calls.
- Uploading a text, PDF, Word, or Excel file to the library starts a worker thread to read its text. When a test needs many files and not their text, upload images.
- If code writes after responding (fire-and-forget), poll briefly rather than sleeping.
