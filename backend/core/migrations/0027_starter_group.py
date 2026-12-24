from django.db import migrations

# The Starter role (docs/adr/0003-admin-roles.md). Must match ADMIN_ROLE_GROUPS in packages/domain.
STARTER_GROUP = "Starter"


def create_group(apps, schema_editor):
    apps.get_model("auth", "Group").objects.get_or_create(name=STARTER_GROUP)


def delete_group(apps, schema_editor):
    apps.get_model("auth", "Group").objects.filter(name=STARTER_GROUP).delete()


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0026_payout_snooze"),
        ("auth", "0012_alter_user_first_name_max_length"),
    ]

    operations = [migrations.RunPython(create_group, delete_group)]
