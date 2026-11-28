from django.db import migrations

# Names are unique within a folder among items not in Trash (docs/adr/0007-document-library.md).
# Virtual generated columns hold the folder (0 for the library root, since NULLs never collide
# in a unique index) and the lower-cased name while live (NULL in Trash). A binary collation
# matches the API's own check, which ignores case but not accents.
# The Django models don't declare these columns; only the database uses them.

FILE_SQL = """
ALTER TABLE core_libraryfile
  ADD COLUMN live_folder_key INT GENERATED ALWAYS AS (COALESCE(folder_id, 0)) VIRTUAL,
  ADD COLUMN live_name_key VARCHAR(255) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin
    GENERATED ALWAYS AS (IF(deleted_at IS NULL, LOWER(name), NULL)) VIRTUAL,
  ADD UNIQUE INDEX library_file_live_name (live_folder_key, live_name_key)
"""

FOLDER_SQL = """
ALTER TABLE core_libraryfolder
  ADD COLUMN live_parent_key INT GENERATED ALWAYS AS (COALESCE(parent_id, 0)) VIRTUAL,
  ADD COLUMN live_name_key VARCHAR(200) CHARACTER SET utf8mb4 COLLATE utf8mb4_bin
    GENERATED ALWAYS AS (IF(deleted_at IS NULL, LOWER(name), NULL)) VIRTUAL,
  ADD UNIQUE INDEX library_folder_live_name (live_parent_key, live_name_key)
"""


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0019_document_library"),
    ]

    operations = [
        migrations.RunSQL(
            FILE_SQL,
            "ALTER TABLE core_libraryfile DROP INDEX library_file_live_name, "
            "DROP COLUMN live_name_key, DROP COLUMN live_folder_key",
        ),
        migrations.RunSQL(
            FOLDER_SQL,
            "ALTER TABLE core_libraryfolder DROP INDEX library_folder_live_name, "
            "DROP COLUMN live_name_key, DROP COLUMN live_parent_key",
        ),
    ]
