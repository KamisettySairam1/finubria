from django.urls import path
from rest_framework.routers import DefaultRouter

from .views import LoanToggleMonthView, LoanViewSet

app_name = "loans"

router = DefaultRouter()
router.register("", LoanViewSet, basename="loan")
urlpatterns = [
    path("<uuid:loan_id>/toggle-month/", LoanToggleMonthView.as_view(), name="loan-toggle-month"),
    *router.urls,
]
