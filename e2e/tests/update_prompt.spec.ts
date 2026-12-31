import { expect, test } from "@playwright/test";

test.describe("Deployment UpdatePrompt reliability (Desktop & Mobile)", () => {
  test("stays silent when current build matches /version.json & /index.html", async ({ page }) => {
    await page.goto("/login");
    await page.waitForTimeout(500);
    const diag = await page.evaluate(async () => {
      const fn = (window as unknown as Record<string, () => Promise<unknown>>).__finubriaCheckUpdate;
      return fn ? await fn() : null;
    });
    expect(diag).not.toBeNull();
    expect((diag as { triggered: boolean }).triggered).toBe(false);
    await expect(page.getByRole("dialog", { name: /New update available/i })).toHaveCount(0);
  });

  test("requests /version.json with POST first to bypass Amplify CloudFront cache", async ({ page }) => {
    const methods: string[] = [];
    await page.route("**/version.json*", (route) => {
      methods.push(route.request().method());
      return route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "x-cache": "Miss from cloudfront", "x-amplify-cache": "Miss" },
        body: JSON.stringify({
          timestamp: Date.now() + 60_000,
          buildId: `${Date.now()}-postcheck`,
          builtAt: new Date().toISOString(),
        }),
      });
    });

    await page.goto("/login");
    const diag = await page.evaluate(async () => {
      const fn = (window as unknown as Record<string, () => Promise<unknown>>).__finubriaCheckUpdate;
      return await fn();
    });
    expect(methods[0]).toBe("POST");
    expect((diag as { method: string; triggered: boolean }).method).toBe("POST");
    expect((diag as { triggered: boolean }).triggered).toBe(true);
    await expect(page.getByRole("dialog", { name: /New update available/i })).toBeVisible();
  });

  test("shows popup when /version.json has a newer deployment and hides on Continue", async ({ page }) => {
    await page.goto("/login");
    const currentTs = await page.evaluate(() =>
      Number(document.querySelector('meta[name="app-build-timestamp"]')?.getAttribute("content") || "0"),
    );
    expect(currentTs).toBeGreaterThan(0);

    const newerTs = currentTs + 60_000;
    await page.route("**/version.json*", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "x-cache": "Miss from cloudfront", "x-amplify-cache": "Miss" },
        body: JSON.stringify({
          timestamp: newerTs,
          buildId: `${newerTs}-newbuild`,
          builtAt: new Date(newerTs).toISOString(),
        }),
      }),
    );

    await page.evaluate(async () => {
      const fn = (window as unknown as Record<string, () => Promise<unknown>>).__finubriaCheckUpdate;
      await fn();
    });

    const dialog = page.getByRole("dialog", { name: /New update available/i });
    await expect(dialog).toBeVisible();
    await dialog.getByRole("button", { name: /^Continue$/i }).click();
    await expect(dialog).toBeHidden();

    // Must stay silent for the same already-seen build
    const diagAgain = await page.evaluate(async () => {
      const fn = (window as unknown as Record<string, () => Promise<unknown>>).__finubriaCheckUpdate;
      return await fn();
    });
    expect((diagAgain as { triggered: boolean; reason: string }).triggered).toBe(false);
    expect((diagAgain as { reason: string }).reason).toBe("already-seen");
    await expect(dialog).toBeHidden();
  });

  test("falls back to /index.html meta when /version.json is stale/cached by CDN", async ({ page }) => {
    await page.goto("/login");
    const currentTs = await page.evaluate(() =>
      Number(document.querySelector('meta[name="app-build-timestamp"]')?.getAttribute("content") || "0"),
    );
    expect(currentTs).toBeGreaterThan(0);

    const newerTs = currentTs + 120_000;
    await page.route("**/version.json*", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "x-cache": "Hit from cloudfront", "x-amplify-cache": "Hit" },
        body: JSON.stringify({
          timestamp: currentTs,
          buildId: "old-build",
          builtAt: new Date(currentTs).toISOString(),
        }),
      }),
    );
    await page.route("**/index.html*", (route) =>
      route.fulfill({
        status: 200,
        contentType: "text/html",
        headers: { "x-cache": "Miss from cloudfront", "x-amplify-cache": "Miss" },
        body: `<!doctype html><html><head><meta name="app-build-timestamp" content="${newerTs}" /><meta name="app-build-id" content="${newerTs}-fresh" /></head><body></body></html>`,
      }),
    );

    const diag = await page.evaluate(async () => {
      const fn = (window as unknown as Record<string, () => Promise<unknown>>).__finubriaCheckUpdate;
      return await fn();
    });
    expect((diag as { source: string; triggered: boolean }).source).toBe("index.html");
    expect((diag as { triggered: boolean }).triggered).toBe(true);
    await expect(page.getByRole("dialog", { name: /New update available/i })).toBeVisible();
  });

  test("detects changed entry JS/CSS bundle hash even when timestamp matches", async ({ page }) => {
    await page.goto("/login");
    const currentTs = await page.evaluate(() =>
      Number(document.querySelector('meta[name="app-build-timestamp"]')?.getAttribute("content") || "0"),
    );
    const currentBuildId = await page.evaluate(
      () => document.querySelector('meta[name="app-build-id"]')?.getAttribute("content") || "",
    );

    await page.route("**/version.json*", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ timestamp: currentTs, buildId: currentBuildId }),
      }),
    );
    await page.route("**/index.html*", (route) =>
      route.fulfill({
        status: 200,
        contentType: "text/html",
        headers: { "x-cache": "Miss from cloudfront", "x-amplify-cache": "Miss" },
        body: `<!doctype html><html><head><meta name="app-build-timestamp" content="${currentTs}" /><meta name="app-build-id" content="${currentBuildId}" /><link rel="stylesheet" crossorigin href="/assets/index-NEWCSS99.css"><script type="module" crossorigin src="/assets/index-NEWJS999.js"></script></head><body></body></html>`,
      }),
    );

    const diag = await page.evaluate(async () => {
      const fn = (window as unknown as Record<string, () => Promise<unknown>>).__finubriaCheckUpdate;
      return await fn();
    });
    expect((diag as { triggered: boolean; reason: string }).triggered).toBe(true);
    expect((diag as { reason: string }).reason).toBe("entry-script-changed");
    await expect(page.getByRole("dialog", { name: /New update available/i })).toBeVisible();
  });

  test("checks for updates automatically when navigating to another SPA route", async ({ page }) => {
    await page.goto("/login");
    const currentTs = await page.evaluate(() =>
      Number(document.querySelector('meta[name="app-build-timestamp"]')?.getAttribute("content") || "0"),
    );
    const currentBuildId = await page.evaluate(
      () => document.querySelector('meta[name="app-build-id"]')?.getAttribute("content") || "",
    );

    let deployLive = false;
    await page.route("**/version.json*", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        headers: { "x-cache": "Miss from cloudfront", "x-amplify-cache": "Miss" },
        body: JSON.stringify(
          deployLive
            ? { timestamp: currentTs + 180_000, buildId: `${currentTs + 180_000}-nav` }
            : { timestamp: currentTs, buildId: currentBuildId },
        ),
      }),
    );

    // Wait for initial 1.5s check to finish cleanly against the matching build
    await page.waitForTimeout(2300);
    await expect(page.getByRole("dialog", { name: /New update available/i })).toHaveCount(0);

    // Now simulate a new deployment going live while the tab stays open, and navigate
    deployLive = true;
    const createAccountLink = page.getByRole("link", { name: /Create an account|Sign up|Register/i }).first();
    await createAccountLink.click();

    await expect(page.getByRole("dialog", { name: /New update available/i })).toBeVisible({ timeout: 5000 });
  });
});
