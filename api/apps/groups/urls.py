from django.urls import path
from rest_framework.routers import DefaultRouter

from .views import (
    GroupContributionViewSet,
    GroupInviteLinkView,
    GroupInviteMemberView,
    GroupJoinByTokenView,
    GroupMemberRemoveView,
    GroupMembersView,
    GroupMessageAttachmentView,
    GroupMessagesView,
    GroupViewSet,
)

app_name = "groups"

router = DefaultRouter()
router.register("contributions", GroupContributionViewSet, basename="contribution")
router.register("", GroupViewSet, basename="group")

urlpatterns = [
    path("join/<str:token>/", GroupJoinByTokenView.as_view(), name="group-join-token"),
    path("<uuid:group_id>/invite-link/", GroupInviteLinkView.as_view(), name="group-invite-link"),
    path("<uuid:group_id>/members/", GroupMembersView.as_view(), name="group-members"),
    path("<uuid:group_id>/members/<uuid:member_id>/", GroupMemberRemoveView.as_view(), name="group-member-remove"),
    path("<uuid:group_id>/messages/", GroupMessagesView.as_view(), name="group-messages"),
    path(
        "<uuid:group_id>/messages/<uuid:message_id>/attachment/",
        GroupMessageAttachmentView.as_view(),
        name="group-message-attachment",
    ),
    path("<uuid:group_id>/invite/", GroupInviteMemberView.as_view(), name="group-invite"),
    *router.urls,
]
