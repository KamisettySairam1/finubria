import { expect, test, type Page } from "@playwright/test";

const MOCK_USER = {
  authenticated: true,
  display_id: "CU00001",
  username: "founder_qa",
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

async function setupMockedSession(page: Page) {
  await page.route("**/api/v1/**", async (route) => {
    const req = route.request();
    const url = req.url();
    const method = req.method();

    if (url.includes("/auth/csrf/")) {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ csrf_token: "qa-csrf" }) });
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
          email: "founder@finubria.app",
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
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          gateway_enabled: false,
          gateway_provider: "coming_soon",
          current_plan_slug: "plus",
          results: [
            {
              id: "p1",
              slug: "pro",
              name: "Pro",
              tagline: "Full power",
              badge: "Best Value",
              price_inr: 99,
              future_price_label: "",
              billing_period: "month",
              is_default: false,
              is_purchasable: false,
              max_devices: 5,
              ai_queries_per_hour: 9999,
              max_monthly_transactions: 0,
              max_monthly_posts: 0,
              max_groups: 0,
              max_notes: 0,
              max_monthly_email_reminders: 0,
              allowed_languages: ["en", "hi", "te"],
              features: [],
            },
          ],
        }),
      });
    }
    if (url.includes("/notifications/")) {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ unread_count: 0, results: [] }) });
    }
    if (url.includes("/content/translations/")) {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ language: "en", translations: {} }) });
    }
    if (url.includes("/reports/summary/")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          period: "month",
          period_label: "Jan 2027",
          period_months: 1,
          selected_year: 2027,
          selected_month: 1,
          available_years: [2026, 2027, 2028],
          monthly_take_home_income: "85000.00",
          base_monthly_income: "85000.00",
          base_period_income: "85000.00",
          additional_income: "0.00",
          income: "85000.00",
          expenses: "22000.00",
          balance: "150000.00",
          assets: "300000.00",
          liabilities: "0.00",
          lent: "10000.00",
          borrowed: "0.00",
          total_owned: "460000.00",
          total_owed: "0.00",
          cash_flow: "63000.00",
          net_position: "460000.00",
          savings_rate: "74.12",
          monthly_cash_flow: [{ month: "Jan", income: "85000.00", expenses: "22000.00" }],
          category_breakdown: [{ category: "food", amount: "10000.00" }],
        }),
      });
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
          allocated_total: "15000.00",
          unallocated_salary: "70000.00",
          budgeted_spent_total: "6000.00",
          unbudgeted_spent_total: "0.00",
          total_spent: "6000.00",
          remaining_budget: "9000.00",
          overall_usage_pct: 40.0,
          month_pace_pct: 6.5,
          direction: "on_track",
          direction_label: "Going in the right direction!",
          categories: [
            {
              id: "b1",
              category: "food",
              limit_amount: "10000.00",
              spent_amount: "6000.00",
              remaining_amount: "4000.00",
              usage_pct: 60.0,
              status: "on_track",
              guidance: "Right direction — ₹4,000.00 left",
            },
          ],
          unbudgeted: [],
        }),
      });
    }
    if (url.includes("/groups/") && url.includes("/members/")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          group_id: "g1",
          group_name: "Stocks & Funds investment",
          purpose: "Growing together with friends",
          member_count: 2,
          is_current_user_owner: true,
          members: [
            { id: "m1", user_id: "1", username: "founder_qa", display_name: "Sairam QA", avatar_url: "", role: "owner", is_owner: true, is_me: true, joined_at: "2027-01-01T00:00:00Z" },
            { id: "m2", user_id: "2", username: "ravi_k", display_name: "Ravi Kumar", avatar_url: "", role: "member", is_owner: false, is_me: false, joined_at: "2027-01-02T00:00:00Z" },
          ],
        }),
      });
    }
    if (url.includes("/groups/") && url.includes("/messages/")) {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([]) });
    }
    if (url.includes("/auth/sessions/")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          max_devices: 2,
          active_count: 1,
          active_sessions: [],
          recent_history: [],
        }),
      });
    }
    if (url.includes("/groups/") && method === "GET") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          count: 1,
          next: null,
          previous: null,
          results: [
            {
              id: "g1",
              name: "Stocks & Funds investment",
              purpose: "Growing together with friends",
              member_count: 2,
              total_contributed: "0.00",
              is_active: true,
              is_current: true,
              is_deleted: false,
              members: [],
            },
          ],
        }),
      });
    }
    if (url.includes("/splits/") && method === "GET") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([
          {
            id: "s1",
            name: "Goa Trip",
            description: "",
            currency: "INR",
            total_spend: "3000.00",
            member_count: 3,
            members: [
              { id: "sm1", display_name: "Sairam QA", username: "founder_qa" },
              { id: "sm2", display_name: "Ravi", username: "ravi_k" },
              { id: "sm3", display_name: "Priya", username: "priya_m" },
            ],
            balances: [
              { member_id: "sm1", display_name: "Sairam QA", username: "founder_qa", net_balance: "2000.00" },
              { member_id: "sm2", display_name: "Ravi", username: "ravi_k", net_balance: "-1000.00" },
              { member_id: "sm3", display_name: "Priya", username: "priya_m", net_balance: "-1000.00" },
            ],
            settlements: [],
            expenses: [],
          },
        ]),
      });
    }
    if (url.includes("/agreements/") && method === "GET") {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([]) });
    }
    if (url.includes("/assistant/insights/")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ health_score: 85, summary: { savings_rate: "74.12" }, alerts: [], alert_count: 0, llm_configured: true }),
      });
    }
    if (url.includes("/assistant/history/")) {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify([
          { id: "h1", prompt: "Old test question", reply: "Old test reply", engine: "gemini:flash-lite", created_at: "2027-01-01T10:00:00Z" },
        ]),
      });
    }
    if (url.includes("/notes/") && method === "POST") {
      return route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          note: { id: "n-new", title: "Saved Note", body: "Hello", color: "default", is_pinned: false, word_count: 1, updated_at: "2027-01-02T10:00:00Z" },
          usage: { used: 1, max_notes: 50, is_unlimited: false, can_create: true, remaining: 49, plan_name: "Plus", plan_slug: "plus" },
        }),
      });
    }
    if (url.includes("/notes/") && method === "GET") {
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          results: [],
          usage: { used: 0, max_notes: 50, is_unlimited: false, can_create: true, remaining: 50, plan_name: "Plus", plan_slug: "plus" },
        }),
      });
    }
    if (url.includes("/messaging/threads/")) {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([]) });
    }
    if (url.includes("/finance/transactions/")) {
      return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([]) });
    }
    return route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify([]) });
  });
}

