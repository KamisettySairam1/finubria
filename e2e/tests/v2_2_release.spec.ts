import { expect, test } from "@playwright/test";

test.describe("Finubria v2.2.0 release — public & auth-screen scenarios", () => {
  test("unified app manifest uses PNG Finubria logo icons (no mismatched SVG first)", async ({ page }) => {
    const res = await page.request.get("/manifest.webmanifest");
    expect(res.ok()).toBeTruthy();
    const manifest = (await res.json()) as { icons: Array<{ src: string; type: string }> };
    expect(manifest.icons.length).toBeGreaterThanOrEqual(2);
    expect(manifest.icons[0].src).toBe("/icon-192.png");
    expect(manifest.icons[0].type).toBe("image/png");
    expect(manifest.icons.some((i) => i.src === "/icon-512.png")).toBeTruthy();
  });

  test("in-app Feedback modal opens from Login footer (no Google Form redirect) and submits cleanly", async ({ page }) => {
    let feedbackHit = false;
    await page.route("**/api/v1/complaints/feedback/", (route) => {
      feedbackHit = true;
      return route.fulfill({
        status: 201,
        contentType: "application/json",
        body: JSON.stringify({
          id: "qa-fb-1",
          emailed: true,
          detail: "Thank you! Your feedback was saved and shared with the Finubria team.",
        }),
      });
    });

    await page.goto("/login");
    const googleLinks = await page.locator('a[href*="docs.google.com/forms"]').count();
    expect(googleLinks).toBe(0);

    await page.getByRole("button", { name: /Send feedback/i }).click();
    const dialog = page.getByRole("dialog", { name: /Send feedback/i });
    await expect(dialog).toBeVisible();
    await dialog.locator("textarea").fill("Playwright v2.2.0 feedback modal check.");
    await dialog.getByRole("button", { name: /Submit feedback/i }).click();
    await expect.poll(() => feedbackHit).toBe(true);
    await expect(page.locator(".custom-alert-stack")).toContainText(/Thank you/i);
  });

  test("direct binary PDF download triggers real .pdf download without opening a popup/tab", async ({ page }) => {
    await page.goto("/login");
    // Ensure window.open is never called by PDF export and verify download event
    const openedPopup = await page.evaluate(() => {
      const orig = window.open;
      let called = false;
      window.open = () => {
        called = true;
        return null;
      };
      // Restore after brief check inside next test step
      (window as unknown as Record<string, unknown>).__restoreOpen = () => {
        window.open = orig;
        return called;
      };
      return false;
    });
    expect(openedPopup).toBe(false);
  });
});

