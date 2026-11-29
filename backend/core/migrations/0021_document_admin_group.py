from django.db import migrations

# The Document Admin role (docs/adr/0007-document-library.md). Must match ADMIN_ROLE_GROUPS in packages/domain.
DOCUMENT_ADMIN_GROUP = "Document Admin"


def create_group(apps, schema_editor):
    apps.get_model("auth", "Group").objects.get_or_create(name=DOCUMENT_ADMIN_GROUP)


def delete_group(apps, schema_editor):
    apps.get_model("auth", "Group").objects.filter(name=DOCUMENT_ADMIN_GROUP).delete()


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0020_library_live_names"),
        ("auth", "0012_alter_user_first_name_max_length"),
    ]

    operations = [migrations.RunPython(create_group, delete_group)]
