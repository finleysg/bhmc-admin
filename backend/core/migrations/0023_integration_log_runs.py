from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [
        ("core", "0022_library_folder_roles"),
    ]

    operations = [
        migrations.AddField(
            model_name="golfgeniusintegrationlog",
            name="run_id",
            field=models.CharField(
                blank=True, max_length=36, null=True, unique=True, verbose_name="Run ID"
            ),
        ),
        migrations.AddField(
            model_name="golfgeniusintegrationlog",
            name="status",
            field=models.CharField(default="complete", max_length=10, verbose_name="Status"),
        ),
        migrations.AddField(
            model_name="golfgeniusintegrationlog",
            name="progress",
            field=models.JSONField(blank=True, null=True, verbose_name="Progress"),
        ),
        migrations.AddField(
            model_name="golfgeniusintegrationlog",
            name="finished_at",
            field=models.DateTimeField(blank=True, null=True, verbose_name="Finished"),
        ),
        migrations.RunSQL(
            "UPDATE core_golfgeniusintegrationlog SET status = 'error' WHERE is_successful = 0",
            reverse_sql=migrations.RunSQL.noop,
        ),
    ]
