import { expect, test } from "@playwright/test";

test.describe("OBAF End-to-End Platform Admin, 4-Gate Isolation & PQC PDF Flow", () => {
  test("creates billing-only tenant, blocks /inventory, toggles inventory ON, finalizes invoice deducting stock, verifies PQC QR", async ({
    page,
  }) => {
    const uniqueSlug = `e2e-cnf-${Date.now().toString().slice(-6)}`;

    // 1. Login as Platform Admin
    await page.goto("/login");
    await page.getByLabel("Email Address").fill("admin@obaf.local");
    await page.getByLabel("Password").fill("ChangeMe!OBAF2026");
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
    await page.goto(tenantConfigUrl);
    await page.getByTestId("toggle-inventory").click();
    await expect(page.getByText(/ENABLED immediately/i)).toBeVisible();

    // 6. Verify /inventory is now unlocked immediately!
    await page.goto("/inventory");
    await expect(page.getByRole("heading", { name: /Inventory & Godown Operations/i })).toBeVisible();

    // Add Godown
    await page.getByRole("button", { name: /Godowns/i }).click();
    await page.getByPlaceholder("GDN-NGP-2").fill("GDN-E2E-1");
    await page.getByPlaceholder("MIDC Hingna Depot").fill("E2E Depot");
    await page.getByRole("button", { name: /Create Godown/i }).click();
    await expect(page.getByText("E2E Depot")).toBeVisible();

    // 7. Go to Billing -> create Party & Catalog Item -> GRN inward -> Invoice finalizing atomically deducts stock!
    await page.goto("/billing");
    await page.getByRole("button", { name: /Customers/i }).click();
    await page.locator("form").getByRole("button", { name: /Add Customer/i }).isVisible();
    const partyForm = page.locator("form").first();
    await partyForm.locator("input").nth(0).fill("E2E Buyer");
    await partyForm.locator("button[type='submit']").click();
    await expect(page.getByText("E2E Buyer")).toBeVisible();

    await page.getByRole("button", { name: /Catalog/i }).click();
    const itemForm = page.locator("form").first();
    await itemForm.locator("input").nth(0).fill("E2E-SKU-1");
    await itemForm.locator("input").nth(1).fill("E2E Widget");
    await itemForm.locator("button[type='submit']").click();
    await expect(page.getByText("E2E Widget")).toBeVisible();

    // GRN 100 units
    await page.goto("/inventory");
    await page.getByRole("button", { name: /GRN Inward/i }).click();
    await page.getByPlaceholder("BATCH-2026-A").fill("BATCH-E2E-1");
    await page.getByRole("button", { name: /Record GRN/i }).click();
    await expect(page.getByText("BATCH-E2E-1")).toBeVisible();
    await expect(page.getByText("100.0000 BOX")).toBeVisible();

    // Create & finalize invoice for qty 15 -> deducts stock 100 -> 85!
    await page.goto("/billing");
    await page.getByRole("button", { name: /New Invoice/i }).click();
    const qtyInput = page.locator("input[type='number']").first();
    await qtyInput.fill("15");
    await page.getByRole("button", { name: /Create & Finalize/i }).click();
    await expect(page.getByRole("cell", { name: /INV\// }).first()).toBeVisible();

    // Verify real pure-JS PDF download returns valid PDF bytes
    const pdfHref = await page.locator("a[href^='/api/pdf/invoice/']").first().getAttribute("href");
    expect(pdfHref).toBeTruthy();
    const pdfResp = await page.request.get(pdfHref!);
    expect(pdfResp.status()).toBe(200);
    expect(pdfResp.headers()["content-type"]).toContain("application/pdf");
    const pdfBytes = await pdfResp.body();
    expect(pdfBytes.subarray(0, 5).toString("ascii")).toBe("%PDF-");

    // Open verification link (/verify/DOC-...) and assert quantum-safe signature verified!
    const verifyLink = page.locator("a[href^='/verify/DOC-']").first();
    const verifyHref = await verifyLink.getAttribute("href");
    expect(verifyHref).toBeTruthy();
    await page.goto(verifyHref!);
    await expect(page.getByText(/Quantum-Safe Signature Verified/i)).toBeVisible();
    await expect(page.getByText(/BOTH Ed25519 & ML-DSA-65 PASS/i)).toBeVisible();

    // Confirm atomic inventory deduction (100 - 15 = 85.0000)!
    await page.goto("/inventory");
    await expect(page.getByText("85.0000 BOX")).toBeVisible();
  });
});
