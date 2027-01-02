import uuid

from django.conf import settings
from django.db import models
from django.db.models import F, Q

from apps.core.identifiers import next_seq_and_display_id


class MutualAgreement(models.Model):
    """Dual-approval record for physical or virtual peer-to-peer transactions.
    Status becomes 'mutually_agreed' ONLY once both parties approve.
    """

    class Mode(models.TextChoices):
        PHYSICAL = "physical", "Physical (Cash / In-person)"
        VIRTUAL = "virtual", "Virtual (UPI / Bank / Online)"

    class Direction(models.TextChoices):
        INITIATOR_PAID = "initiator_paid", "I paid / lent to them"
        COUNTERPARTY_PAID = "counterparty_paid", "They paid / lent to me"

    class Status(models.TextChoices):
        PENDING = "pending", "Pending approval"
        MUTUALLY_AGREED = "mutually_agreed", "Mutually agreed"
        REJECTED = "rejected", "Rejected"
        CANCELLED = "cancelled", "Cancelled"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    seq_id = models.PositiveBigIntegerField(null=True, blank=True, unique=True, editable=False)
    display_id = models.CharField(max_length=24, blank=True, default="", unique=True)
    initiator = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="initiated_agreements",
    )
    counterparty = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.PROTECT,
        related_name="received_agreements",
        null=True,
        blank=True,
    )
    is_external = models.BooleanField(default=False)
    external_name = models.CharField(max_length=120, blank=True, default="")
    external_pan_encrypted = models.TextField(blank=True, default="", editable=False)
    external_pan_masked = models.CharField(max_length=20, blank=True, default="")
    external_description = models.TextField(blank=True, default="")
    external_photo_encrypted = models.TextField(blank=True, default="", editable=False)
    external_photo_mime = models.CharField(max_length=40, blank=True, default="")
    title = models.CharField(max_length=140)
    agreement_mode = models.CharField(max_length=16, choices=Mode.choices, default=Mode.VIRTUAL)
    direction = models.CharField(max_length=24, choices=Direction.choices, default=Direction.INITIATOR_PAID)
    amount = models.DecimalField(max_digits=14, decimal_places=2)
    currency = models.CharField(max_length=3, default="INR")
    transaction_date = models.DateField()
    terms = models.TextField(blank=True, default="")
    reference_note = models.CharField(max_length=180, blank=True, default="")
    status = models.CharField(max_length=20, choices=Status.choices, default=Status.PENDING)
    initiator_approved_at = models.DateTimeField(null=True, blank=True)
    counterparty_approved_at = models.DateTimeField(null=True, blank=True)
    rejection_reason = models.CharField(max_length=300, blank=True, default="")
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "mutual_agreement"
        ordering = ["-created_at"]
        constraints = [
            models.CheckConstraint(
                condition=Q(is_external=True) | ~Q(initiator=F("counterparty")),
                name="mutual_agr_distinct_users",
            ),
            models.CheckConstraint(condition=Q(amount__gt=0), name="mutual_agr_amount_pos"),
        ]

    def save(self, *args, **kwargs):
        if self.seq_id is None:
            self.seq_id, self.display_id = next_seq_and_display_id(MutualAgreement, "MA", pad=5)
        super().save(*args, **kwargs)