async function assertNoHorizontalOverflow(page: Page, label: string) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `Horizontal overflow on ${label}: ${overflow}px`).toBeLessThanOrEqual(2);
}

test.describe("Founder UX & Responsive Audit (Desktop + Tablet + Mobile)", () => {
  test.beforeEach(async ({ page }) => {
    await setupMockedSession(page);
  });

  test("Overview has (i) tooltips and zero overflow", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("button", { name: /Monthly regular pay info/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /About Net Worth/i })).toBeVisible();
    await assertNoHorizontalOverflow(page, "Overview");
  });

  test("Groups chat header is clean, FABs hide in mobile chat, and Members modal lists & removes", async ({ page }, testInfo) => {
    await page.goto("/groups");
    await expect(page.getByRole("button", { name: /\+ New group/i })).toBeVisible();
    // Group summary button must be gone
    await expect(page.getByRole("button", { name: /Group summary/i })).toHaveCount(0);

    await page.locator(".wa-thread-row", { hasText: "Stocks & Funds investment" }).click();
    await expect(page.getByRole("button", { name: /View members and invite/i })).toBeVisible();

    if (testInfo.project.name === "mobile-chrome") {
      await expect(page.locator("body")).toHaveClass(/in-chat-view/);
      await expect(page.locator(".calc-fab")).toBeHidden();
      await expect(page.locator(".ai-fab")).toBeHidden();
    }

    await page.getByRole("button", { name: /View members and invite/i }).click();
    await expect(page.getByText("Ravi Kumar")).toBeVisible();
    await expect(page.getByRole("button", { name: "Remove" })).toBeVisible();
    await assertNoHorizontalOverflow(page, "Groups");
  });

  test("Split keeps forms in modals, search on top, and equal split includes payer", async ({ page }) => {
    await page.goto("/split");
    await expect(page.getByPlaceholder("Search groups…")).toBeVisible();
    await expect(page.getByRole("button", { name: /\+ New split group/i })).toBeVisible();
    await assertNoHorizontalOverflow(page, "Split");

    await page.getByRole("button", { name: /\+ Add expense/i }).click();
    const dlg = page.getByRole("dialog");
    await dlg.getByPlaceholder("3,000").fill("3000");
    await expect(dlg).toContainText("3 people (includes you)");
    await expect(dlg).toContainText("1,000.00 each");
  });

  test("Mutual Agreements external person mode shows Name, PAN, Description & Camera", async ({ page }) => {
    await page.goto("/agreements");
    await page.getByRole("button", { name: /External person/i }).click();
    await expect(page.getByPlaceholder("Full legal name")).toBeVisible();
    await expect(page.getByPlaceholder("ABCDE1234F")).toBeVisible();
    await expect(page.getByRole("button", { name: /Open camera/i })).toBeVisible();
    await assertNoHorizontalOverflow(page, "Agreements");
  });

  test("Calculator GST tab computes CGST/SGST/IGST cleanly", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /Open calculator/i }).click();
    await page.getByRole("tab", { name: "GST" }).click();
    await expect(page.getByText("Total GST (18%)")).toBeVisible();
    await expect(page.getByText(/CGST/i)).toBeVisible();
    await expect(page.getByText("IGST (18%)")).toBeVisible();
  });

  test("AI Assistant opens fresh session and isolates past chats in History tab", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("button", { name: /Open Finubria AI/i }).click();
    await expect(page.locator(".ai-msg.assistant").first()).toBeVisible();
    await expect(page.getByText("This is a fresh session")).toHaveCount(0);
    await expect(page.getByText("Old test question")).toBeHidden();
    await page.getByRole("tab", { name: /History \(1\)/i }).click();
    await expect(page.getByText("Old test question")).toBeVisible();
  });

  test("Settings shows global Permissions card", async ({ page }) => {
    await page.goto("/settings");
    await expect(page.getByRole("heading", { name: "Permissions" })).toBeVisible();
    await expect(page.getByText("Push Notifications")).toBeVisible();
    await assertNoHorizontalOverflow(page, "Settings");
  });

  test("Notes closes editor cleanly after clicking Save", async ({ page }) => {
    await page.goto("/notes");
    await page.getByRole("button", { name: /New note/i }).first().click();
    await page.getByPlaceholder("Title").fill("Saved Note");
    await page.getByRole("button", { name: /^Save$/i }).click();
    await expect(page.getByPlaceholder("Title")).toHaveCount(0);
    await assertNoHorizontalOverflow(page, "Notes");
  });
});
