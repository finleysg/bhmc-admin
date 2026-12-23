from django.db import migrations, models


def retire_paid(apps, schema_editor):
    """Paid becomes Delivered for cash payouts and Posted for the rest (pro shop credit)."""
    TournamentResult = apps.get_model("events", "TournamentResult")
    paid = TournamentResult.objects.filter(payout_status="Paid")
    paid.filter(payout_type="Cash").update(payout_status="Delivered")
    paid.update(payout_status="Posted")


def restore_paid(apps, schema_editor):
    TournamentResult = apps.get_model("events", "TournamentResult")
    TournamentResult.objects.filter(payout_status__in=["Posted", "Delivered"]).update(
        payout_status="Paid"
    )


class Migration(migrations.Migration):
    dependencies = [
        ("events", "0029_tournament_gg_spec_id"),
    ]

    operations = [
        migrations.AlterField(
            model_name="tournamentresult",
            name="payout_status",
            field=models.CharField(
                blank=True,
                choices=[
                    ("Pending", "Pending"),
                    ("Confirmed", "Confirmed"),
                    ("Posted", "Posted"),
                    ("Delivered", "Delivered"),
                ],
                max_length=10,
                null=True,
                verbose_name="Payout Status",
            ),
        ),
        migrations.RunPython(retire_paid, restore_paid),
    ]
