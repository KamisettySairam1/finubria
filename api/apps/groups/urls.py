from django.urls import path
from rest_framework.routers import DefaultRouter

from .views import (
    GroupContributionViewSet,
    GroupInviteMemberView,
    GroupMessageAttachmentView,
    GroupMessagesView,
    GroupViewSet,
)

app_name = "groups"

router = DefaultRouter()
router.register("contributions", GroupContributionViewSet, basename="contribution")
router.register("", GroupViewSet, basename="group")

urlpatterns = [
    path("<uuid:group_id>/messages/", GroupMessagesView.as_view(), name="group-messages"),
    path(
        "<uuid:group_id>/messages/<uuid:message_id>/attachment/",
        GroupMessageAttachmentView.as_view(),
        name="group-message-attachment",
    ),
    path("<uuid:group_id>/invite/", GroupInviteMemberView.as_view(), name="group-invite"),
    *router.urls,
]
