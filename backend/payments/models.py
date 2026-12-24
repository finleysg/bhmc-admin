from django.contrib.auth.models import User
from django.db import models
from django.db.models import CASCADE, DO_NOTHING

from events.models import Event
from payments.managers import PaymentManager, RefundManager

NOTIFICATION_CHOICES = (
    ("A", "Admin"),
    ("N", "New Member"),
    ("R", "Returning Member"),
    ("C", "Signup Confirmation"),
    ("M", "Match Play"),
    ("U", "Update Registration"),
)

DIRECT_PAYMENT_METHODS = (
    ("Cash", "Cash"),
    ("Check", "Check"),
    ("Venmo", "Venmo"),
    ("Other", "Other"),
)


class Payment(models.Model):
    payment_code = models.CharField(verbose_name="Payment code", max_length=40)
    payment_key = models.CharField(verbose_name="Secret key", max_length=100, blank=True, null=True)
    payment_amount = models.DecimalField(
        verbose_name="Payment amount", max_digits=5, decimal_places=2, default=0.0
    )
    transaction_fee = models.DecimalField(
        verbose_name="Payment fees", max_digits=4, decimal_places=2, default=0.0
    )
    event = models.ForeignKey(
        verbose_name="Event", to=Event, related_name="payments", on_delete=DO_NOTHING
    )
    user = models.ForeignKey(verbose_name="User", to=User, on_delete=DO_NOTHING)
    notification_type = models.CharField(
        verbose_name="Notification type",
        max_length=1,
        choices=NOTIFICATION_CHOICES,
        blank=True,
        null=True,
    )
    confirmed = models.BooleanField(verbose_name="Confirmed", default=False)
    payment_date = models.DateTimeField(verbose_name="Payment date", auto_now_add=True, null=True)
    confirm_date = models.DateTimeField(verbose_name="Confirm date", blank=True, null=True)

    objects = PaymentManager()

    def __str__(self):
        return f"Payment {self.payment_code} ({self.user.last_name})"


class Refund(models.Model):
    payment = models.ForeignKey(
        verbose_name="Payment", to=Payment, related_name="refunds", on_delete=CASCADE
    )
    refund_code = models.CharField(verbose_name="Refund code", max_length=40, unique=True)
    refund_amount = models.DecimalField(
        verbose_name="Refund amount", max_digits=5, decimal_places=2, default=0.0
    )
    issuer = models.ForeignKey(verbose_name="Issuer", to=User, on_delete=DO_NOTHING)
    notes = models.TextField(verbose_name="Notes", blank=True, null=True)
    confirmed = models.BooleanField(verbose_name="Confirmed", default=False)
    refund_date = models.DateTimeField(verbose_name="Refund date", auto_now_add=True, null=True)

    objects = RefundManager()

    def __str__(self):
        return "Refund id {} ({})".format(
            self.refund_code, "Confirmed" if self.confirmed else "Not Confirmed"
        )


class DirectPayment(models.Model):
    """
    Money paid directly to the club or one of its people for an event, outside registration (cash,
    a check, a Venmo). Written by the NestJS API. It documents the money only: it never changes a registration or marks a fee paid. Mistakes are voided, not deleted.
    """

    event = models.ForeignKey(verbose_name="Event", to=Event, on_delete=DO_NOTHING)
    method = models.CharField(
        verbose_name="How it was paid", max_length=10, choices=DIRECT_PAYMENT_METHODS
    )
    amount = models.DecimalField(verbose_name="Amount", max_digits=7, decimal_places=2)
    paid_by = models.CharField(verbose_name="Who paid", max_length=100)
    note = models.CharField(verbose_name="What it was for", max_length=500)
    recorded_by = models.ForeignKey(
        verbose_name="Recorded by", to=User, on_delete=DO_NOTHING, related_name="+"
    )
    recorded_at = models.DateTimeField(verbose_name="Recorded at")
    voided_by = models.ForeignKey(
        verbose_name="Voided by",
        to=User,
        on_delete=DO_NOTHING,
        related_name="+",
        blank=True,
        null=True,
    )
    voided_at = models.DateTimeField(verbose_name="Voided at", blank=True, null=True)
    void_reason = models.CharField(
        verbose_name="Reason voided", max_length=500, blank=True, null=True
    )

    def __str__(self):
        return f"{self.method} {self.amount} for event {self.event_id}"
