"""Redis real-time signaling & pub/sub adapter for messaging.

When REDIS_URL is configured (e.g. Upstash Redis) and `redis` is installed:
- Publishes new chat events to `app:chat:<thread_id>`
- Updates a fast monotonic key `app:chat:ver:<thread_id>` so clients can check
  for new replies in <1ms without hitting PostgreSQL when idle.
Falls back seamlessly to PostgreSQL timestamps when Redis is not configured.
"""

from __future__ import annotations

import json
import time

from django.conf import settings

_CLIENT = None
_CLIENT_URL = None


def _get_redis_client():
    global _CLIENT, _CLIENT_URL
    redis_url = getattr(settings, "REDIS_URL", "").strip()
    if not redis_url:
        return None
    if _CLIENT is not None and _CLIENT_URL == redis_url:
        return _CLIENT
    try:
        import redis

        _CLIENT = redis.Redis.from_url(
            redis_url,
            socket_connect_timeout=2,
            socket_timeout=2,
            decode_responses=True,
        )
        _CLIENT_URL = redis_url
        return _CLIENT
    except Exception:
        return None


def get_broker_status() -> dict:
    redis_url = getattr(settings, "REDIS_URL", "").strip()
    if not redis_url:
        return {"transport": "postgres_polling", "redis_configured": False}
    try:
        import redis  # noqa: F401

        return {"transport": "redis_realtime", "redis_configured": True}
    except ImportError:
        return {"transport": "postgres_polling", "redis_configured": False}


def publish_chat_event(thread_id: str, payload: dict) -> bool:
    client = _get_redis_client()
    if client is None:
        return False
    try:
        version = str(int(time.time() * 1000))
        pipe = client.pipeline()
        pipe.set(f"app:chat:ver:{thread_id}", version, ex=86400 * 7)
        pipe.publish(f"app:chat:{thread_id}", json.dumps({**payload, "version": version}, default=str))
        pipe.execute()
        return True
    except Exception:
        return False


def get_chat_signal(thread_id: str) -> tuple[str | None, bool]:
    """Returns (redis_version_or_none, redis_active)."""
    client = _get_redis_client()
    if client is None:
        return None, False
    try:
        ver = client.get(f"app:chat:ver:{thread_id}")
        return (str(ver) if ver is not None else "0"), True
    except Exception:
        return None, False
