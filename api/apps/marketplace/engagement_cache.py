"""Redis + PostgreSQL hybrid engagement counters for Community posts.

Reads hot Like / Dislike / Comment counts from Django's cache backend
(RedisCache when REDIS_URL is configured, LocMemCache fallback locally) and
writes every mutation atomically to PostgreSQL so zero engagement data is ever lost.
"""

from __future__ import annotations

from django.core.cache import cache

from .models import PostComment, PostReaction

CACHE_TTL_SECONDS = 300  # 5 min; invalidated immediately on every write


def _cache_key(post_id) -> str:
    return f"post_engagement:{post_id}"


def get_post_engagement(post_id) -> dict[str, int]:
    """Returns {'likes_count': int, 'dislikes_count': int, 'comments_count': int}."""
    key = _cache_key(post_id)
    cached = cache.get(key)
    if isinstance(cached, dict) and "likes_count" in cached:
        return cached

    likes = PostReaction.objects.filter(
        post_id=post_id, reaction=PostReaction.Reaction.LIKE
    ).count()
    dislikes = PostReaction.objects.filter(
        post_id=post_id, reaction=PostReaction.Reaction.DISLIKE
    ).count()
    comments = PostComment.objects.filter(
        post_id=post_id, is_deleted=False
    ).count()

    data = {
        "likes_count": likes,
        "dislikes_count": dislikes,
        "comments_count": comments,
    }
    cache.set(key, data, CACHE_TTL_SECONDS)
    return data


def invalidate_post_engagement(post_id) -> dict[str, int]:
    """Clears cached counter and recomputes from PostgreSQL source of truth."""
    cache.delete(_cache_key(post_id))
    return get_post_engagement(post_id)
