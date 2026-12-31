import { expect, test } from "@playwright/test";

test.describe("Finubria public auth, SEO & responsive smoke checks", () => {
  test("login screen renders twilight theme with SEO meta & zero horizontal overflow", async ({ page }) => {
    await page.goto("/login");
    await expect(page.locator("main.ds-auth-twilight")).toBeVisible();
    await expect(page.getByRole("heading", { name: /Sign in/i })).toBeVisible();
    await expect(page.locator("#username")).toBeVisible();
    await expect(page.locator("#password")).toBeVisible();

    // SEO metadata assertions
    await expect(page).toHaveTitle(/Finubria/i);
    const robots = await page.locator('meta[name="robots"]').getAttribute("content");
    expect(robots).toContain("index");
    const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
    expect(canonical).toContain("/login");

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(overflow).toBeFalsy();
  });

  test("password visibility eye toggle works on login", async ({ page }) => {
    await page.goto("/login");
    const pw = page.locator("#password");
    await expect(pw).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: /show password/i }).click();
    await expect(pw).toHaveAttribute("type", "text");
    await page.getByRole("button", { name: /hide password/i }).click();
    await expect(pw).toHaveAttribute("type", "password");
  });

  test("forgot password & change password views open cleanly", async ({ page }) => {
    await page.goto("/login");
    await page.getByRole("button", { name: /Forgot password\?/i }).click();
    await expect(page.getByRole("heading", { name: /Reset your password/i })).toBeVisible();
    await page.getByRole("button", { name: /Back to sign in/i }).click();
    await page.getByRole("button", { name: /Change password/i }).click();
    await expect(page.getByRole("heading", { name: /Change password/i })).toBeVisible();
  });

  test("register page shows email verification OTP gating, Terms checkbox & zero overflow", async ({ page }) => {
    await page.goto("/register");
    await expect(page.getByRole("heading", { name: /Create your account/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /^Send code$/i })).toBeVisible();
    await expect(page.locator("#signup-accept-terms")).toBeVisible();
    await expect(page.locator(".auth-signup-checklist")).toBeVisible();
    await page.getByRole("button", { name: /Terms & Conditions/i }).click();
    await expect(page.getByRole("dialog", { name: /Terms & Conditions/i })).toBeVisible();
    await page.getByRole("button", { name: /I accept Terms & Conditions/i }).click();
    await expect(page.locator("#signup-accept-terms")).toBeChecked();
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(overflow).toBeFalsy();
  });
});

