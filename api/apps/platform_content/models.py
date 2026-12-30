import uuid

from django.db import models


class ReleaseNote(models.Model):
    """DB-driven release notes (mobile-app/OS update style), ready for CI/CD automation."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    version = models.CharField(max_length=32, unique=True)
    title = models.CharField(max_length=160)
    summary = models.TextField(blank=True, default="")
    # JSON list of {"type": "new" | "improved" | "fixed" | "security", "text": "..."}
    changes = models.JSONField(default=list, blank=True)
    released_at = models.DateField()
    is_latest = models.BooleanField(default=False)
    is_published = models.BooleanField(default=True)
    sort_order = models.PositiveIntegerField(default=100)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "release_note"
        ordering = ["-is_latest", "sort_order", "-released_at"]

    def __str__(self) -> str:
        return f"{self.version} — {self.title}"


class AppInfoSection(models.Model):
    """DB-driven application pages such as About Us and Terms & Conditions."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    section_key = models.CharField(max_length=64, unique=True)  # e.g. "about", "terms"
    version = models.CharField(max_length=32, default="1.0")
    title = models.CharField(max_length=180)
    subtitle = models.CharField(max_length=300, blank=True, default="")
    # Structured list of {"heading": "...", "body": "...", "highlight": false}
    sections = models.JSONField(default=list, blank=True)
    # Extra flexible config: partner name, URL, contact, highlights, etc.
    metadata = models.JSONField(default=dict, blank=True)
    effective_date = models.DateField(null=True, blank=True)
    is_published = models.BooleanField(default=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "app_info_section"
        ordering = ["section_key"]

    def __str__(self) -> str:
        return f"{self.section_key} (v{self.version})"


class FaqItem(models.Model):
    """DB-driven FAQ entries searchable globally and displayed inside Profile -> FAQs."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    slug = models.SlugField(max_length=96, unique=True)
    category = models.CharField(max_length=64, default="General")
    question = models.CharField(max_length=240)
    answer = models.TextField()
    icon = models.CharField(max_length=16, blank=True, default="❓")
    keywords = models.CharField(max_length=300, blank=True, default="")
    sort_order = models.PositiveIntegerField(default=100)
    is_published = models.BooleanField(default=True)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "faq_item"
        ordering = ["sort_order", "category", "question"]

    def __str__(self) -> str:
        return f"[{self.category}] {self.question}"


class ContentTranslation(models.Model):
    """Stores translated dynamic database content so switching languages pairs static
    JSON locale bundles with permanently cached DB translations (zero latency).
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    entity_type = models.CharField(max_length=48)  # faq, release_note, app_info, post, etc.
    entity_id = models.CharField(max_length=80)
    field_name = models.CharField(max_length=64)
    language_code = models.CharField(max_length=12)  # en, hi, te, ta, es
    source_language = models.CharField(max_length=12, default="en")
    source_text = models.TextField(blank=True, default="")
    translated_text = models.TextField()
    provider = models.CharField(max_length=32, default="manual")  # seed | gemini | dictionary | manual
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        db_table = "content_translation"
        constraints = [
            models.UniqueConstraint(
                fields=["entity_type", "entity_id", "field_name", "language_code"],
                name="unique_content_translation_key",
            ),
        ]
        indexes = [
            models.Index(
                fields=["language_code", "entity_type"],
                name="content_tr_lang_type_idx",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.entity_type}:{self.entity_id}.{self.field_name} [{self.language_code}]"
