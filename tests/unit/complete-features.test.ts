import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { normalizeAndValidateDomain } from "@/core/config/hostname";
import { validateCustomFields } from "@/core/custom-fields/schema";
import { computeMultiLineInvoiceTotals } from "@/modules/billing/math";
import {
  formatWebhookSignatureHeader,
  getPlatformMasterKeyring,
  signCheckpointWithPlatform,
  verifyPlatformSignedPayload,
} from "@/core/crypto";
import { getStorageAdapter } from "@/core/storage";
import { resolveDbConnectionConfig } from "@/db/config";

describe("Completed Platform Features Unit Tests", () => {
  it("validates custom domain hostnames strictly", () => {
    expect(normalizeAndValidateDomain("billing.acme.co.in")).toEqual({
      ok: true,
      domain: "billing.acme.co.in",
    });
    expect(normalizeAndValidateDomain("  APP.Example.COM. ")).toEqual({
      ok: true,
      domain: "app.example.com",
    });
    for (const bad of [
      "https://billing.acme.com",
      "billing.acme.com/path",
      "billing.acme.com:3000",
      "*.acme.com",
      "127.0.0.1",
      "localhost",
      "-bad.acme.com",
    ]) {
      expect(normalizeAndValidateDomain(bad).ok, `Should reject ${bad}`).toBe(false);
    }
  });

  it("validates dynamic custom fields and rejects unknown keys", () => {
    const defs = [
      { fieldKey: "broker_code", label: "Broker Code", fieldType: "text" as const, required: true },
      { fieldKey: "bags_limit", label: "Bags Limit", fieldType: "number" as const, required: false },
      { fieldKey: "tier", label: "Tier", fieldType: "select" as const, required: true, options: ["A", "B"] },
      { fieldKey: "expiry", label: "Expiry", fieldType: "date" as const, required: false },
      { fieldKey: "priority", label: "Priority", fieldType: "boolean" as const, required: false },
    ];
    const ok = validateCustomFields(defs, {
      broker_code: "BRK-9",
      bags_limit: "42",
      tier: "A",
      expiry: "2027-03-31",
      priority: true,
    });
    expect(ok).toEqual({
      broker_code: "BRK-9",
      bags_limit: 42,
      tier: "A",
      expiry: "2027-03-31",
      priority: true,
    });
    expect(() => validateCustomFields(defs, { broker_code: "X", tier: "Z" })).toThrow();
    expect(() => validateCustomFields(defs, { broker_code: "X", tier: "A", extraEvil: 1 })).toThrow();
  });

  it("computes multi-line exact BigInt invoice totals (GST split, IGST, Non-GST)", () => {
    const intra = computeMultiLineInvoiceTotals(
      [
        { qty: "2", rate: "100.00", taxRate: "18" }, // 200 + 36 (18+18)
        { qty: "1.5", rate: "50.00", taxRate: "5" }, // 75 + 3.75 (1.88+1.87)
      ],
      { taxMode: "GST", isInterState: false },
    );
    expect(intra.subtotal).toBe("275.00");
    expect(intra.taxTotal).toBe("39.75");
    expect(Number(intra.cgstTotal) + Number(intra.sgstTotal)).toBeCloseTo(39.75, 2);
    expect(intra.igstTotal).toBe("0.00");
    expect(intra.grandTotal).toBe("314.75");

    const inter = computeMultiLineInvoiceTotals(
      [{ qty: "3", rate: "100.00", taxRate: "12" }],
      { taxMode: "GST", isInterState: true },
    );
    expect(inter.igstTotal).toBe("36.00");
    expect(inter.cgstTotal).toBe("0.00");
    expect(inter.grandTotal).toBe("336.00");

    const nonGst = computeMultiLineInvoiceTotals(
      [{ qty: "2", rate: "250.00", taxRate: "18" }],
      { taxMode: "NON_GST", isInterState: false },
    );
    expect(nonGst.taxTotal).toBe("0.00");
    expect(nonGst.grandTotal).toBe("500.00");
  });

  it("signs & verifies Tenant Blueprint exports with Hybrid Ed25519 + ML-DSA-65 + SLH-DSA", () => {
    const blueprint = {
      schemaVersion: "obaf-blueprint-v1",
      tenant: { slug: "acme-billing", name: "Acme Billing" },
      modules: [{ moduleKey: "billing", enabled: true }],
    };
    const signed = signCheckpointWithPlatform(blueprint);
    const valid = verifyPlatformSignedPayload(blueprint, signed.signatureHybrid, signed.anchorSlh);
    expect(valid.hybridValid).toBe(true);
    expect(valid.slhValid).toBe(true);

    const tampered = { ...blueprint, tenant: { slug: "evil", name: "Evil" } };
    const invalid = verifyPlatformSignedPayload(tampered, signed.signatureHybrid, signed.anchorSlh);
    expect(invalid.hybridValid).toBe(false);
    expect(invalid.slhValid).toBe(false);
  });

  it("formats X-OBAF-Sig-PQC webhook headers with HMAC + hybrid signature envelope", () => {
    const ring = getPlatformMasterKeyring();
    const hdr = formatWebhookSignatureHeader(
      '{"event":"invoice.finalized"}',
      "super-secret-webhook-key",
      ring.signPriv,
      ring.signKid,
    );
    expect(hdr).toContain("t=");
    expect(hdr).toContain("v1=");
    expect(hdr).toContain("pqc=");
  });

  it("stores, reads, deletes objects safely and blocks path traversal on local driver", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "obaf-storage-test-"));
    const prevDir = process.env.UPLOAD_DIR;
    process.env.UPLOAD_DIR = tmpDir;
    try {
      const storage = getStorageAdapter();
      if (storage.driver === "local") {
        await expect(storage.put("../escape.txt", Buffer.from("nope"), "text/plain")).rejects.toThrow();
        const key = "tenant-test/20261227/sample.txt";
        await storage.put(key, Buffer.from("hello obaf"), "text/plain");
        const got = await storage.get(key);
        expect(got.toString("utf8")).toBe("hello obaf");
        await storage.delete(key);
      }
    } finally {
      if (prevDir === undefined) delete process.env.UPLOAD_DIR;
      else process.env.UPLOAD_DIR = prevDir;
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("resolves separate MYSQL_* env variables (incl. special password chars) and fails closed in production", () => {
    const cfg = resolveDbConnectionConfig({
      NODE_ENV: "production",
      MYSQL_HOST: "db.hostinger.local",
      MYSQL_PORT: "3307",
      MYSQL_USER: "u123_obaf",
      MYSQL_PASSWORD: "p@ss#w0rd/100%!?",
      MYSQL_DATABASE: "u123_obaf_db",
      MYSQL_ALLOW_PUBLIC_KEY_RETRIEVAL: "true",
    });
    expect(cfg).toEqual({
      mode: "fields",
      host: "db.hostinger.local",
      port: 3307,
      user: "u123_obaf",
      password: "p@ss#w0rd/100%!?",
      database: "u123_obaf_db",
      allowPublicKeyRetrieval: true,
    });

    expect(() =>
      resolveDbConnectionConfig({
        NODE_ENV: "production",
        MYSQL_HOST: "db.hostinger.local",
      }),
    ).toThrow(/MYSQL_USER/);

    expect(() =>
      resolveDbConnectionConfig({
        NODE_ENV: "production",
      }),
    ).toThrow(/MYSQL_HOST/);

    expect(() =>
      resolveDbConnectionConfig({
        NODE_ENV: "development",
        MYSQL_HOST: "127.0.0.1",
        MYSQL_PORT: "99999",
        MYSQL_USER: "obaf",
        MYSQL_PASSWORD: "pw",
        MYSQL_DATABASE: "obaf_db",
      }),
    ).toThrow(/MYSQL_PORT/);

    const fallback = resolveDbConnectionConfig({
      NODE_ENV: "production",
      DATABASE_URL: "mysql://user:pass@host:3306/db",
    });
    expect(fallback.mode).toBe("uri");
  });
});
