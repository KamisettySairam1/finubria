from decimal import Decimal, ROUND_HALF_UP

from django.contrib.auth import get_user_model
from django.db import transaction
from django.db.models import Q
from django.shortcuts import get_object_or_404
from django.utils import timezone
from rest_framework import permissions, status
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import SplitExpense, SplitGroup, SplitMember, SplitShare

User = get_user_model()


def _q2(val: Decimal) -> Decimal:
    return val.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def _user_groups_qs(user):
    return (
        SplitGroup.objects.filter(is_deleted=False)
        .filter(Q(owner=user) | Q(members__user=user))
        .distinct()
        .prefetch_related("members__user", "expenses__paid_by", "expenses__shares__member")
    )


def _compute_balances(group: SplitGroup):
    members = list(group.members.all())
    member_map = {str(m.id): m for m in members}
    net: dict[str, Decimal] = {str(m.id): Decimal("0.00") for m in members}
    total_spend = Decimal("0.00")

    for exp in group.expenses.all():
        if not exp.is_settlement:
            total_spend += exp.amount
        payer_id = str(exp.paid_by_id)
        if payer_id in net:
            net[payer_id] += exp.amount
        for share in exp.shares.all():
            mid = str(share.member_id)
            if mid in net:
                net[mid] -= share.owed_amount

    balances = [
        {
            "member_id": str(m.id),
            "display_name": m.display_name,
            "username": m.user.username if m.user else None,
            "net_balance": str(_q2(net[str(m.id)])),
        }
        for m in members
    ]

    # Greedy Splitwise-style debt simplification
    creditors = sorted(
        [[mid, amt] for mid, amt in net.items() if amt > Decimal("0.01")],
        key=lambda x: -x[1],
    )
    debtors = sorted(
        [[mid, -amt] for mid, amt in net.items() if amt < Decimal("-0.01")],
        key=lambda x: -x[1],
    )
    settlements = []
    i = j = 0
    while i < len(debtors) and j < len(creditors):
        d_id, d_amt = debtors[i]
        c_id, c_amt = creditors[j]
        pay = min(d_amt, c_amt)
        if pay > Decimal("0.01"):
            settlements.append(
                {
                    "from_member_id": d_id,
                    "from_name": member_map[d_id].display_name,
                    "to_member_id": c_id,
                    "to_name": member_map[c_id].display_name,
                    "amount": str(_q2(pay)),
                }
            )
        debtors[i][1] = d_amt - pay
        creditors[j][1] = c_amt - pay
        if debtors[i][1] <= Decimal("0.01"):
            i += 1
        if creditors[j][1] <= Decimal("0.01"):
            j += 1

    return balances, settlements, _q2(total_spend)


def _serialize_group(group: SplitGroup, detail: bool = False):
    balances, settlements, total_spend = _compute_balances(group)
    data = {
        "id": str(group.id),
        "name": group.name,
        "description": group.description,
        "currency": group.currency,
        "owner_id": str(group.owner_id),
        "member_count": group.members.count(),
        "total_spend": str(total_spend),
        "balances": balances,
        "settlements": settlements,
        "members": [
            {
                "id": str(m.id),
                "display_name": m.display_name,
                "username": m.user.username if m.user else None,
            }
            for m in group.members.all()
        ],
        "created_at": group.created_at.isoformat(),
        "updated_at": group.updated_at.isoformat(),
    }
    if detail:
        data["expenses"] = [
            {
                "id": str(exp.id),
                "description": exp.description,
                "amount": str(exp.amount),
                "split_type": exp.split_type,
                "is_settlement": exp.is_settlement,
                "paid_by_id": str(exp.paid_by_id),
                "paid_by_name": exp.paid_by.display_name,
                "expense_date": exp.expense_date.isoformat(),
                "shares": [
                    {
                        "member_id": str(s.member_id),
                        "display_name": s.member.display_name,
                        "owed_amount": str(s.owed_amount),
                    }
                    for s in exp.shares.all()
                ],
                "created_at": exp.created_at.isoformat(),
            }
            for exp in group.expenses.all()
        ]
    return data


class SplitGroupListCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request):
        groups = _user_groups_qs(request.user)
        return Response([_serialize_group(g, detail=True) for g in groups])

    @transaction.atomic
    def post(self, request):
        name = (request.data.get("name") or "").strip()[:120]
        if not name:
            return Response({"detail": "Please enter a group name."}, status=status.HTTP_400_BAD_REQUEST)
        description = (request.data.get("description") or "").strip()[:240]
        currency = (request.data.get("currency") or request.user.preferred_currency or "INR").strip().upper()[:3]
        group = SplitGroup.objects.create(
            owner=request.user,
            name=name,
            description=description,
            currency=currency,
        )
        owner_name = (request.user.get_full_name() or request.user.username).strip()
        SplitMember.objects.create(group=group, user=request.user, display_name=owner_name)

        extra_members = request.data.get("members") or []
        if isinstance(extra_members, list):
            missing = []
            resolved_users = []
            for raw in extra_members[:30]:
                label = str(raw).strip().lstrip("@")
                if not label:
                    continue
                matched = User.objects.filter(
                    username__iexact=label,
                    is_active=True,
                    is_deleted=False,
                ).first()
                if not matched:
                    missing.append(label)
                    continue
                if matched.id != request.user.id:
                    resolved_users.append(matched)
            if missing:
                group.delete()
                return Response(
                    {
                        "detail": (
                            f"User(s) do not exist or are inactive: {', '.join('@' + m for m in missing)}. "
                            "Please enter valid Finubria usernames or share the invite link after creating the group."
                        )
                    },
                    status=status.HTTP_404_NOT_FOUND,
                )
            for matched in resolved_users:
                if not group.members.filter(user=matched).exists():
                    SplitMember.objects.create(
                        group=group,
                        user=matched,
                        display_name=(matched.get_full_name() or matched.username).strip(),
                    )

        return Response(_serialize_group(group, detail=True), status=status.HTTP_201_CREATED)


class SplitGroupMemberAddView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, group_id):
        group = get_object_or_404(_user_groups_qs(request.user), id=group_id)
        label = (request.data.get("name") or request.data.get("username") or "").strip().lstrip("@")
        if not label:
            return Response({"detail": "Enter an active Finubria @username."}, status=status.HTTP_400_BAD_REQUEST)
        matched = User.objects.filter(
            username__iexact=label,
            is_active=True,
            is_deleted=False,
        ).first()
        if not matched:
            return Response(
                {"detail": f"User '@{label}' does not exist or is inactive on Finubria. Share the invite link instead."},
                status=status.HTTP_404_NOT_FOUND,
            )
        if group.members.filter(user=matched).exists():
            return Response({"detail": f"@{matched.username} is already in this split group."}, status=status.HTTP_400_BAD_REQUEST)
        SplitMember.objects.create(
            group=group,
            user=matched,
            display_name=(matched.get_full_name() or matched.username).strip(),
        )

        return Response(_serialize_group(_user_groups_qs(request.user).get(id=group.id), detail=True))