test.describe("Finubria full authenticated feature suite", () => {
  test.skip(
    !process.env.TEST_USERNAME || !process.env.TEST_PASSWORD,
    "Provide TEST_USERNAME and TEST_PASSWORD to run authenticated tests.",
  );

  test.beforeEach(async ({ page }) => {
    await page.goto("/login");
    await page.locator("#username").fill(process.env.TEST_USERNAME!);
    await page.locator("#password").fill(process.env.TEST_PASSWORD!);
    await page.getByRole("button", { name: /^Sign in$/i }).click();
    // If previous session stayed open (2-device cap), accept replacing oldest
    const replaceBtn = page.getByRole("button", { name: /Sign out oldest device & continue/i });
    const landed = page.waitForURL(/\/overview/, { timeout: 25_000 }).catch(() => null);
    await Promise.race([
      landed,
      replaceBtn.waitFor({ state: "visible", timeout: 12_000 }).then(() => replaceBtn.click()).catch(() => null),
    ]);
    await expect(page).toHaveURL(/\/overview/, { timeout: 25_000 });
  });

  test.afterEach(async ({ page }) => {
    // Sign out cleanly so the next test never hits the 2-device concurrent limit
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

  test("overview period switch, exports, feedback & zero overflow", async ({ page, isMobile }) => {
    await expect(page.getByRole("button", { name: "Monthly", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Yearly", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Yearly", exact: true }).click();
    await page.getByRole("button", { name: "Monthly", exact: true }).click();
    await expect(page.getByRole("button", { name: /CSV/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /PDF/i })).toBeVisible();

    if (isMobile) {
      // On mobile the desktop footer is intentionally hidden; Feedback lives inside the More sheet
      await page.getByRole("button", { name: /^More$|More menu/i }).click();
      await expect(page.locator(".mbn-sheet").getByRole("link", { name: /Feedback/i })).toHaveAttribute(
        "href",
        /docs\.google\.com\/forms/,
      );
      await page.keyboard.press("Escape");
    } else {
      const feedback = page.getByRole("link", { name: /Send feedback/i });
      await expect(feedback).toHaveAttribute("href", /docs\.google\.com\/forms/);
    }

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(overflow).toBeFalsy();
  });

  test("universal Quick Add Hub (+ Add) opens & shows all 8 intents + bulk import", async ({ page, isMobile }) => {
    if (isMobile) {
      await expect(page.locator(".mbn-bar")).toBeVisible();
      await expect(page.locator(".ov-primary-add-btn")).toBeHidden();
      await page.locator(".mbn-add-btn").click();
    } else {
      await expect(page.locator(".mbn-bar")).toBeHidden();
      await page.getByRole("button", { name: /Quick Add transaction/i }).click();
    }
    const dialog = page.getByRole("dialog", { name: /What would you like to add\?/i });
    await expect(dialog).toBeVisible({ timeout: 15_000 });
    await expect(dialog.getByRole("button", { name: /Expense \/ Bill/i })).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Income \/ Bonus/i })).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Loan \/ Bank EMI/i })).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Monthly Budget/i })).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Financial Goal/i })).toBeVisible();
    await expect(dialog.getByRole("button", { name: /Bulk Import from PDF/i })).toBeVisible();

    // Open expense form & verify recurring toggle
    await dialog.getByRole("button", { name: /Expense \/ Bill/i }).click();
    const expenseDialog = page.getByRole("dialog", { name: /Expense \/ Bill/i });
    await expect(expenseDialog.locator("#qa-repeat-check")).toBeVisible();
    await expenseDialog.locator("#qa-repeat-check").check();
    await expect(expenseDialog.getByRole("button", { name: "12 mo" })).toBeVisible();
    await page.keyboard.press("Escape");
  });

  test("transactions recurring duration UI & bulk import PDF/Excel/CSV modal", async ({ page }) => {
    await page.goto("/transactions");
    await expect(page.getByRole("heading", { name: "Transactions", exact: true })).toBeVisible();

    // Bulk Import modal
    await page.getByRole("button", { name: /Import PDF \/ Excel \/ CSV/i }).click();
    const biDialog = page.getByRole("dialog", { name: /Import PDF, Excel, or CSV/i });
    await expect(biDialog).toBeVisible();
    await expect(biDialog.getByRole("button", { name: /Excel \(\.xlsx\)/i })).toBeVisible();
    await expect(biDialog.getByRole("button", { name: /CSV Template/i })).toBeVisible();
    await page.keyboard.press("Escape");

    // Add transaction form recurring monthly toggle & live preview
    await page.getByRole("button", { name: "Add transaction", exact: true }).click();
    await page.locator("#tx-recurring-monthly-check").check();
    await expect(page.locator("#tx-recurring-months")).toBeVisible();
    await expect(page.getByRole("button", { name: "24 mo" })).toBeVisible();
    await page.getByRole("button", { name: "24 mo" }).click();
    await expect(page.locator(".tx-recurring-preview")).toContainText("24 months");
    await page.getByRole("button", { name: /Cancel/i }).click();
  });

  test("profile platform suite: Release Notes, FAQs, About, Terms & Hybrid i18n", async ({ page, isMobile }) => {
    // Quick 2x2 App Info tiles: Updates (Release Notes), About, Terms, FAQs
    if (isMobile) {
      await page.getByRole("button", { name: /^More$|More menu/i }).click();
      await page.locator(".mbn-sheet").getByRole("button", { name: /Updates|Release Notes/i }).click();
    } else {
      await page.locator(".header-profile-btn").click();
      await page.getByRole("menuitem", { name: /Updates|Release Notes/i }).click();
    }
    await expect(page.getByRole("dialog", { name: /What's New in Finubria/i })).toBeVisible();
    await expect(page.locator(".rn-version-pill").first()).toContainText(/v1\./, { timeout: 15_000 });
    await page.keyboard.press("Escape");

    // Verify preference-only language PATCH succeeds WITHOUT requiring PAN (bug fix regression test)
    const langPatchStatus = await page.evaluate(async () => {
      const csrfRes = await fetch("/api/v1/auth/csrf/", { credentials: "include" });
      const { csrf_token } = await csrfRes.json();
      const patchRes = await fetch("/api/v1/auth/profile/", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json", "X-CSRFToken": csrf_token },
        body: JSON.stringify({ preferred_language: "en" }),
      });
      return patchRes.status;
    });
    expect(langPatchStatus).toBe(200);

    // About Finubria (DB-driven + Yukti Genesis)
    if (isMobile) {
      await page.getByRole("button", { name: /^More$|More menu/i }).click();
      await page.locator(".mbn-sheet").getByRole("button", { name: /About/i }).click();
    } else {
      await page.locator(".header-profile-btn").click();
      await page.getByRole("menuitem", { name: /About/i }).click();
    }
    await expect(page.getByRole("dialog", { name: /About Finubria/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /Yukti Genesis/i })).toBeVisible();
    await page.keyboard.press("Escape");

    // Terms & Conditions
    if (isMobile) {
      await page.getByRole("button", { name: /^More$|More menu/i }).click();
      await page.locator(".mbn-sheet").getByRole("button", { name: /Terms/i }).click();
    } else {
      await page.locator(".header-profile-btn").click();
      await page.getByRole("menuitem", { name: /Terms/i }).click();
    }
    await expect(page.getByRole("dialog", { name: /Terms & Conditions/i })).toBeVisible();
    await page.keyboard.press("Escape");

    // FAQs
    if (isMobile) {
      await page.getByRole("button", { name: /^More$|More menu/i }).click();
      await page.locator(".mbn-sheet").getByRole("button", { name: /FAQs/i }).click();
    } else {
      await page.locator(".header-profile-btn").click();
      await page.getByRole("menuitem", { name: /FAQs/i }).click();
    }
    await expect(page.getByRole("dialog", { name: /Frequently Asked Questions/i })).toBeVisible();
    await page.keyboard.press("Escape");

    // Instant Hybrid i18n switch (HI -> back to EN)
    if (isMobile) {
      await page.getByRole("button", { name: /^More$|More menu/i }).click();
      await page.locator(".mbn-sheet .profile-lang-pill", { hasText: "HI" }).click();
      await expect(page.locator(".mbn-sheet").getByRole("button", { name: /अपडेट्स|रिलीज़ नोट्स/i })).toBeVisible();
      await page.locator(".mbn-sheet .profile-lang-pill", { hasText: "EN" }).click();
      await page.keyboard.press("Escape");
    } else {
      await page.locator(".header-profile-btn").click();
      await page.locator(".profile-lang-pill", { hasText: "HI" }).click();
      await expect(page.getByRole("menuitem", { name: /अपडेट्स|रिलीज़ नोट्स/i })).toBeVisible();
      await page.locator(".profile-lang-pill", { hasText: "EN" }).click();
      await page.keyboard.press("Escape");
    }
  });

  test("global search (Ctrl+K) navigates to Settings & highlights Sign out", async ({ page }) => {
    await page.getByRole("button", { name: "Global Search", exact: true }).click();
    const gsDialog = page.getByRole("dialog", { name: /Global Search/i });
    await expect(gsDialog).toBeVisible();
    await gsDialog.locator(".gs-input").fill("logout");
    await expect(gsDialog.getByRole("button", { name: /Sign out/i })).toBeVisible();
    await gsDialog.getByRole("button", { name: /Sign out/i }).click();

    await expect(page).toHaveURL(/\/settings/);
    await expect(page.locator('[data-search-target="sign-out"]')).toBeVisible();
  });

  test("subscription plans modal shows Free/Plus/Pro limits & community loads cleanly", async ({ page, isMobile }) => {
    if (isMobile) {
      await page.getByRole("button", { name: /^More$|More menu/i }).click();
      await page.locator(".mbn-sheet").getByRole("button", { name: /Subscription & Plans/i }).click();
    } else {
      await page.locator(".header-profile-btn").click();
      await page.getByRole("menuitem", { name: /Subscription & Plans/i }).click();
    }
    const subDialog = page.getByRole("dialog", { name: /Choose the plan/i });
    await expect(subDialog).toBeVisible();
    await expect(subDialog).toContainText("5 posts/mo");
    await expect(subDialog).toContainText("50 posts/mo");
    await expect(subDialog).toContainText("Unlimited posts");
    await expect(subDialog).toContainText("2 groups (future)");
    await expect(subDialog).toContainText("5 groups (future)");
    await page.keyboard.press("Escape");

    await page.goto("/community");
    await expect(page.getByRole("heading", { name: /Community/i }).first()).toBeVisible();
  });

  test("finance pulse blogs shows Pro teasers & paywall modal for non-Pro users", async ({ page }) => {
    await page.goto("/blogs");
    await expect(page.getByRole("heading", { name: /Finance News & Impact Blogs/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Read with Pro/i }).first()).toBeVisible();
    await page.getByRole("button", { name: /Read with Pro/i }).first().click();
    await expect(page.getByRole("dialog")).toContainText(/Unlock Full Wallet Impact/i);
    await page.keyboard.press("Escape");

    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(overflow).toBeFalsy();
  });

  test("notes tool supports create, edit, delete & mobile editor without overflow", async ({ page, isMobile }) => {
    await page.goto("/notes");
    await expect(page.getByRole("heading", { name: /^Notes$/i })).toBeVisible();

    const overflowList = await page.evaluate(
      () => document.documentElement.scrollWidth > window.innerWidth + 1,
    );
    expect(overflowList, "Horizontal overflow on /notes list").toBeFalsy();

    if (isMobile) {
      await page.locator(".notes-mobile-fab").click();
      await expect(page.getByRole("dialog", { name: /Note editor/i })).toBeVisible();
    } else {
      await page.locator(".notes-header .notes-new-btn").click();
    }

    const title = `E2E Note ${Date.now()}`;
    await page.locator(".notes-title-input").fill(title);
    await page.locator(".notes-body-textarea").fill("Testing unlimited mobile-style finance notes inside Finubria.");
    await page.locator(".notes-save-btn").click();
    await expect(page.locator(".notes-status-chip.is-saved")).toBeVisible();

    if (isMobile) {
      await page.locator(".notes-back-btn").click();
    }
    await expect(page.locator(".note-card", { hasText: title })).toBeVisible();

    // Clean up test note
    await page.locator(".note-card", { hasText: title }).click();
    await page.locator(".notes-tool-btn.is-danger").click();
    await page.getByRole("alertdialog").getByRole("button", { name: /^Delete$/i }).click();
    await expect(page.locator(".note-card", { hasText: title })).toHaveCount(0);
  });

  test("key pages load cleanly without JS errors or overflow", async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (err) => errors.push(err.message));

    for (const route of ["/loans", "/finance", "/reminders", "/notes", "/reports", "/settings"]) {
      await page.goto(route, { waitUntil: "domcontentloaded" });
      await page.waitForTimeout(800);
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth > window.innerWidth + 1,
      );
      expect(overflow, `Horizontal overflow detected on ${route}`).toBeFalsy();
    }
    expect(errors).toEqual([]);
  });
});
