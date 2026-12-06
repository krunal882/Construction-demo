import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { test } from "node:test";
import { chromium } from "playwright-core";

const baseURL = process.env.SITETRACK_QA_ORIGIN ?? "http://localhost:5173";
const password = process.env.SITETRACK_QA_PASSWORD;
const timeout = 45000;
const visible = (locator) => locator.waitFor({ state: "visible", timeout });
const button = (page, name) => page.getByRole("button", { name, exact: true });

async function isolatedBrowser(viewport, run) {
  assert.ok(
    password,
    "Set SITETRACK_QA_PASSWORD for the seeded QA environment",
  );
  const profile = await mkdtemp(join(tmpdir(), "sitetrack-browser-"));
  let context;
  try {
    context = await chromium.launchPersistentContext(profile, {
      baseURL,
      executablePath: process.env.SITETRACK_CHROMIUM_PATH,
      viewport,
    });
    context.setDefaultTimeout(timeout);
    await run(context.pages()[0], context);
  } finally {
    await context?.close();
    await rm(profile, { recursive: true, force: true, maxRetries: 3 });
  }
}

async function login(page, email) {
  await page.goto("/login", { waitUntil: "domcontentloaded", timeout });
  await page.getByLabel(/^Email/).fill(email);
  await page.getByLabel(/^Password/).fill(password);
  await button(page, "Sign in").click();
  await visible(button(page, "Sign out"));
}

test(
  "logout and account changes retire protected views in other tabs",
  { timeout: 120000 },
  async () => {
    await isolatedBrowser(
      { width: 1440, height: 900 },
      async (admin, context) => {
        await login(admin, "admin.northfield@example.com");
        await admin.goto("/expenses", {
          waitUntil: "domcontentloaded",
          timeout,
        });
        const oldGrid = admin.getByRole("grid", {
          name: "Expenses",
          exact: true,
        });
        await visible(oldGrid);

        const other = await context.newPage();
        await other.goto("/", { waitUntil: "domcontentloaded", timeout });
        await button(other, "Sign out").click();
        await visible(button(other, "Sign in"));
        await oldGrid.waitFor({ state: "detached", timeout: 8000 });
        assert.equal((await admin.request.get("/api/auth/me")).status(), 401);

        await login(other, "contractor.northfield@example.com");
        await visible(
          admin.getByRole("link", { name: "My contractor work", exact: true }),
        );
        assert.equal(
          await admin
            .getByRole("link", { name: "Expenses", exact: true })
            .count(),
          0,
        );
        assert.equal((await admin.request.get("/api/expenses")).status(), 403);
        await admin.goto("/expenses", {
          waitUntil: "domcontentloaded",
          timeout,
        });
        await visible(
          admin.getByText("You do not have permission to view this page."),
        );
      },
    );
  },
);

test(
  "a late unauthorized response cannot clear a newer session",
  { timeout: 120000 },
  async () => {
    await isolatedBrowser(
      { width: 1440, height: 900 },
      async (tab, context) => {
        const reply = Promise.withResolvers();
        const readAll = "**/api/notifications/read-all";
        const unauthorized = {
          status: 401,
          json: { success: false, message: "Sign in to continue" },
        };
        await tab.route("**/api/notifications/unread-count", (route) =>
          route.fulfill({ json: { success: true, data: { count: 1 } } }),
        );
        await tab.route(readAll, async (route) => {
          await reply.promise;
          await route.fulfill(unauthorized);
        });

        await login(tab, "admin.northfield@example.com");
        const other = await context.newPage();
        await other.goto("/", { waitUntil: "domcontentloaded", timeout });
        await visible(button(other, "Sign out"));
        await button(tab, "Notifications, 1 unread").click();

        try {
          await Promise.all([
            tab.waitForRequest(readAll),
            button(tab, "Mark all read").click(),
          ]);
          await button(other, "Sign out").click();
          await visible(button(tab, "Sign in"));
          await login(other, "contractor.northfield@example.com");
          await visible(tab.getByRole("link", { name: "My contractor work" }));

          const delayed = tab.waitForResponse(readAll);
          reply.resolve();
          const response = await delayed;
          assert.equal(response.status(), 401);
          await response.finished();
          await tab.getByRole("link", { name: "Profile", exact: true }).click();
          await visible(tab.getByText("contractor.northfield@example.com"));

          await tab.route("**/api/notifications?*", (route) =>
            route.fulfill(unauthorized),
          );
          await button(tab, "Notifications, 1 unread").click();
          await visible(button(tab, "Sign in"));
        } finally {
          reply.resolve();
        }
      },
    );
  },
);

test(
  "mobile navigation is keyboard operable and the dashboard fits the viewport",
  { timeout: 90000 },
  async () => {
    await isolatedBrowser({ width: 390, height: 844 }, async (page) => {
      await login(page, "engineer.northfield@example.com");
      await visible(
        page.getByRole("heading", { name: "Dashboard", exact: true }),
      );
      await visible(page.getByText("Pending tasks", { exact: true }));
      assert.equal(
        await page.getByText("Estimated budgets", { exact: true }).count(),
        0,
      );
      assert.ok(
        await page
          .locator("html")
          .evaluate((root) => root.scrollWidth <= root.clientWidth),
      );
      const menu = button(page, "Open navigation");
      await menu.focus();
      await menu.press("Enter");
      await visible(button(page, "Close navigation"));
      await page
        .getByRole("navigation", { name: "Main" })
        .getByRole("link", { name: "Projects", exact: true })
        .click();
      await visible(
        page.getByRole("heading", { name: "Projects", exact: true }),
      );
      await button(page, "Close navigation").waitFor({
        state: "hidden",
        timeout,
      });
    });
  },
);
