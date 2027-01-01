from django.urls import path

from .views import (
    AgentDirectoryView,
    AgentReviewsView,
    ApplyRecoveryRequestView,
    MyAgentProfileView,
    MyAgreementsView,
    RecoveryRequestListCreateView,
    UpdateAgreementStatusView,
)

app_name = "recovery"

urlpatterns = [
    path("agent-profile/", MyAgentProfileView.as_view(), name="my-agent-profile"),
    path("agents/", AgentDirectoryView.as_view(), name="agent-directory"),
    path("agents/<uuid:agent_id>/reviews/", AgentReviewsView.as_view(), name="agent-reviews"),
    path("requests/", RecoveryRequestListCreateView.as_view(), name="requests"),
    path(
        "requests/<uuid:request_id>/apply/",
        ApplyRecoveryRequestView.as_view(),
        name="request-apply",
    ),
    path("agreements/", MyAgreementsView.as_view(), name="agreements"),
    path(
        "agreements/<uuid:agreement_id>/status/",
        UpdateAgreementStatusView.as_view(),
        name="agreement-status",
    ),
]
