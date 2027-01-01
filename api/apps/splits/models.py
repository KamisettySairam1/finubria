import uuid

from django.conf import settings
from django.db import models
from django.db.models import Q


class SplitGroup(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="owned_split_groups",
    )
    name = models.CharField(max_length=120)
    description = models.CharField(max_length=240, blank=True, default="")
    currency = models.CharField(max_length=3, default="INR")
    invite_token = models.CharField(max_length=40, blank=True, default="", db_index=True)
    is_deleted = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "split_group"
        ordering = ["-updated_at"]


class SplitMember(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    group = models.ForeignKey(
        SplitGroup,
        on_delete=models.CASCADE,
        related_name="members",
    )
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="split_memberships",
    )
    display_name = models.CharField(max_length=100)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "split_member"
        ordering = ["created_at"]


class SplitExpense(models.Model):
    class SplitType(models.TextChoices):
        EQUAL = "equal", "Equal"
        EXACT = "exact", "Exact amounts"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    group = models.ForeignKey(
        SplitGroup,
        on_delete=models.CASCADE,
        related_name="expenses",
    )
    paid_by = models.ForeignKey(
        SplitMember,
        on_delete=models.CASCADE,
        related_name="expenses_paid",
    )
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        related_name="created_split_expenses",
    )
    description = models.CharField(max_length=180)
    amount = models.DecimalField(max_digits=14, decimal_places=2)
    split_type = models.CharField(max_length=12, choices=SplitType.choices, default=SplitType.EQUAL)
    is_settlement = models.BooleanField(default=False)
    expense_date = models.DateField()
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        db_table = "split_expense"
        ordering = ["-expense_date", "-created_at"]
        constraints = [
            models.CheckConstraint(condition=Q(amount__gt=0), name="split_expense_amount_pos"),
        ]


class SplitShare(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    expense = models.ForeignKey(
        SplitExpense,
        on_delete=models.CASCADE,
        related_name="shares",
    )
    member = models.ForeignKey(
        SplitMember,
        on_delete=models.CASCADE,
        related_name="shares",
    )
    owed_amount = models.DecimalField(max_digits=14, decimal_places=2)

    class Meta:
        db_table = "split_share"
        constraints = [
            models.CheckConstraint(condition=Q(owed_amount__gte=0), name="split_share_non_neg"),
        ]
