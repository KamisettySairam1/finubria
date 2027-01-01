from django.urls import path

from .views import (
    SplitExpenseCreateView,
    SplitGroupListCreateView,
    SplitGroupMemberAddView,
    SplitSettleView,
)

app_name = "splits"

urlpatterns = [
    path("", SplitGroupListCreateView.as_view(), name="list-create"),
    path("<uuid:group_id>/members/", SplitGroupMemberAddView.as_view(), name="add-member"),
    path("<uuid:group_id>/expenses/", SplitExpenseCreateView.as_view(), name="add-expense"),
    path("<uuid:group_id>/settle/", SplitSettleView.as_view(), name="settle"),
]
