import uuid

from django.conf import settings
from django.db import models


class FinanceBlogPost(models.Model):
    """DB-driven daily finance news, inflation, GST & policy impact blogs (Pro-gated)."""

    class ImpactLevel(models.TextChoices):
        HIGH = "high", "High Impact"
        MEDIUM = "medium", "Moderate Impact"
        INFO = "info", "Good to Know"

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    slug = models.SlugField(max_length=120, unique=True)
    title = models.CharField(max_length=200)
    category = models.CharField(max_length=48, default="Inflation")
    impact_level = models.CharField(
        max_length=16,
        choices=ImpactLevel.choices,
        default=ImpactLevel.MEDIUM,
    )
    # Teaser is visible to Free & Plus so they understand why the article matters
    teaser = models.CharField(max_length=320)
    # Full content — returned ONLY for Pro subscribers or staff/admin
    body = models.TextField()
    wallet_impact = models.JSONField(default=list, blank=True)  # ["Vegetables may rise 6-8%", ...]
    action_tips = models.JSONField(default=list, blank=True)  # ["Shift discretionary spend...", ...]
    source_name = models.CharField(max_length=100, blank=True, default="Finubria Research")
    effective_date = models.DateField(null=True, blank=True)
    is_pro_only = models.BooleanField(default=True)
    is_published = models.BooleanField(default=True)
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="finance_blogs",
    )
    published_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "finance_blog_post"
        ordering = ["-published_at"]
        indexes = [
            models.Index(fields=["is_published", "category"], name="blog_pub_cat_idx"),
        ]

    def __str__(self) -> str:
        return f"[{self.category}] {self.title}"
