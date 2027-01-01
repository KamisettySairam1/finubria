from django.urls import path
from rest_framework.routers import DefaultRouter

from .budget_views import BudgetProgressView, TransactionToggleMonthView
from .import_views import (
    TransactionImportCommitView,
    TransactionImportPreviewView,
    TransactionImportTemplateView,
)
from .views import (
    CounterpartySearchView,
    FinanceAccountViewSet,
    FinanceTransactionViewSet,
    FinancialAssetViewSet,
    FinancialGoalViewSet,
    FinancialLiabilityViewSet,
    MonthlyBudgetViewSet,
)

app_name = "finance"

router = DefaultRouter()
router.register("accounts", FinanceAccountViewSet, basename="account")
router.register("transactions", FinanceTransactionViewSet, basename="transaction")
router.register("assets", FinancialAssetViewSet, basename="asset")
router.register("liabilities", FinancialLiabilityViewSet, basename="liability")
router.register("budgets", MonthlyBudgetViewSet, basename="budget")
router.register("goals", FinancialGoalViewSet, basename="goal")

urlpatterns = [
    path("users/search/", CounterpartySearchView.as_view(), name="user-search"),
    path("budgets/progress/", BudgetProgressView.as_view(), name="budget-progress"),
    path("transactions/<uuid:tx_id>/toggle-month/", TransactionToggleMonthView.as_view(), name="tx-toggle-month"),
    path("transactions/import/template/", TransactionImportTemplateView.as_view(), name="tx-import-template"),
    path("transactions/import/preview/", TransactionImportPreviewView.as_view(), name="tx-import-preview"),
    path("transactions/import/commit/", TransactionImportCommitView.as_view(), name="tx-import-commit"),
    *router.urls,
]
