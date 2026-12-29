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
    // Check governance panels incl. new Client Portal Access onboarding UI (G24)
    await page.goto(tenantConfigUrl);
    await expect(page.getByRole("button", { name: /Export Signed Blueprint/i })).toBeVisible();
    await expect(page.getByText(/Workspace Limits \(Quotas\)/i)).toBeVisible();
    await expect(page.getByText(/Client Portal Access/i)).toBeVisible();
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

    // Verify real GSTR-1 JSON & CSV export endpoints return valid data and security headers
    const gstrMonth = new Date().toISOString().slice(0, 7);
    const gstrJsonResp = await page.request.get(`/api/exports/gstr1?month=${gstrMonth}&format=json`);
    expect(gstrJsonResp.status()).toBe(200);
    expect(gstrJsonResp.headers()["x-content-type-options"]).toBe("nosniff");
    expect(gstrJsonResp.headers()["cache-control"]).toContain("no-store");
    const gstrBody = await gstrJsonResp.json();
    expect(gstrBody.summary.includedInvoices).toBeGreaterThanOrEqual(1);
    const gstrCsvResp = await page.request.get(`/api/exports/gstr1?month=${gstrMonth}&format=csv`);
    expect(gstrCsvResp.status()).toBe(200);
    expect(await gstrCsvResp.text()).toContain("Section");

    // Verify /dashboard Cashflow Pulse & Command Palette (Cmd+K / Consistent Help)
    await page.goto("/dashboard");
    await expect(page.getByText(/30-Day Cashflow & Receivables Aging/i)).toBeVisible();
    await expect(page.getByText(/Needs Attention Today/i)).toBeVisible();
    await page.getByRole("button", { name: /Keyboard shortcuts and help/i }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toBeHidden();
    await page.getByRole("button", { name: /Quick search and commands/i }).click();
    await expect(page.getByRole("combobox", { name: /Jump to module or action/i })).toBeFocused();
    await page.keyboard.type("New Invoice");
    await page.keyboard.press("Enter");
    await page.waitForURL(/\/billing\?tab=new/);
    await expect(page.getByRole("heading", { name: /Create Invoice/i })).toBeVisible();

    // Open verification link (/verify/DOC-...) and assert quantum-safe signature verified!
    await page.goto("/billing");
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

    // Deep Verticals end-to-end smoke: toggle route_deposits, warehouse_gate, events_catering ON and exercise live DB actions
    await page.goto(tenantConfigUrl);
    await page.getByTestId("toggle-route_deposits").click();
    await expect(page.getByText(/ENABLED immediately/i)).toBeVisible();
    await page.getByTestId("toggle-warehouse_gate").click();
    await page.getByTestId("toggle-events_catering").click();

    await page.goto("/jars");
    await expect(page.getByRole("heading", { name: /Water Jar & Deposit Route OS/i })).toBeVisible();
    await page.getByLabel("Customer / Office").fill("E2E Water Clinic");
    await page.getByRole("button", { name: /Add Customer/i }).click();
    await expect(page.getByText("E2E Water Clinic", { exact: true }).first()).toBeVisible();
    await page.getByRole("button", { name: /Log Trip/i }).first().click();
    await page.getByLabel("Full jars delivered").fill("3");
    await page.getByLabel("Empty jars returned").fill("1");
    await page.getByRole("button", { name: /^Save$/ }).click();
    await expect(page.getByText("2 jars", { exact: true })).toBeVisible();
    await expect(page.getByText("Recent Deliveries & Returns")).toBeVisible();

    await page.goto("/gate");
    await expect(page.getByRole("heading", { name: /Warehouse Gate-In & Dock TAT/i })).toBeVisible();
    await page.getByLabel("Vehicle Number").fill("MH31E2E99");
    await page.getByLabel("Transporter Name").fill("E2E Logistics");
    await page.getByRole("button", { name: /Issue Gate-In Pass/i }).click();
    await expect(page.getByText("MH31E2E99", { exact: true }).first()).toBeVisible();
    await page.getByRole("button", { name: /Check Out/i }).first().click();
    await expect(page.getByRole("alertdialog")).toBeVisible();
    await page.getByRole("button", { name: /Confirm Check Out/i }).click();
    await expect(page.getByText("Exited", { exact: true }).first()).toBeVisible();

    await page.goto("/events");
    await expect(page.getByRole("heading", { name: /Tent House & Catering Inventory/i })).toBeVisible();
    await page.getByLabel("Event Name").fill("E2E Reception");
    await page.getByLabel("Client Name").fill("E2E Host");
    await page.getByLabel("Venue / Lawn").fill("Grand Lawn");
    await page.getByRole("button", { name: /Save Event Booking/i }).click();
    await expect(page.getByText("E2E Reception", { exact: true }).first()).toBeVisible();
    await page.getByRole("button", { name: /Add Item/i }).first().click();
    await page.getByLabel("Extra item name").fill("Tables");
    await page.getByRole("button", { name: /^Add$/ }).click();
    await expect(page.getByText("Tables", { exact: true }).first()).toBeVisible();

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

    // Verify 390px mobile AND 768px tablet layouts have zero horizontal overflow across verticals
    for (const vp of [{ width: 390, height: 844 }, { width: 768, height: 1024 }]) {
      await page.setViewportSize(vp);
      for (const route of ["/jars", "/gate", "/events", "/account"]) {
        await page.goto(route);
        const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
        expect(overflow, `Overflow ${overflow}px on ${route} at ${vp.width}x${vp.height}`).toBeLessThanOrEqual(2);
      }
    }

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

    // Unauthenticated attachments & GSTR-1 export routes return 401 (never 500 or leak)
    const unauthAtt = await request.get("/api/attachments?entityType=invoice&entityId=test");
    expect(unauthAtt.status()).toBe(401);
    const unauthGstr1 = await request.get("/api/exports/gstr1?month=2026-12");
    expect(unauthGstr1.status()).toBe(401);

    // Hardware/Watcher bridge APIs reject GET (405) and unauthenticated POST (401)
    for (const bridge of ["/api/integrations/lab-watcher", "/api/integrations/weighbridge"]) {
      const bGet = await request.get(bridge);
      expect(bGet.status(), `Expected 405 on GET ${bridge}`).toBe(405);
      const bNoAuth = await request.post(bridge, { data: { tenantSlug: "x" } });
      expect(bNoAuth.status(), `Expected 401 on POST ${bridge}`).toBe(401);
    }

    // All 9 deep-vertical routes redirect unauthenticated requests cleanly to /login?next=...
    for (const vRoute of ["/broker", "/gate", "/rmc", "/ipd", "/events", "/jars", "/solar", "/mill", "/jewellery"]) {
      const vr = await request.get(vRoute, { maxRedirects: 0 });
      expect(vr.status(), `Expected 307 redirect on ${vRoute}`).toBe(307);
      expect(decodeURIComponent(vr.headers()["location"] ?? "")).toContain(`/login?next=${vRoute}`);
    }

    // Malformed /verify doc ID never triggers 500
    const badVerify = await page.goto("/verify/INVALID-ID");
    expect(badVerify?.status()).toBeLessThan(500);
    expect(badVerify?.headers()["x-robots-tag"]).toContain("noindex");

    // SEO & PWA endpoints return 200 (including 512px maskable icon and offline fallback)
    for (const p of ["/manifest.webmanifest", "/robots.txt", "/sitemap.xml", "/icon", "/icon-512", "/apple-icon", "/offline"]) {
      const r = await request.get(p);
      expect(r.status(), `Expected 200 on ${p}`).toBe(200);
    }

    // Open redirect guard on login page keeps user on local origin
    await page.goto("/login?next=//evil.example.com");
    await expect(page).toHaveURL(/127\.0\.0\.1:\d+\/login/);
  });
});
