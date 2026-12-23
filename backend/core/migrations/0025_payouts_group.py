from django.db import migrations

# The Payouts role (docs/adr/0003-admin-roles.md). Must match ADMIN_ROLE_GROUPS in packages/domain.
PAYOUTS_GROUP = "Payouts"


def create_group(apps, schema_editor):
    apps.get_model("auth", "Group").objects.get_or_create(name=PAYOUTS_GROUP)


def delete_group(apps, schema_editor):
    apps.get_model("auth", "Group").objects.filter(name=PAYOUTS_GROUP).delete()


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0024_library_publication"),
        ("auth", "0012_alter_user_first_name_max_length"),
    ]

    operations = [migrations.RunPython(create_group, delete_group)]
