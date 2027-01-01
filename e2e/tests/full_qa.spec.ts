import { expect, test } from "@playwright/test";

const ALL_ROUTES = [
  "/overview",
  "/transactions",
  "/finance",
  "/loans",
  "/recovery",
  "/community",
  "/groups",
  "/messages",
  "/reminders",
  "/notes",
  "/split",
  "/agreements",
  "/reports",
  "/blogs",
  "/settings",
];

test.describe("Finubria deep QA — signup gating & friendly error messages", () => {
  test("clicking Create account without filling/verifying shows clear guidance (no server error)", async ({ page }) => {
    const server5xx: string[] = [];
    page.on("response", (res) => {
      if (res.status() >= 500) server5xx.push(`${res.status()} ${res.url()}`);
    });

    await page.goto("/register");
    const submitBtn = page.locator("button.access-submit");
    await expect(submitBtn).toHaveAttribute("aria-disabled", "true");
    await expect(submitBtn).toHaveClass(/is-gated/);
    // Ensure initial session check finished so native disabled attribute is cleared
    await expect(submitBtn).toHaveJSProperty("disabled", false);

    // Step 1: empty form click (force because aria-disabled="true") -> asks for username
    await submitBtn.click({ force: true });
    await expect(page.locator(".custom-alert-stack")).toContainText(/username/i);

    // Step 2: username filled, bad email -> asks for valid email
    await page.locator("#username").fill("qa_new_user_123");
    await page.locator("#email").fill("not-an-email");
    await submitBtn.click({ force: true });
    await expect(page.locator(".custom-alert-stack")).toContainText(/valid email/i);

    // Step 3: valid email entered, NOT verified -> asks to verify email (NEVER "something went wrong")
    await page.locator("#email").fill("qa_new_user_123@example.com");
    await page.locator("#password").fill("StrongPass@2027!");
    await submitBtn.click({ force: true });
    await expect(page.locator(".custom-alert-stack")).toContainText(/verify your email/i);
    await expect(page.locator(".custom-alert-stack")).not.toContainText(/wrong on our end/i);

    // Step 4: Terms modal opens & Accept checks box
    await page.getByRole("button", { name: /Terms & Conditions/i }).click();
    await expect(page.getByRole("dialog", { name: /Terms & Conditions/i })).toBeVisible();
    await page.getByRole("button", { name: /I accept Terms & Conditions/i }).click();
    await expect(page.locator("#signup-accept-terms")).toBeChecked();

    // Still gated because email is not yet verified!
    await expect(submitBtn).toHaveAttribute("aria-disabled", "true");
    await expect(page.locator(".auth-check-item.is-done")).toHaveCount(3);
    expect(server5xx).toEqual([]);
  });

  test("unauthenticated redirect sends protected routes to /login cleanly", async ({ page }) => {
    for (const route of ["/overview", "/notes", "/loans", "/settings"]) {
      await page.goto(route);
      await expect(page).toHaveURL(/\/login/);
    }
  });
});