class SplitExpenseCreateView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    @transaction.atomic
    def post(self, request, group_id):
        group = get_object_or_404(_user_groups_qs(request.user), id=group_id)
        description = (request.data.get("description") or "").strip()[:180]
        if not description:
            return Response({"detail": "Add a description for the expense."}, status=status.HTTP_400_BAD_REQUEST)
        try:
            amount = _q2(Decimal(str(request.data.get("amount") or "0")))
        except Exception:
            return Response({"detail": "Enter a valid positive amount."}, status=status.HTTP_400_BAD_REQUEST)
        if amount <= 0:
            return Response({"detail": "Amount must be greater than zero."}, status=status.HTTP_400_BAD_REQUEST)

        paid_by = get_object_or_404(SplitMember, id=request.data.get("paid_by_id"), group=group)
        split_type = (request.data.get("split_type") or "equal").strip().lower()
        expense_date_raw = (request.data.get("expense_date") or "").strip()
        try:
            from datetime import date as _date

            expense_date = _date.fromisoformat(expense_date_raw) if expense_date_raw else timezone.localdate()
        except ValueError:
            expense_date = timezone.localdate()

        participant_ids = request.data.get("participant_ids") or []
        exact_shares = request.data.get("shares") or []

        if split_type == "exact" and isinstance(exact_shares, list) and exact_shares:
            total_check = Decimal("0.00")
            parsed_shares = []
            for item in exact_shares:
                m = get_object_or_404(SplitMember, id=item.get("member_id"), group=group)
                owed = _q2(Decimal(str(item.get("owed_amount") or "0")))
                if owed < 0:
                    return Response({"detail": "Share amounts cannot be negative."}, status=status.HTTP_400_BAD_REQUEST)
                total_check += owed
                parsed_shares.append((m, owed))
            if abs(total_check - amount) > Decimal("0.05"):
                return Response(
                    {"detail": f"Exact shares ({total_check}) must add up to total amount ({amount})."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            exp = SplitExpense.objects.create(
                group=group,
                paid_by=paid_by,
                created_by=request.user,
                description=description,
                amount=amount,
                split_type=SplitExpense.SplitType.EXACT,
                is_settlement=False,
                expense_date=expense_date,
            )
            for m, owed in parsed_shares:
                SplitShare.objects.create(expense=exp, member=m, owed_amount=owed)
        else:
            if isinstance(participant_ids, list) and participant_ids:
                members = list(group.members.filter(id__in=participant_ids))
            else:
                members = list(group.members.all())
            if not members:
                return Response({"detail": "Select at least one member to split with."}, status=status.HTTP_400_BAD_REQUEST)
            each = (amount / len(members)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
            remainder = amount - (each * len(members))
            exp = SplitExpense.objects.create(
                group=group,
                paid_by=paid_by,
                created_by=request.user,
                description=description,
                amount=amount,
                split_type=SplitExpense.SplitType.EQUAL,
                is_settlement=False,
                expense_date=expense_date,
            )
            for idx, m in enumerate(members):
                owed = each + (remainder if idx == 0 else Decimal("0.00"))
                SplitShare.objects.create(expense=exp, member=m, owed_amount=owed)

        group.save(update_fields=["updated_at"])
        return Response(_serialize_group(_user_groups_qs(request.user).get(id=group.id), detail=True), status=status.HTTP_201_CREATED)


class SplitSettleView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    @transaction.atomic
    def post(self, request, group_id):
        group = get_object_or_404(_user_groups_qs(request.user), id=group_id)
        from_member = get_object_or_404(SplitMember, id=request.data.get("from_member_id"), group=group)
        to_member = get_object_or_404(SplitMember, id=request.data.get("to_member_id"), group=group)
        if from_member.id == to_member.id:
            return Response({"detail": "Choose two different members to settle."}, status=status.HTTP_400_BAD_REQUEST)
        try:
            amount = _q2(Decimal(str(request.data.get("amount") or "0")))
        except Exception:
            return Response({"detail": "Enter a valid settlement amount."}, status=status.HTTP_400_BAD_REQUEST)
        if amount <= 0:
            return Response({"detail": "Settlement amount must be greater than zero."}, status=status.HTTP_400_BAD_REQUEST)

        exp = SplitExpense.objects.create(
            group=group,
            paid_by=from_member,
            created_by=request.user,
            description=f"Settlement: {from_member.display_name} paid {to_member.display_name}",
            amount=amount,
            split_type=SplitExpense.SplitType.EXACT,
            is_settlement=True,
            expense_date=timezone.localdate(),
        )
        SplitShare.objects.create(expense=exp, member=to_member, owed_amount=amount)
        group.save(update_fields=["updated_at"])
        return Response(_serialize_group(_user_groups_qs(request.user).get(id=group.id), detail=True))


class SplitGroupInviteLinkView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def get(self, request, group_id):
        import secrets

        group = get_object_or_404(_user_groups_qs(request.user), id=group_id)
        if not group.invite_token:
            group.invite_token = secrets.token_urlsafe(16)[:32]
            group.save(update_fields=["invite_token"])
        return Response(
            {
                "invite_token": group.invite_token,
                "invite_path": f"/split?join={group.invite_token}",
            }
        )

    def post(self, request, group_id):
        import secrets

        group = get_object_or_404(_user_groups_qs(request.user), id=group_id)
        group.invite_token = secrets.token_urlsafe(16)[:32]
        group.save(update_fields=["invite_token"])
        return Response(
            {
                "invite_token": group.invite_token,
                "invite_path": f"/split?join={group.invite_token}",
                "detail": "New split invite link generated.",
            }
        )


class SplitGroupJoinByTokenView(APIView):
    permission_classes = [permissions.IsAuthenticated]

    def post(self, request, token):
        group = SplitGroup.objects.filter(invite_token=token.strip(), is_deleted=False).first()
        if not group:
            return Response(
                {"detail": "This split invite link is invalid or has been reset."},
                status=status.HTTP_404_NOT_FOUND,
            )
        already = group.owner_id == request.user.id or group.members.filter(user=request.user).exists()
        if not already:
            SplitMember.objects.create(
                group=group,
                user=request.user,
                display_name=(request.user.get_full_name() or request.user.username).strip(),
            )
            group.save(update_fields=["updated_at"])
        return Response(
            {
                **_serialize_group(_user_groups_qs(request.user).get(id=group.id), detail=True),
                "detail": f"You're already in {group.name}." if already else f"Joined split group {group.name}!",
            }
        )
