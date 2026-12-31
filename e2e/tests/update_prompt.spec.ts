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
    expect((diagAgain as { triggered: boolean }).triggered).toBe(false);
    await expect(dialog).toBeHidden();
  });

  test("falls back to /index.html meta when /version.json is stale/cached by CDN", async ({ page }) => {
    await page.goto("/login");
    const currentTs = await page.evaluate(() =>
      Number(document.querySelector('meta[name="app-build-timestamp"]')?.getAttribute("content") || "0"),
    );
    expect(currentTs).toBeGreaterThan(0);

    const newerTs = currentTs + 120_000;
    // Simulate CloudFront returning stale /version.json matching old build
    await page.route("**/version.json*", (route) =>
      route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          timestamp: currentTs,
          buildId: "old-build",
          builtAt: new Date(currentTs).toISOString(),
        }),
      }),
    );
    // Simulate fresh /index.html carrying newer build timestamp
    await page.route("**/index.html*", (route) =>
      route.fulfill({
        status: 200,
        contentType: "text/html",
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
});
