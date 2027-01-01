from django.urls import path

from .views import (
    SplitExpenseCreateView,
    SplitGroupInviteLinkView,
    SplitGroupJoinByTokenView,
    SplitGroupListCreateView,
    SplitGroupMemberAddView,
    SplitSettleView,
)

app_name = "splits"

urlpatterns = [
    path("", SplitGroupListCreateView.as_view(), name="list-create"),
    path("join/<str:token>/", SplitGroupJoinByTokenView.as_view(), name="join-token"),
    path("<uuid:group_id>/invite-link/", SplitGroupInviteLinkView.as_view(), name="invite-link"),
    path("<uuid:group_id>/members/", SplitGroupMemberAddView.as_view(), name="add-member"),
    path("<uuid:group_id>/expenses/", SplitExpenseCreateView.as_view(), name="add-expense"),
    path("<uuid:group_id>/settle/", SplitSettleView.as_view(), name="settle"),
]
