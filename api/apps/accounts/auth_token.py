"""Signed Bearer token auth backed by UserSession.

Allows Finubria to work identically in browsers that block third-party cookies
(Apple iOS Safari/Chrome ITP, Chrome Incognito, Brave) AND future mobile apps,
while keeping full backwards compatibility with Django cookie sessions.
"""

from __future__ import annotations

from datetime import timedelta

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.signing import BadSignature, SignatureExpired, TimestampSigner
from django.utils import timezone
from rest_framework import authentication, exceptions

from .models import UserSession

AUTH_TOKEN_SALT = "app-auth-token-v1"


def _max_age_seconds() -> int:
    return max(1, int(getattr(settings, "SESSION_MAX_AGE_DAYS", 3))) * 24 * 60 * 60


def issue_auth_token(user, session_key_hash: str) -> str:
    """Create a signed token bound to a specific User and UserSession row."""
    signer = TimestampSigner(salt=AUTH_TOKEN_SALT)
    return signer.sign(f"{user.pk}:{session_key_hash}")


def extract_bearer_token(request) -> str | None:
    header = request.META.get("HTTP_AUTHORIZATION") or ""
    if not header.startswith("Bearer "):
        return None
    token = header[7:].strip()
    return token or None


def get_current_session_hash(request) -> str:
    """Return the active UserSession key hash for either Bearer or Cookie auth."""
    auth_obj = getattr(request, "auth", None)
    if isinstance(auth_obj, UserSession):
        return auth_obj.session_key_hash
    session_obj = getattr(request, "session", None)
    session_key = getattr(session_obj, "session_key", None) if session_obj else None
    if session_key:
        from .session_service import hash_value

        return hash_value(session_key)
    return ""


class SignedTokenAuthentication(authentication.BaseAuthentication):
    """DRF authentication class verifying `Authorization: Bearer <token>` against UserSession.

    Returns None when no Bearer header is present so DRF falls through cleanly to
    SessionAuthentication for existing cookie-based users.
    """

    def authenticate(self, request):
        token = extract_bearer_token(request)
        if not token:
            return None

        from .middleware import get_session_end_message
        from .session_service import revoke_user_session

        signer = TimestampSigner(salt=AUTH_TOKEN_SALT)
        try:
            payload = signer.unsign(token, max_age=_max_age_seconds())
        except SignatureExpired:
            msg = get_session_end_message("expired")
            request.ds_session_end_reason = "expired"
            request.ds_session_end_message = msg
            raise exceptions.AuthenticationFailed(msg)
        except BadSignature:
            msg = get_session_end_message("default")
            request.ds_session_end_reason = "default"
            request.ds_session_end_message = msg
            raise exceptions.AuthenticationFailed(msg)

        if ":" not in payload:
            raise exceptions.AuthenticationFailed(get_session_end_message("default"))

        uid_str, key_hash = payload.split(":", 1)
        try:
            uid = int(uid_str)
        except ValueError:
            raise exceptions.AuthenticationFailed(get_session_end_message("default"))

        record = (
            UserSession.objects.select_related("user")
            .filter(user_id=uid, session_key_hash=key_hash)
            .first()
        )
        if record is None:
            msg = get_session_end_message("default")
            request.ds_session_end_reason = "default"
            request.ds_session_end_message = msg
            raise exceptions.AuthenticationFailed(msg)

        now = timezone.now()
        if not record.is_active:
            reason = record.revoked_reason or "remote_signout"
            msg = get_session_end_message(reason)
            request.ds_session_end_reason = reason
            request.ds_session_end_message = msg
            raise exceptions.AuthenticationFailed(msg)

        if record.expires_at <= now:
            revoke_user_session(record, reason="expired")
            msg = get_session_end_message("expired")
            request.ds_session_end_reason = "expired"
            request.ds_session_end_message = msg
            raise exceptions.AuthenticationFailed(msg)

        user = record.user
        if not user.is_active or not user.is_current or user.is_deleted:
            msg = get_session_end_message("default")
            request.ds_session_end_reason = "default"
            request.ds_session_end_message = msg
            raise exceptions.AuthenticationFailed(msg)

        # Keep last_seen_at fresh without hammering the DB on every request
        if (now - record.last_seen_at) >= timedelta(seconds=60):
            record.last_seen_at = now
            record.save(update_fields=["last_seen_at"])

        return (user, record)

    def authenticate_header(self, request):
        return "Bearer"
