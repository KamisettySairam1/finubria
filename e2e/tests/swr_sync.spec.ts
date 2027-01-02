import { expect, test } from "@playwright/test";

const MOCK_USER = {
  authenticated: true,
  display_id: "CU00001",
  username: "swr_qa",
  display_name: "Sairam QA",
  auth_provider: "password",
  has_password: true,
  avatar_url: "",
  preferred_currency: "INR",
  preferred_timezone: "Asia/Kolkata",
  preferred_language: "en",
  accepted_terms_version: "1.0",
  accepted_terms_at: "2026-12-01T00:00:00Z",
  email_verified: true,
  kyc_status: "verified",
  digilocker_verified: false,
  profile_completion: { percentage: 100, is_complete: true, missing_fields: [] },
};

function summaryPayload(salary: string, netWorth: string) {
  return {
    period: "month",
    period_label: "Jan 2027",
    period_months: 1,
    selected_year: 2027,
    selected_month: 1,
    available_years: [2026, 2027, 2028],
    annual_gross_income: "1200000.00",
    monthly_take_home_income: salary,
    base_monthly_income: salary,
    base_period_income: salary,
    additional_income: "0.00",
    income: salary,
    expenses: "20000.00",
    balance: "150000.00",
    assets: "300000.00",
    liabilities: "0.00",
    lent: "10000.00",
    borrowed: "0.00",
    total_owned: netWorth,
    total_owed: "0.00",
    cash_flow: `${Number(salary) - 20000}.00`,
    net_position: netWorth,
    savings_rate: "76.47",
    monthly_cash_flow: [{ month: "Jan", income: salary, expenses: "20000.00" }],
    category_breakdown: [{ category: "food", amount: "10000.00" }],
  };
}

test.describe("Global SWR Instant Navigation & Header Green Sync Indicator", () => {
  test("Overview -> Loans -> Overview stays populated (never drops to ₹0), shows green sync spinner, and silently updates", async ({ page }) => {
    const pageErrors: string[] = [];
    page.on("pageerror", (e) => pageErrors.push(e.message));

    let phase: "initial" | "revalidate" = "initial";
    let revalidationRequests = 0;

    await page.route("**/api/v1/**", async (route) => {
      const url = route.request().url();

      if (url.includes("/auth/csrf/")) {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ csrf_token: "swr-csrf" }) });
      }
      if (url.includes("/auth/session/")) {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(MOCK_USER) });
      }
      if (url.includes("/auth/profile/")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            ...MOCK_USER,
            first_name: "Sairam",
            last_name: "QA",
            email: "swr@finubria.app",
            mobile_number: "9876543210",
            annual_gross_income: "1200000.00",
            monthly_take_home_income: "85000.00",
            has_pan: true,
            pan_masked: "******123F",
          }),
        });
      }
      if (url.includes("/features/")) {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ features: {} }) });
      }
      if (url.includes("/preferences/")) {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ theme: "light" }) });
      }
      if (url.includes("/subscriptions/plans/")) {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ gateway_enabled: false, current_plan_slug: "plus", results: [] }) });
      }
      if (url.includes("/notifications/")) {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ unread_count: 0, results: [] }) });
      }
      if (url.includes("/content/translations/")) {
        return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ language: "en", translations: {} }) });
      }
      if (url.includes("/finance/budgets/progress/")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({
            year: 2027,
            month: 1,
            year_month: "2027-01",
            period_label: "Jan 2027",
            monthly_salary: "85000.00",
            allocated_total: "0.00",
            unallocated_salary: "85000.00",
            budgeted_spent_total: "0.00",
            unbudgeted_spent_total: "0.00",
            total_spent: "0.00",
            remaining_budget: "0.00",
            overall_usage_pct: 0,
            month_pace_pct: 6.5,
            direction: "on_track",
            direction_label: "Going in the right direction!",
            categories: [],
          }),
        });
      }
      if (url.includes("/loans/")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ count: 0, next: null, previous: null, results: [] }),
        });
      }
      if (url.includes("/finance/transactions/")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ count: 0, next: null, previous: null, results: [] }),
        });
      }
      if (url.includes("/reports/summary/")) {
        if (phase === "initial") {
          return route.fulfill({
            status: 200,
            contentType: "application/json",
            body: JSON.stringify(summaryPayload("85000.00", "460000.00")),
          });
        }
        revalidationRequests += 1;
        // Delay the background revalidation by 1200ms so we can verify 0ms cached render + green spinner.
        await new Promise((r) => setTimeout(r, 1200));
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify(summaryPayload("92000.00", "475000.00")),
        });
      }
      if (url.includes("/assistant/insights/")) {
        return route.fulfill({
          status: 200,
          contentType: "application/json",
          body: JSON.stringify({ health_score: 80, summary: { savings_rate: "76.47" }, alerts: [], alert_count: 0, llm_configured: false }),
        });
      }
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({}) });
    });

    // 1. Initial load shows ₹85,000.00
    await page.goto("/");
    const syncBtn = page.locator(".header-sync-btn");
    await expect(syncBtn).toBeVisible();
    await expect(page.locator(".ov-kpi-value").first()).toContainText("85,000");

    // 2. Navigate to Loans via SPA link (not full reload)
    const loansLink = page.locator('a[href="/loans"]:visible').first();
    await loansLink.click();
    await expect(page).toHaveURL(/\/loans/);
    await expect(page.getByRole("heading", { name: "Loans" })).toBeVisible();

    // Flip phase so the next Overview summary call is delayed in the background.
    phase = "revalidate";

    // 3. Navigate BACK to Overview via SPA link — while API is delayed 1200ms
    await page.locator('a[href="/overview"]:visible, a[href="/"]:visible').first().click();

    // Immediately verify (well before 1200ms delay completes):
    // a) Value is STILL 85,000 (did NOT reset to ₹0)
    await expect(page.locator(".ov-kpi-value").first()).toContainText("85,000", { timeout: 300 });
    // b) No distracting "Updating period…" banner
    await expect(page.getByText("Updating period…")).toHaveCount(0);
    // c) Header sync button IS green & spinning (is-syncing)
    await expect(syncBtn).toHaveClass(/is-syncing/, { timeout: 500 });

    // 4. Wait for background revalidation to finish — value smoothly updates to 92,000
    await expect(page.locator(".ov-kpi-value").first()).toContainText("92,000", { timeout: 4000 });
    expect(revalidationRequests).toBeGreaterThanOrEqual(1);
    // And green spinner turns back to calm idle
    await expect(syncBtn).not.toHaveClass(/is-syncing/, { timeout: 2000 });

    // No uncaught runtime errors anywhere in the flow
    expect(pageErrors).toEqual([]);
  });
});
