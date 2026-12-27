# The API owns the schema and its migrations

Status: accepted. Replaces the schema half of [ADR 0001](0001-django-retains-schema-and-auth.md).

Django owned the MySQL schema through its migrations, so every new table needed a Django release, and the integration tests needed a running Django to build their database. Django can't be turned off while that is so. The API already describes most of the schema in Drizzle, so Drizzle Kit writes the migrations and the API applies them.

- **Where they live:** `apps/api/drizzle`. How to add one is in [`src/database/README.md`](../../apps/api/src/database/README.md).
- **Baseline:** `0000_baseline.sql` is the whole schema Django's migrations build, table for table, including the ones only Django uses. It is hand-assembled from `SHOW CREATE TABLE`, because the Drizzle schema leaves out tables the API doesn't read, full-text indexes, generated columns, and Django's constraint names.
- **Databases that already exist** (production, local copies) never run the baseline. `migrate.ts` sees Django's migration history, checks that its last migration was applied, and records the baseline as done.
- **When they run:** the API container applies new migrations before it starts the server, as Django's container does. If one fails, the API doesn't start.

## How production differs from the baseline

Compared on 2026-12-25 with a structure-only copy of production. Every baseline table is there, with the same columns, types, and unique keys. The differences are older than these migrations, and only the first has a migration:

- **Text encoding.** 39 tables are `latin1` and 13 are `utf8mb3`; the baseline is all `utf8mb4`. Production refuses text that these can't hold, such as an emoji in a contact message. `0001_utf8mb4_tables` converts all of them except the unused `points_playerpoints`.
- **`register_player.profile_picture_id`** has an index but no foreign key.
- **`scores_eventscore.is_net`** has a default of 0.
- **Names:** the `tag_id` indexes on `documents_documenttag` and `documents_phototag` end in `documents_tag_id`, not `content_tag_id`. `django_admin_log` lacks a check constraint.
- **Extra tables:** nine `django_celery_*` tables and `points_playerpoints`. `0002_drop_unused_tables` drops them, along with the 16 baseline tables that nothing uses now that Django is retired.
- **Stored procedures:** twelve, which no migration creates. There are no triggers or scheduled events.

## Consequences

- No table is added or changed through Django from here on. Its container still runs `migrate`, which has nothing to do.
- The API's database user needs to create, alter, and drop tables, in production too.
- MySQL can't roll back a schema change, so a migration that fails partway is repaired by hand.
- An empty database gets its tables from the API. Django can't be pointed at one: its own history would be empty, and it would try to create the tables again.
