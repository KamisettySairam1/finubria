from django.urls import path

from .views import (
    MutualAgreementListCreateView,
    MutualAgreementPhotoView,
    MutualAgreementRespondView,
)

app_name = "agreements"

urlpatterns = [
    path("", MutualAgreementListCreateView.as_view(), name="list-create"),
    path("<uuid:agreement_id>/respond/", MutualAgreementRespondView.as_view(), name="respond"),
    path("<uuid:agreement_id>/photo/", MutualAgreementPhotoView.as_view(), name="photo"),
]