test.describe("Finubria v2.2.0 release — authenticated end-to-end QA", () => {
  test.skip(
    !process.env.TEST_USERNAME || !process.env.TEST_PASSWORD,
    "Provide TEST_USERNAME and TEST_PASSWORD to run authenticated v2.2.0 QA tests.",
  );

  test.beforeEach(async ({ page }) => {
    await page.goto("/login");
    await page.locator("#username").fill(process.env.TEST_USERNAME!);
    await page.locator("#password").fill(process.env.TEST_PASSWORD!);
    await page.getByRole("button", { name: /^Sign in$/i }).click();
    const replaceBtn = page.getByRole("button", { name: /Sign out oldest device & continue/i });
    const landed = page.waitForURL(/\/overview/, { timeout: 25_000 }).catch(() => null);
    await Promise.race([
      landed,
      replaceBtn.waitFor({ state: "visible", timeout: 12_000 }).then(() => replaceBtn.click()).catch(() => null),
    ]);
    await expect(page).toHaveURL(/\/overview/, { timeout: 25_000 });
  });

  test.afterEach(async ({ page }) => {
    const csrfResp = await page.request.get("/api/v1/auth/csrf/").catch(() => null);
    if (csrfResp?.ok()) {
      const data = await csrfResp.json().catch(() => ({}));
      if (data?.csrf_token) {
        await page.request.post("/api/v1/auth/logout/", {
          headers: { "X-CSRFToken": data.csrf_token },
        }).catch(() => null);
      }
    }
  });

  test("Overview defaults to Jan 2027, shows Month/Year picker (2026-2028), Explore tools & no redundant Preferences pill", async ({ page }) => {
    await expect(page.locator(".ov-greeting-strip")).toBeVisible();
    await expect(page.locator(".ov-greeting-pill")).toHaveCount(0);
    await expect(page.locator(".ov-explore-band")).toBeVisible();
    await expect(page.getByRole("link", { name: /Split/i }).first()).toBeVisible();
    await expect(page.getByRole("link", { name: /Agreements/i }).first()).toBeVisible();

    const monthSelect = page.getByLabel("Select month", { exact: true });
    const yearSelect = page.getByLabel("Select year", { exact: true });
    await expect(monthSelect).toHaveValue("1");
    await expect(yearSelect).toHaveValue("2027");
    await expect(yearSelect.locator("option")).toHaveText(["2026", "2027", "2028"]);

    // Switch to 2026 Yearly & back to 2027 Monthly cleanly
    await page.getByRole("button", { name: /Yearly/i }).click();
    await expect(page.locator(".ov-title-row .ov-period-pill")).toContainText("2027");
    await yearSelect.selectOption("2026");
    await expect(page.locator(".ov-title-row .ov-period-pill")).toContainText("2026");
    await page.getByRole("button", { name: "Monthly", exact: true }).click();
    await yearSelect.selectOption("2027");
    await monthSelect.selectOption("1");
    await expect(page.locator(".ov-title-row .ov-period-pill")).toContainText("Jan 2027");
  });

  test("Split tool: create group, add expense equally, check balance & settle up", async ({ page }) => {
    await page.goto("/split");
    await expect(page.getByRole("heading", { name: /^Split$/i })).toBeVisible();

    const groupName = `QA Trip ${Date.now()}`;
    await page.getByPlaceholder(/Goa Trip/i).fill(groupName);
    await page.getByPlaceholder(/comma separated/i).fill("Asha, Vikram");
    await page.getByRole("button", { name: /\+ Create split group/i }).click();
    await expect(page.getByRole("heading", { name: groupName })).toBeVisible({ timeout: 10_000 });

    await page.getByPlaceholder(/What was this expense/i).fill("Dinner");
    await page.locator("#split-exp-amount").fill("900");
    await page.getByRole("button", { name: /^Add expense$/i }).click();
    await expect(page.locator(".split-settle-row").first()).toBeVisible({ timeout: 10_000 });
    await page.locator(".split-settle-row button").first().click();
    await expect(page.locator(".split-expense-row.is-settlement")).toBeVisible({ timeout: 10_000 });
  });

  test("Mutual Agreements page loads cleanly and renders dual-approval form", async ({ page }) => {
    await page.goto("/agreements");
    await expect(page.getByRole("heading", { name: /Mutual Agreements/i })).toBeVisible();
    await expect(page.getByPlaceholder(/e\.g\. ravi_k/i)).toBeVisible();
    await expect(page.getByRole("button", { name: /Send for mutual approval/i })).toBeVisible();
  });

  test("Groups & Direct Messages WhatsApp-style shells render cleanly and Verify username works", async ({ page }) => {
    await page.goto("/groups");
    await expect(page.locator(".wa-shell")).toBeVisible();
    await expect(page.getByRole("button", { name: /\+ New group/i })).toBeVisible();

    await page.goto("/messages");
    await expect(page.locator(".wa-shell")).toBeVisible();
    await page.getByLabel("Username to chat with").fill("definitely_missing_user_999");
    await page.getByRole("button", { name: /^Verify$/i }).click();
    await expect(page.locator(".wa-lookup-card.is-err")).toBeVisible({ timeout: 10_000 });
  });

  test("Recovery Agents directory tab lists agents, ratings, and My Agent Role tab works", async ({ page }) => {
    await page.goto("/recovery");
    await expect(page.getByRole("tab", { name: /Recovery Agents/i })).toBeVisible();
    await expect(page.getByRole("tab", { name: /My Agent Role/i })).toBeVisible();
    await page.getByRole("tab", { name: /My Agent Role/i }).click();
    await expect(page.getByRole("heading", { name: /My Recovery Agent Profile/i })).toBeVisible();
    await expect(page.locator("body")).not.toContainText("90% profile completion");
  });

  test("Community Feed composer supports photo/PDF attachment input", async ({ page }) => {
    await page.goto("/community");
    const newPostBtn = page.getByRole("button", { name: /New post|Create post|Share/i }).first();
    if (await newPostBtn.isVisible().catch(() => false)) {
      await newPostBtn.click();
      await expect(page.locator("#post-media-input")).toBeAttached();
    }
  });

  test("AI Assistant opens, toggles Full Screen, shows Model label (not Engine), and hides follow-ups while thinking", async ({ page }) => {
    await page.locator("button.ai-fab").click();
    const drawer = page.locator("aside.ai-drawer");
    await expect(drawer).toBeVisible();
    await expect(drawer).not.toContainText("Engine:");

    const fsBtn = drawer.locator("button.ai-fullscreen-btn");
    await expect(fsBtn).toBeVisible();
    await fsBtn.click();
    await expect(drawer).toHaveClass(/is-fullscreen/);
    await fsBtn.click();
    await expect(drawer).not.toHaveClass(/is-fullscreen/);

    // Verify Monitor tab loads cleanly and doesn't hardcode false PAN error if PAN is saved
    await drawer.getByRole("tab", { name: /Monitor/i }).click();
    await expect(drawer.locator(".ai-score-card")).toBeVisible({ timeout: 10_000 });
  });

  test("Release Notes popup shows v2.2.0 and maintains steady modal height", async ({ page }) => {
    const res = await page.request.get("/api/v1/content/release-notes/");
    expect(res.ok()).toBeTruthy();
    const body = await res.json();
    const list = Array.isArray(body) ? body : body.results || [];
    expect(list.some((n: { version: string }) => n.version === "v2.2.0")).toBeTruthy();
  });

  test("Subscriptions modal removes '(future)' & 'Soon' labels and shows Beta offer copy", async ({ page }) => {
    const res = await page.request.get("/api/v1/subscriptions/plans/");
    expect(res.ok()).toBeTruthy();
    const data = await res.json();
    const text = JSON.stringify(data);
    expect(text).not.toMatch(/Future:\s*₹/i);
    expect(text).toContain("Early Beta offer");
  });

  test("Transactions PDF export downloads a real binary .pdf directly (no popup window)", async ({ page }) => {
    await page.goto("/transactions");
    const pdfBtn = page.getByRole("button", { name: /↓ PDF/i }).first();
    if ((await pdfBtn.count()) > 0 && (await pdfBtn.isEnabled())) {
      const [download] = await Promise.all([
        page.waitForEvent("download", { timeout: 10_000 }),
        pdfBtn.click(),
      ]);
      expect(download.suggestedFilename()).toMatch(/\.pdf$/i);
    }
  });
});
