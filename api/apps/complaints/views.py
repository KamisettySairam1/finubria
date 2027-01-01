import logging

from django.conf import settings
from django.db import transaction
from rest_framework import permissions, serializers, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.core.email_service import send_app_email
from apps.core.encryption import decrypt_text, encrypt_text
from apps.notifications.services import create_notification

from .models import UserFeedback, UserReport

logger = logging.getLogger(__name__)


class UserReportSerializer(serializers.ModelSerializer):
    description = serializers.CharField(max_length=2500, write_only=True)
    description_text = serializers.SerializerMethodField()

    class Meta:
        model = UserReport
        fields = [
            "id",
            "seq_id",
            "display_id",
            "category",
            "severity",
            "target_type",
            "target_id",
            "target_display_id",
            "subject",
            "description",
            "description_text",
            "additional_points",
            "status",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["id", "seq_id", "display_id", "description_text", "status", "created_at", "updated_at"]

    def get_description_text(self, obj):
        return decrypt_text(obj.description_encrypted)

    def validate_additional_points(self, value):
        if not isinstance(value, list):
            return []
        return [str(item).strip()[:200] for item in value[:10] if str(item).strip()]

    def create(self, validated_data):
        plaintext = validated_data.pop("description")
        return UserReport.objects.create(
            description_encrypted=encrypt_text(plaintext.strip()),
            **validated_data,
        )


class UserReportListCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        reports = UserReport.objects.filter(reporter=request.user)[:50]
        return Response(UserReportSerializer(reports, many=True).data)

    @transaction.atomic
    def post(self, request):
        serializer = UserReportSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        report = serializer.save(reporter=request.user)
        create_notification(
            request.user,
            kind="report",
            title=f"Complaint received: {report.display_id}",
            message=f"Our trust & safety team received your report ({report.get_category_display()}). Status: Open.",
            action_path="/settings",
            entity_type="report",
            entity_display_id=report.display_id,
        )
        return Response(UserReportSerializer(report).data, status=status.HTTP_201_CREATED)


class UserFeedbackSerializer(serializers.ModelSerializer):
    class Meta:
        model = UserFeedback
        fields = [
            "id",
            "feature_area",
            "feedback_type",
            "message",
            "contact_email",
            "page_path",
            "emailed",
            "created_at",
        ]
        read_only_fields = ["id", "emailed", "created_at"]


class UserFeedbackCreateView(APIView):
    """Stores feedback in PostgreSQL and forwards it to Finubria official email.
    Allows anonymous submissions (e.g. from Login/Register screen) too.
    """

    permission_classes = [permissions.AllowAny]

    def post(self, request):
        serializer = UserFeedbackSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        reporter = request.user if request.user.is_authenticated else None
        contact_email = serializer.validated_data.get("contact_email") or (
            reporter.email if reporter and reporter.email else ""
        )
        feedback = serializer.save(reporter=reporter, contact_email=contact_email)

        official_email = (
            getattr(settings, "FEEDBACK_RECEIVER_EMAIL", "")
            or getattr(settings, "DEFAULT_FROM_EMAIL", "")
            or "finubriaofficial@gmail.com"
        ).strip()
        if official_email.endswith(".local"):
            official_email = "finubriaofficial@gmail.com"

        reporter_label = (
            f"{reporter.username} ({reporter.email or 'no email'})"
            if reporter
            else f"Guest ({contact_email or 'no email'})"
        )
        subject = f"[Finubria Feedback] {feedback.get_feedback_type_display()} — {feedback.feature_area}"
        body = (
            f"New feedback submitted in Finubria\n"
            f"-----------------------------------\n"
            f"From: {reporter_label}\n"
            f"Feature / Area: {feedback.feature_area}\n"
            f"Type: {feedback.get_feedback_type_display()}\n"
            f"Page: {feedback.page_path or '—'}\n\n"
            f"Message:\n{feedback.message}\n"
        )
        emailed = False
        try:
            send_app_email(subject=subject, message=body, recipient_list=[official_email])
            emailed = True
            feedback.emailed = True
            feedback.save(update_fields=["emailed"])
        except Exception as exc:
            logger.warning("Could not email feedback %s: %s", feedback.id, exc)

        return Response(
            {
                "id": str(feedback.id),
                "emailed": emailed,
                "detail": "Thank you! Your feedback was saved and shared with the Finubria team.",
            },
            status=status.HTTP_201_CREATED,
        )
