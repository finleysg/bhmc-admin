# Database

The API owns the MySQL schema ([ADR 0010](../../../../docs/adr/0010-api-owns-schema-migrations.md)). `schema/` describes the tables it uses; `apps/api/drizzle` holds the migrations. The API container applies new ones before it starts, and so does each integration test run.

## Changing the schema

1. Edit `schema/*.schema.ts`.
2. Run `pnpm --filter api db:generate --name <what_it_does>`. For a change Drizzle can't describe (data, full-text indexes, tables not in `schema/`), add `--custom` and write the SQL yourself.
3. Read the SQL, then commit it with `drizzle/meta`. A unit test fails if the schema changed without a migration. An integration test fails if the schema's keys and indexes don't match the database's.
4. Update `docs/database-schema.drawio` in the same pull request.

`pnpm --filter api db:migrate` applies migrations by hand to the database in `DATABASE_URL`, which you must set yourself: it reads no `.env` file.

## Watch for

- **Names of existing constraints.** Django named the baseline's foreign keys and some indexes. SQL that drops one uses Drizzle's name for it, so replace it with the name in `0000_baseline.sql`. [ADR 0010](../../../../docs/adr/0010-api-owns-schema-migrations.md) lists where production's names differ.
- **Quotes.** Production runs in ANSI mode, where double quotes mean a name. Put text in single quotes.
- **Long names.** MySQL allows 64 characters. Name a foreign key yourself with `foreignKey({ name })` when Drizzle's is longer.
- **Another migration merged first.** Migrations older than the last one applied are skipped. Delete yours, merge `main`, and generate it again.
- **Failures.** MySQL can't roll back schema changes. Keep each migration to one change, so a failure leaves little to repair.
- **Releases.** The previous API version, and Django until it is retired, may still be running against the new schema. Add first; remove in a later release.
