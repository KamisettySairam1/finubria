import uuid

from django.conf import settings
from django.db import models


class Note(models.Model):
    """User-owned mobile-style note with unlimited body length and plan-based count limits."""

    class Color(models.TextChoices):
        DEFAULT = "default", "Default"
        AMBER = "amber", "Amber"
        MINT = "mint", "Mint"
        SKY = "sky", "Sky"
        LAVENDER = "lavender", "Lavender"
        ROSE = "rose", "Rose"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="personal_notes",
    )
    title = models.CharField(max_length=200, blank=True, default="")
    # Unbounded Postgres TEXT field — no character limit on note body.
    body = models.TextField(blank=True, default="")
    color = models.CharField(
        max_length=20,
        choices=Color.choices,
        default=Color.DEFAULT,
    )
    is_pinned = models.BooleanField(default=False)
    is_deleted = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "personal_note"
        ordering = ["-is_pinned", "-updated_at"]
        indexes = [
            models.Index(
                fields=["user", "is_deleted", "-is_pinned", "-updated_at"],
                name="pnote_user_list_idx",
            ),
        ]

    def __str__(self) -> str:
        label = (self.title or self.body[:40] or "Untitled note").strip()
        return f"{self.user.username}: {label}"
