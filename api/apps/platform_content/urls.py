from django.urls import path

from .views import (
    AcceptTermsView,
    FaqListView,
    GlobalSearchView,
    InfoSectionView,
    ReleaseNotesView,
    TranslateDynamicView,
    TranslationBundleView,
)

app_name = "platform_content"

urlpatterns = [
    path("release-notes/", ReleaseNotesView.as_view(), name="release-notes"),
    path("pages/terms/accept/", AcceptTermsView.as_view(), name="terms-accept"),
    path("pages/<str:section_key>/", InfoSectionView.as_view(), name="info-section"),
    path("faqs/", FaqListView.as_view(), name="faqs"),
    path("translations/", TranslationBundleView.as_view(), name="translations"),
    path("translate/", TranslateDynamicView.as_view(), name="translate"),
    path("search/", GlobalSearchView.as_view(), name="global-search"),
]