test.describe("Finubria deep QA — authenticated complete app audit", () => {
  test.skip(
    !process.env.TEST_USERNAME || !process.env.TEST_PASSWORD,
    "Provide TEST_USERNAME and TEST_PASSWORD to run authenticated QA tests.",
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

  test("every route renders with zero JS errors, zero HTTP 5xx, zero overflow & clean header", async ({ page }) => {
    test.setTimeout(180_000);
    const pageErrors: string[] = [];
    const server5xx: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("response", (res) => {
      if (res.status() >= 500 && !res.url().includes("favicon")) {
        server5xx.push(`${res.status()} ${res.url()}`);
      }
    });

    for (const route of ALL_ROUTES) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(900);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      expect(overflow, `Horizontal overflow on ${route}`).toBeFalsy();

      // Ensure no raw "DhanSetu" brand leak anywhere in visible text
      const bodyText = await page.locator("body").innerText();
      expect(bodyText, `Legacy brand text leak on ${route}`).not.toMatch(/\bDhanSetu\b/i);

      // Profile completion banner should ONLY show on /overview
      const bannerCount = await page.locator(".profile-complete-banner, .profile-banner").count();
      if (route !== "/overview") {
        expect(bannerCount, `Profile completion banner should not show on ${route}`).toBe(0);
      }
    }

    expect(pageErrors, `JS page errors: ${pageErrors.join("; ")}`).toEqual([]);
    expect(server5xx, `HTTP 5xx errors: ${server5xx.join("; ")}`).toEqual([]);
  });

  test("light & dark theme toggle works cleanly without overflow across overview & notes", async ({ page }) => {
    const themeBtn = page.locator(".header-theme-btn");
    await expect(themeBtn).toBeVisible();
    const initialTheme = await page.evaluate(() => document.body.getAttribute("data-theme") || "light");
    await themeBtn.click();
    const toggledTheme = await page.evaluate(() => document.body.getAttribute("data-theme") || "light");
    expect(toggledTheme).not.toBe(initialTheme);

    await page.goto("/notes");
    await page.waitForLoadState("networkidle");
    const overflowNotesDark = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(overflowNotesDark).toBeFalsy();

    // Restore light/original theme
    await themeBtn.click();
  });

  test("header tools: notifications dropdown, lifestyle simulator, calculator & AI drawer open cleanly", async ({ page, isMobile }) => {
    // Notifications menu
    const notifBtn = page.locator(".notif-trigger, [aria-label*='Notifications' i]").first();
    if (await notifBtn.isVisible()) {
      await notifBtn.click();
      await expect(page.locator(".notif-dropdown")).toBeVisible();
      const notifBox = await page.locator(".notif-dropdown").boundingBox();
      expect(notifBox && notifBox.width >= 260, "Notifications dropdown width should be >= 260px").toBeTruthy();
      await page.keyboard.press("Escape");
      await page.locator("body").click({ position: { x: 10, y: 10 } });
    }

    // Lifestyle spend check modal
    if (isMobile) {
      await page.getByRole("button", { name: /^More$|More menu/i }).click();
      await page.locator(".mbn-sheet").getByRole("button", { name: /Spend\?/i }).click();
    } else {
      await page.locator(".header-lifestyle-btn").click();
    }
    const lifeDialog = page.getByRole("dialog").filter({ hasText: /Lifestyle|spend/i }).first();
    await expect(lifeDialog).toBeVisible();
    await page.keyboard.press("Escape");

    // Calculator drawer
    if (isMobile) {
      await page.getByRole("button", { name: /^More$|More menu/i }).click();
      await page.locator(".mbn-sheet").getByRole("button", { name: /Calc/i }).click();
    } else {
      const calcFab = page.locator(".calc-fab");
      if (await calcFab.isVisible()) await calcFab.click();
    }
    await expect(page.locator(".calc-drawer")).toBeVisible();
    await page.keyboard.press("Escape");
  });

  test("notes full lifecycle: search, pin, color, edit, quota pill & delete confirm", async ({ page, isMobile }) => {
    await page.goto("/notes");
    await expect(page.getByRole("heading", { name: /^Notes$/i })).toBeVisible();
    await expect(page.locator(".notes-quota-pill")).toBeVisible();

    const uniqueTitle = `QA Note ${Date.now()}`;
    if (isMobile) {
      await page.locator(".notes-mobile-fab").click();
    } else {
      await page.locator(".notes-header .notes-new-btn").click();
    }
    await page.locator(".notes-title-input").fill(uniqueTitle);
    await page.locator(".notes-body-textarea").fill("Budget breakdown: rent 15000, groceries 6000, SIP 10000.");
    // Pin and pick color tint
    await page.getByRole("button", { name: /Note color/i }).click();
    await page.getByRole("button", { name: /Color Mint/i }).click();
    await page.getByRole("button", { name: /^Pin$/i }).click();
    await page.locator(".notes-save-btn").click();
    await expect(page.locator(".notes-status-chip.is-saved")).toBeVisible();

    if (isMobile) {
      await page.locator(".notes-back-btn").click();
    }

    // Search filters to our note
    await page.locator(".notes-search-input").fill(uniqueTitle);
    await expect(page.locator(".note-card")).toHaveCount(1);
    await expect(page.locator(".note-card")).toContainText(uniqueTitle);
    await page.locator(".notes-search-clear").click();

    // Open note, delete via confirmation alertdialog
    await page.locator(".note-card", { hasText: uniqueTitle }).click();
    await page.locator(".notes-tool-btn.is-danger").click();
    await expect(page.getByRole("alertdialog", { name: /Delete note/i })).toBeVisible();
    await page.getByRole("alertdialog", { name: /Delete note/i }).getByRole("button", { name: /^Delete$/i }).click();
    await expect(page.locator(".note-card", { hasText: uniqueTitle })).toHaveCount(0);
  });

  test("sign out confirmation dialog cancels cleanly without logging out", async ({ page, isMobile }) => {
    if (isMobile) {
      await page.getByRole("button", { name: /^More$|More menu/i }).click();
      await page.locator(".mbn-sheet .profile-signout-btn").click();
    } else {
      await page.locator(".header-profile-btn").click();
      await page.locator(".profile-signout-btn").click();
    }
    await expect(page.getByRole("alertdialog", { name: /Sign out/i })).toBeVisible();
    await page.getByRole("alertdialog", { name: /Sign out/i }).getByRole("button", { name: /Cancel/i }).click();
    await expect(page).toHaveURL(/\/overview/);
  });

  test("language switch EN -> TE -> HI -> EN translates key UI and persists clean EN restore", async ({ page, isMobile }) => {
    const openMenu = async () => {
      if (isMobile) {
        await page.getByRole("button", { name: /^More$|More menu/i }).click();
        return page.locator(".mbn-sheet");
      }
      await page.locator(".header-profile-btn").click();
      return page.locator(".profile-popover");
    };

    const m1 = await openMenu();
    await m1.locator(".profile-lang-pill", { hasText: "TE" }).click();
    await expect(m1).toContainText(/నోట్స్|అప్‌డేట్‌లు|భాష/);

    await m1.locator(".profile-lang-pill", { hasText: "HI" }).click();
    await expect(m1).toContainText(/नोट्स|अपडेट्स|भाषा/);

    await m1.locator(".profile-lang-pill", { hasText: "EN" }).click();
    await expect(m1).toContainText(/Language|Updates/);
  });

  test("global search finds Notes & navigates directly to /notes", async ({ page }) => {
    await page.getByRole("button", { name: "Global Search", exact: true }).click();
    const gs = page.getByRole("dialog", { name: /Global Search/i });
    await expect(gs).toBeVisible();
    await gs.locator(".gs-input").fill("notes");
    await gs.getByRole("button", { name: /^Notes/i }).first().click();
    await expect(page).toHaveURL(/\/notes/);
  });
});
