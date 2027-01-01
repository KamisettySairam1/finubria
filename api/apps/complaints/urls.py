from django.urls import path

from .views import UserFeedbackCreateView, UserReportListCreateView

app_name = "complaints"

urlpatterns = [
    path("", UserReportListCreateView.as_view(), name="list-create"),
    path("feedback/", UserFeedbackCreateView.as_view(), name="feedback-create"),
]
