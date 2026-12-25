# The API owns the schema and its migrations

Status: accepted. Replaces the schema half of [ADR 0001](0001-django-retains-schema-and-auth.md).

Django owned the MySQL schema through its migrations, so every new table needed a Django release, and the integration tests needed a running Django to build their database. Django can't be turned off while that is so. The API already describes most of the schema in Drizzle, so Drizzle Kit writes the migrations and the API applies them.

- **Where they live:** `apps/api/drizzle`. How to add one is in [`src/database/README.md`](../../apps/api/src/database/README.md).
- **Baseline:** `0000_baseline.sql` is the whole schema Django's migrations build, table for table, including the ones only Django uses. It is hand-assembled from `SHOW CREATE TABLE`, because the Drizzle schema leaves out tables the API doesn't read, full-text indexes, generated columns, and Django's constraint names.
- **Databases that already exist** (production, local copies) never run the baseline. `migrate.ts` sees Django's migration history, checks that its last migration was applied, and records the baseline as done.
- **When they run:** the API container applies new migrations before it starts the server, as Django's container does. If one fails, the API doesn't start.

## Consequences

- No table is added or changed through Django from here on. Its container still runs `migrate`, which has nothing to do.
- The API's database user needs to create and alter tables, in production too.
- MySQL can't roll back a schema change, so a migration that fails partway is repaired by hand.
- An empty database gets its tables from the API. Django can't be pointed at one: its own history would be empty, and it would try to create the tables again.
