from django.db.models import Q
from rest_framework import permissions, viewsets
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from apps.subscriptions.services import get_or_create_user_subscription
from .models import Note
from .serializers import NoteSerializer


def _note_usage_payload(user) -> dict:
    sub = get_or_create_user_subscription(user)
    used = Note.objects.filter(user=user, is_deleted=False).count()
    if sub and sub.plan:
        max_notes = int(sub.plan.max_notes or 0)
        plan_name = sub.plan.name
        plan_slug = sub.plan.slug
    else:
        max_notes = 10
        plan_name = "Free"
        plan_slug = "free"
    is_unlimited = max_notes == 0
    return {
        "used": used,
        "max_notes": max_notes,  # 0 = unlimited
        "is_unlimited": is_unlimited,
        "can_create": is_unlimited or used < max_notes,
        "remaining": None if is_unlimited else max(0, max_notes - used),
        "plan_name": plan_name,
        "plan_slug": plan_slug,
    }


class NoteViewSet(viewsets.ModelViewSet):
    serializer_class = NoteSerializer
    permission_classes = [permissions.IsAuthenticated]
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]
    pagination_class = None  # Mobile-style notes list shows all user notes + usage metadata

    def get_queryset(self):
        qs = Note.objects.filter(user=self.request.user, is_deleted=False)
        search = (self.request.query_params.get("q") or "").strip()
        if search:
            qs = qs.filter(Q(title__icontains=search) | Q(body__icontains=search))
        return qs.order_by("-is_pinned", "-updated_at")

    def list(self, request, *args, **kwargs):
        queryset = self.filter_queryset(self.get_queryset())
        serializer = self.get_serializer(queryset, many=True)
        return Response(
            {
                "results": serializer.data,
                "usage": _note_usage_payload(request.user),
            }
        )

    def perform_create(self, serializer):
        usage = _note_usage_payload(self.request.user)
        if not usage["can_create"]:
            raise PermissionDenied(
                f"Note limit reached for your {usage['plan_name']} plan "
                f"({usage['max_notes']} notes). Delete an old note or upgrade your plan to create more."
            )
        serializer.save(user=self.request.user, is_deleted=False)

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        self.perform_create(serializer)
        return Response(
            {
                "note": serializer.data,
                "usage": _note_usage_payload(request.user),
            },
            status=201,
        )

    def partial_update(self, request, *args, **kwargs):
        instance = self.get_object()
        serializer = self.get_serializer(instance, data=request.data, partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(
            {
                "note": serializer.data,
                "usage": _note_usage_payload(request.user),
            }
        )

    def destroy(self, request, *args, **kwargs):
        instance = self.get_object()
        instance.is_deleted = True
        instance.save(update_fields=["is_deleted", "updated_at"])
        return Response(
            {
                "deleted": True,
                "id": str(instance.id),
                "usage": _note_usage_payload(request.user),
            }
        )
