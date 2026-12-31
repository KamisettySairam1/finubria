from django.shortcuts import get_object_or_404
from django.utils.text import slugify
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.subscriptions.services import get_or_create_user_subscription
from .models import FinanceBlogPost


def _has_pro_access(user) -> bool:
    if not user or not user.is_authenticated:
        return False
    if user.is_staff or user.is_superuser:
        return True
    sub = get_or_create_user_subscription(user)
    return bool(sub and sub.plan.slug == "pro" and sub.status == "active")


def _serialize_blog(post: FinanceBlogPost, *, unlocked: bool, include_body: bool = False) -> dict:
    can_read = unlocked or not post.is_pro_only
    data = {
        "id": str(post.id),
        "slug": post.slug,
        "title": post.title,
        "category": post.category,
        "impact_level": post.impact_level,
        "teaser": post.teaser,
        "source_name": post.source_name,
        "effective_date": post.effective_date.isoformat() if post.effective_date else None,
        "published_at": post.published_at.isoformat(),
        "is_pro_only": post.is_pro_only,
        "is_locked": not can_read,
        # Preview count tells Free/Plus users how much actionable detail is inside
        "wallet_impact_count": len(post.wallet_impact or []),
        "action_tips_count": len(post.action_tips or []),
    }
    if include_body:
        if can_read:
            data["body"] = post.body
            data["wallet_impact"] = post.wallet_impact or []
            data["action_tips"] = post.action_tips or []
        else:
            # Never leak full Pro body to Free/Plus clients
            data["body"] = ""
            data["wallet_impact"] = []
            data["action_tips"] = []
    return data


class BlogListView(APIView):
    """Lists published Finance Pulse blogs (teasers visible to all; full content Pro-only)."""

    def get_permissions(self):
        if self.request.method == "POST":
            return [permissions.IsAdminUser()]
        return [permissions.IsAuthenticated()]

    def get(self, request):
        unlocked = _has_pro_access(request.user)
        category = (request.query_params.get("category") or "").strip()
        qs = FinanceBlogPost.objects.filter(is_published=True)
        if category and category.lower() != "all":
            qs = qs.filter(category__iexact=category)
        raw_categories = (
            FinanceBlogPost.objects.filter(is_published=True)
            .order_by()
            .values_list("category", flat=True)
            .distinct()
        )
        seen_cats: dict[str, str] = {}
        for cat in raw_categories:
            cleaned = (cat or "").strip()
            if cleaned and cleaned.lower() not in seen_cats:
                seen_cats[cleaned.lower()] = cleaned
        categories = sorted(seen_cats.values(), key=lambda s: s.lower())
        return Response(
            {
                "has_pro_access": unlocked,
                "is_admin": bool(request.user.is_staff or request.user.is_superuser),
                "categories": categories,
                "results": [_serialize_blog(p, unlocked=unlocked) for p in qs],
            }
        )

    def post(self, request):
        title = (request.data.get("title") or "").strip()
        teaser = (request.data.get("teaser") or "").strip()
        body = (request.data.get("body") or "").strip()
        if not title or not teaser or not body:
            return Response(
                {"detail": "title, teaser, and body are required."},
                status=status.HTTP_400_BAD_REQUEST,
            )
        base_slug = slugify(request.data.get("slug") or title)[:110] or "blog-post"
        slug = base_slug
        n = 1
        while FinanceBlogPost.objects.filter(slug=slug).exists():
            n += 1
            slug = f"{base_slug}-{n}"
        post = FinanceBlogPost.objects.create(
            slug=slug,
            title=title[:200],
            category=(request.data.get("category") or "Inflation").strip()[:48],
            impact_level=(request.data.get("impact_level") or "medium").strip(),
            teaser=teaser[:320],
            body=body,
            wallet_impact=request.data.get("wallet_impact") or [],
            action_tips=request.data.get("action_tips") or [],
            source_name=(request.data.get("source_name") or "Finubria Research").strip()[:100],
            effective_date=request.data.get("effective_date") or None,
            is_pro_only=bool(request.data.get("is_pro_only", True)),
            is_published=True,
            author=request.user,
        )
        return Response(_serialize_blog(post, unlocked=True, include_body=True), status=status.HTTP_201_CREATED)


class BlogDetailView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, slug: str):
        post = get_object_or_404(FinanceBlogPost, slug=slug, is_published=True)
        unlocked = _has_pro_access(request.user)
        return Response(_serialize_blog(post, unlocked=unlocked, include_body=True))
