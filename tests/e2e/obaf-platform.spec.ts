import { expect, test } from "@playwright/test";

test.describe("OBAF End-to-End Platform Admin, 4-Gate Isolation, Security Headers & PQC PDF Flow", () => {
  test("creates billing-only tenant, blocks /inventory, toggles inventory ON, finalizes invoice deducting stock, verifies PQC QR", async ({
    page,
  }) => {
    const pageErrors: string[] = [];
    const consoleErrors: string[] = [];
    page.on("pageerror", (err) => pageErrors.push(err.message));
    page.on("console", (msg) => {
      if (msg.type() === "error") consoleErrors.push(msg.text());
    });

    const uniqueSlug = `e2e-cnf-${Date.now().toString().slice(-6)}`;

    // 0. First-time visitor landing page checks (mobile + skip link + plain English)
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/");
    await expect(page.getByRole("heading", { name: /One calm workspace for your entire business/i })).toBeVisible();
    await expect(page.getByRole("link", { name: /Skip to main content/i })).toBeAttached();
    const homeOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(homeOverflow).toBeLessThanOrEqual(2);
    await page.setViewportSize({ width: 1280, height: 720 });

    // 1. Login as Platform Admin (also verify Show/Hide Password toggle)
    await page.goto("/login");
    await page.getByLabel("Email Address").fill("admin@obaf.local");
    const pwInput = page.getByLabel("Password", { exact: true });
    await pwInput.fill("ChangeMe!OBAF2026");
    await page.getByRole("button", { name: /Show password/i }).click();
    await expect(pwInput).toHaveAttribute("type", "text");
    await page.getByRole("button", { name: /Hide password/i }).click();
    await expect(pwInput).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: /Sign In/i }).click();
    await page.waitForURL(/\/(platform-admin|dashboard|billing)/);

    // 2. Navigate to Provisioning Wizard and create billing-only tenant
    await page.goto("/platform-admin/tenants/new?preset=billing_only");
    await page.getByLabel("Workspace Name").fill(`E2E Tenant ${uniqueSlug}`);
    await page.getByLabel("Tenant Slug").fill(uniqueSlug);
    await page.getByLabel("Legal Entity Name").fill(`E2E Legal ${uniqueSlug}`);
    await page.getByLabel("Owner Name").fill("E2E Owner");
    await page.getByLabel("Owner Email").fill(`owner@${uniqueSlug}.local`);
    await page.getByLabel("Temporary Password").fill("E2ePass!2026");
    await page.getByRole("button", { name: /Provision Tenant/i }).click();

    await page.waitForURL(/\/platform-admin\/tenants\/[0-9a-f-]+$/);
    const tenantConfigUrl = page.url();

    // 3. Switch into tenant workspace (only billing enabled -> lands on /billing)
    await page.getByRole("button", { name: /Open Tenant Workspace/i }).click();
    await page.waitForURL(/\/billing/);

    // 4. Verify Gate 3 blocks /inventory when module is disabled
    await page.goto("/inventory");
    await page.waitForURL(/\/module-disabled/);
    await expect(page.getByText(/Module Disabled/i)).toBeVisible();

    // 5. Platform Admin toggles inventory ON -> immediate read-your-own-writes unlock
    //    Also verify governance panels (Signed Blueprint Export, Quotas, Domains, Custom Fields, Webhooks) render
    await page.goto(tenantConfigUrl);
    await expect(page.getByRole("button", { name: /Export Signed Blueprint/i })).toBeVisible();
    await expect(page.getByText(/Workspace Limits \(Quotas\)/i)).toBeVisible();
    await expect(page.getByText(/Outbound Webhooks/i)).toBeVisible();
    await page.getByTestId("toggle-inventory").click();
    await expect(page.getByText(/ENABLED immediately/i)).toBeVisible();

    // 6. Verify /inventory is now unlocked immediately!
    await page.goto("/inventory");
    await expect(page.getByRole("heading", { name: /Inventory & Godown Operations/i })).toBeVisible();

    // Add Godown
    await page.getByRole("tab", { name: /Godowns/i }).click();
    await page.getByPlaceholder("GDN-NGP-2").fill("GDN-E2E-1");
    await page.getByPlaceholder("MIDC Hingna Depot").fill("E2E Depot");
    await page.getByRole("button", { name: /Create Godown/i }).click();
    await expect(page.getByText("E2E Depot")).toBeVisible();

    // 7. Go to Billing -> create Party & Catalog Item -> GRN inward -> Invoice finalizing atomically deducts stock!
    await page.goto("/billing");
    await page.getByRole("tab", { name: /Customers/i }).click();
    await expect(page.getByRole("button", { name: /Add Customer/i })).toBeVisible();
    const partyForm = page.locator("form").first();
    await partyForm.locator("input").nth(0).fill("E2E Buyer");
    await partyForm.locator("button[type='submit']").click();
    await expect(page.getByText("E2E Buyer")).toBeVisible();

    await page.getByRole("tab", { name: /Catalog/i }).click();
    const itemForm = page.locator("form").first();
    await itemForm.locator("input").nth(0).fill("E2E-SKU-1");
    await itemForm.locator("input").nth(1).fill("E2E Widget");
    await itemForm.locator("button[type='submit']").click();
    await expect(page.getByText("E2E Widget")).toBeVisible();

    // GRN 100 units
    await page.goto("/inventory");
    await page.getByRole("tab", { name: /GRN Inward/i }).click();
    await page.getByPlaceholder("BATCH-2026-A").fill("BATCH-E2E-1");
    await page.getByRole("button", { name: /Record GRN/i }).click();
    await expect(page.getByText("BATCH-E2E-1")).toBeVisible();
    await expect(page.getByText("100.0000 BOX")).toBeVisible();

    // Create & finalize multi-line invoice (add second line, then remove cleanly before submitting qty 15 -> deducts 100 -> 85)
    await page.goto("/billing");
    await page.getByRole("tab", { name: /New Invoice/i }).click();
    await page.getByRole("button", { name: /Add Another Line/i }).click();
    await expect(page.getByText(/Bill Items \(2\)/i)).toBeVisible();
    await page.getByRole("button", { name: /Remove line 2/i }).click();
    await expect(page.getByText(/Bill Items \(1\)/i)).toBeVisible();
    const qtyInput = page.locator("#bill-qty");
    await qtyInput.fill("15");
    await expect(page.getByText("Estimated Total", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: /Create & Finalize/i }).click();
    await expect(page.getByRole("cell", { name: /INV\// }).first()).toBeVisible();

    // Search filter shows friendly empty state on non-matching query, then resets cleanly
    const searchBills = page.getByRole("searchbox", { name: /Search invoices/i });
    await searchBills.fill("NO-SUCH-BILL-XYZ");
    await expect(page.getByText(/No matching bills/i)).toBeVisible();
    await page.getByRole("button", { name: /Reset Filters/i }).click();
    await expect(page.getByRole("cell", { name: /INV\// }).first()).toBeVisible();

    // Verify real pure-JS PDF download returns valid PDF bytes with private no-store headers
    const pdfHref = await page.locator("a[href^='/api/pdf/invoice/']").first().getAttribute("href");
    expect(pdfHref).toBeTruthy();
    const pdfResp = await page.request.get(pdfHref!);
    expect(pdfResp.status()).toBe(200);
    expect(pdfResp.headers()["content-type"]).toContain("application/pdf");
    expect(pdfResp.headers()["x-content-type-options"]).toBe("nosniff");
    expect(pdfResp.headers()["cache-control"]).toContain("no-store");
    const pdfBytes = await pdfResp.body();
    expect(pdfBytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    // Open verification link (/verify/DOC-...) and assert quantum-safe signature verified!
    const verifyLink = page.locator("a[href^='/verify/DOC-']").first();
    const verifyHref = await verifyLink.getAttribute("href");
    expect(verifyHref).toBeTruthy();
    const verifyResp = await page.goto(verifyHref!);
    expect(verifyResp?.headers()["x-robots-tag"]).toContain("noindex");
    expect(verifyResp?.headers()["cache-control"]).toContain("no-store");
    await expect(page.getByText(/Quantum-Safe Signature Verified/i)).toBeVisible();
    await expect(page.getByText(/BOTH Ed25519 & ML-DSA-65 PASS/i)).toBeVisible();

    // Confirm atomic inventory deduction (100 - 15 = 85.0000)!
    await page.goto("/inventory");
    await expect(page.getByText("85.0000 BOX")).toBeVisible();

    // Check Security & PQC Dashboard renders cleanly + accessible ConfirmDialog (no window.confirm)
    await page.goto("/platform-admin/security");
    await expect(page.getByRole("heading", { name: /Security|Cryptography/i }).first()).toBeVisible();
    await page.getByRole("button", { name: /Rotate Key/i }).first().click();
    await expect(page.getByRole("alertdialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("alertdialog")).toBeHidden();

    // Check /account 2FA self-service page loads cleanly
    await page.goto("/account");
    await expect(page.getByRole("heading", { name: /Your Account & Security/i })).toBeVisible();
    await expect(page.getByRole("button", { name: /Enable Two-Factor Authentication/i })).toBeVisible();

    // Responsive mobile viewport (390x844): drawer opens/closes with Escape, no horizontal overflow
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto("/billing");
    const billingOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(billingOverflow).toBeLessThanOrEqual(2);
    const menuBtn = page.getByRole("button", { name: /^Open menu$/i });
    await expect(menuBtn).toBeVisible();
    await menuBtn.click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();

    // Mobile Platform Admin nav strip visible and no overflow
    await page.goto("/platform-admin");
    await expect(page.getByRole("navigation", { name: /Mobile Platform Admin navigation/i })).toBeVisible();
    const adminOverflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(adminOverflow).toBeLessThanOrEqual(2);

    expect(pageErrors, `Unexpected page errors: ${pageErrors.join("; ")}`).toEqual([]);
    expect(consoleErrors, `Unexpected console errors: ${consoleErrors.join("; ")}`).toEqual([]);
  });

  test("enforces security headers, minimal health payload, strict cron auth, safe redirects, and SEO/PWA endpoints", async ({
    request,
    page,
  }) => {
    // Health check leaks zero internal version/runtime details
    const health = await request.get("/api/health");
    expect(health.status()).toBe(200);
    const healthBody = await health.json();
    expect(Object.keys(healthBody).sort()).toEqual(["status", "timestamp"]);
    expect(healthBody.status).toBe("ok");

    // Cron rejects GET (405), rejects query secret (401), rejects invalid bearer (401)
    const cronGet = await request.get("/api/cron/audit-checkpoint");
    expect(cronGet.status()).toBe(405);
    const cronQuery = await request.post("/api/cron/audit-checkpoint?secret=wrong");
    expect(cronQuery.status()).toBe(401);
    const cronBadBearer = await request.post("/api/cron/audit-checkpoint", {
      headers: { Authorization: "Bearer wrong-secret" },
    });
    expect(cronBadBearer.status()).toBe(401);

    // Unauthenticated redirect preserves search query and sets security headers
    const unauth = await request.get("/billing?tab=new", { maxRedirects: 0 });
    expect(unauth.status()).toBe(307);
    const loc = unauth.headers()["location"] ?? "";
    expect(loc).toContain("/login?next=");
    expect(decodeURIComponent(loc)).toContain("/billing?tab=new");
    expect(unauth.headers()["x-frame-options"]).toBe("DENY");
    expect(unauth.headers()["x-content-type-options"]).toBe("nosniff");
    expect(unauth.headers()["referrer-policy"]).toBe("strict-origin-when-cross-origin");
    expect(unauth.headers()["content-security-policy"]).toContain("nonce-");
    expect(unauth.headers()["cache-control"]).toContain("no-store");

    // Unauthenticated attachments route returns 401 (never 500 or leak)
    const unauthAtt = await request.get("/api/attachments?entityType=invoice&entityId=test");
    expect(unauthAtt.status()).toBe(401);

    // Malformed /verify doc ID never triggers 500
    const badVerify = await page.goto("/verify/INVALID-ID");
    expect(badVerify?.status()).toBeLessThan(500);
    expect(badVerify?.headers()["x-robots-tag"]).toContain("noindex");

    // SEO & PWA endpoints return 200
    for (const p of ["/manifest.webmanifest", "/robots.txt", "/sitemap.xml", "/icon", "/apple-icon"]) {
      const r = await request.get(p);
      expect(r.status(), `Expected 200 on ${p}`).toBe(200);
    }

    // Open redirect guard on login page keeps user on local origin
    await page.goto("/login?next=//evil.example.com");
    await expect(page).toHaveURL(/127\.0\.0\.1:3000\/login/);
  });
});
