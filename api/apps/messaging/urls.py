from django.urls import path

from .views import (
    ChatMessageAttachmentView,
    ChatThreadListCreateView,
    ChatThreadMessagesView,
    ChatThreadSignalView,
    MemberLookupView,
    MessagingStatusView,
)

app_name = "messaging"

urlpatterns = [
    path("status/", MessagingStatusView.as_view(), name="status"),
    path("lookup/", MemberLookupView.as_view(), name="member-lookup"),
    path("threads/", ChatThreadListCreateView.as_view(), name="threads"),
    path(
        "threads/<uuid:thread_id>/signal/",
        ChatThreadSignalView.as_view(),
        name="thread-signal",
    ),
    path(
        "threads/<uuid:thread_id>/messages/",
        ChatThreadMessagesView.as_view(),
        name="thread-messages",
    ),
    path(
        "threads/<uuid:thread_id>/messages/<uuid:message_id>/attachment/",
        ChatMessageAttachmentView.as_view(),
        name="thread-message-attachment",
    ),
]
