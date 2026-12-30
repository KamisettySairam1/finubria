from django.contrib import admin

from .models import FinanceBlogPost


@admin.register(FinanceBlogPost)
class FinanceBlogPostAdmin(admin.ModelAdmin):
    list_display = ("title", "category", "impact_level", "is_pro_only", "is_published", "published_at")
    list_filter = ("category", "impact_level", "is_pro_only", "is_published")
    search_fields = ("title", "teaser", "body")
    prepopulated_fields = {"slug": ("title",)}
