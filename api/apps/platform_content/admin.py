from django.contrib import admin

from .models import AppInfoSection, ContentTranslation, FaqItem, ReleaseNote


@admin.register(ReleaseNote)
class ReleaseNoteAdmin(admin.ModelAdmin):
    list_display = ("version", "title", "released_at", "is_latest", "is_published", "sort_order")
    list_filter = ("is_latest", "is_published")
    search_fields = ("version", "title", "summary")
    ordering = ("-is_latest", "sort_order", "-released_at")


@admin.register(AppInfoSection)
class AppInfoSectionAdmin(admin.ModelAdmin):
    list_display = ("section_key", "version", "title", "effective_date", "is_published", "updated_at")
    search_fields = ("section_key", "title", "subtitle")


@admin.register(FaqItem)
class FaqItemAdmin(admin.ModelAdmin):
    list_display = ("category", "question", "sort_order", "is_published")
    list_filter = ("category", "is_published")
    search_fields = ("question", "answer", "keywords")
    ordering = ("sort_order", "category")


@admin.register(ContentTranslation)
class ContentTranslationAdmin(admin.ModelAdmin):
    list_display = ("entity_type", "entity_id", "field_name", "language_code", "provider", "updated_at")
    list_filter = ("language_code", "entity_type", "provider")
    search_fields = ("entity_id", "translated_text", "source_text")
