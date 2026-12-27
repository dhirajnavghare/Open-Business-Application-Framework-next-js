import { z } from "zod";

export const MODULE_KEYS = [
  "billing",
  "inventory",
  "booking_units",
  "logistics_lr",
  "whatsapp_recovery",
  "client_portal",
] as const;

export type ModuleKey = (typeof MODULE_KEYS)[number];

export type ModulePermission =
  | "read"
  | "write"
  | "finalize"
  | "delete"
  | "admin"
  | "portal";

export type ModuleManifest = {
  key: ModuleKey;
  name: string;
  shortName: string;
  description: string;
  routePrefix: string;
  icon: string; // Lucide icon name
  category: "Finance" | "Operations" | "Logistics" | "Engagement" | "External";
  dependencies: ModuleKey[];
  optionalIntegrations: ModuleKey[];
  defaultLandingPath: string;
  navOrder: number;
  configSchema: z.ZodType<Record<string, unknown>>;
  defaultConfig: Record<string, unknown>;
  policyFields: Array<{
    key: string;
    label: string;
    type: "boolean" | "string" | "number" | "select";
    description: string;
    options?: string[];
  }>;
  hooksEmitted: string[];
  hooksConsumed: string[];
};

export const billingConfigSchema = z
  .object({
    enableMandiPatti: z.boolean().default(false),
    enableThermal80mm: z.boolean().default(true),
    enableInterStateIgst: z.boolean().default(true),
    autoSignPqcQr: z.boolean().default(true),
    autoDeductInventoryOnFinalize: z.boolean().default(true),
    defaultDueDays: z.coerce.number().int().min(0).max(365).default(30),
    defaultTemplate: z
      .enum(["a4_gst_invoice", "thermal_80mm", "a5_bilingual_patti", "lr_3copy_bilty"])
      .default("a4_gst_invoice"),
  })
  .strict();

export const inventoryConfigSchema = z
  .object({
    enforceBatchExpiry: z.boolean().default(true),
    allowNegativeStock: z.boolean().default(false),
    expiryAlertDays: z.coerce.number().int().min(1).max(365).default(60),
    enableHamaliRentLogs: z.boolean().default(true),
    autoFefoSelection: z.boolean().default(true),
  })
  .strict();

export const bookingUnitsConfigSchema = z
  .object({
    gridMode: z.enum(["STUDY_SEATS", "PG_ROOMS", "PLOT_LAYOUT"]).default("STUDY_SEATS"),
    holdDurationHours: z.coerce.number().int().min(1).max(720).default(48),
    enableSubMeterSplitting: z.boolean().default(true),
    defaultElectricityRate: z.coerce.number().min(0).max(100).default(9.5),
    enableShiftBookings: z.boolean().default(true),
  })
  .strict();

export const logisticsConfigSchema = z
  .object({
    enablePtlManifests: z.boolean().default(true),
    enableToPayReconciliation: z.boolean().default(true),
    autoDraftFreightInvoiceOnPod: z.boolean().default(true),
    defaultDocketCharge: z.coerce.number().min(0).max(10000).default(50),
    requirePodSignature: z.boolean().default(true),
  })
  .strict();

export const recoveryConfigSchema = z
  .object({
    defaultLanguage: z.enum(["en", "mr", "hi"]).default("en"),
    includeUpiQrLink: z.boolean().default(true),
    autoQueueCronReminders: z.boolean().default(true),
    minOverdueDays: z.coerce.number().int().min(0).max(180).default(1),
  })
  .strict();

export const portalConfigSchema = z
  .object({
    allowInvoicePdfDownload: z.boolean().default(true),
    allowPlotHoldRequests: z.boolean().default(true),
    allowBrandStockView: z.boolean().default(true),
    allowPodTrackingView: z.boolean().default(true),
  })
  .strict();

export const MODULE_MANIFESTS: Record<ModuleKey, ModuleManifest> = {
  billing: {
    key: "billing",
    name: "Billing & Invoicing",
    shortName: "Billing",
    description:
      "GST/Non-GST invoicing, row-locked sequential numbering, payments, bilingual Mandi Patti settlements, pure-JS PDFs, and PQC verification QR.",
    routePrefix: "/billing",
    icon: "ReceiptIndianRupee",
    category: "Finance",
    dependencies: [],
    optionalIntegrations: ["inventory", "whatsapp_recovery", "client_portal"],
    defaultLandingPath: "/billing",
    navOrder: 10,
    configSchema: billingConfigSchema as unknown as z.ZodType<Record<string, unknown>>,
    defaultConfig: {
      enableMandiPatti: false,
      enableThermal80mm: true,
      enableInterStateIgst: true,
      autoSignPqcQr: true,
      autoDeductInventoryOnFinalize: true,
      defaultDueDays: 30,
      defaultTemplate: "a4_gst_invoice",
    },
    policyFields: [
      { key: "enableMandiPatti", label: "Mandi Patti Sub-Mode", type: "boolean", description: "Enable bilingual weight-settlement Patti computation." },
      { key: "enableThermal80mm", label: "80mm Thermal Receipts", type: "boolean", description: "Expose instant 80mm thermal receipt print view." },
      { key: "autoSignPqcQr", label: "Hybrid ML-DSA-65 QR Signing", type: "boolean", description: "Sign finalized documents with Ed25519 + ML-DSA-65 for /verify/[docId]." },
      { key: "autoDeductInventoryOnFinalize", label: "Atomic Stock Deduction", type: "boolean", description: "Deduct stock batches inside the same InnoDB tx when inventory is enabled." },
      { key: "defaultDueDays", label: "Default Credit Days", type: "number", description: "Default days until invoice due date." },
      { key: "defaultTemplate", label: "Default Print Template", type: "select", description: "Preferred PDF/print layout.", options: ["a4_gst_invoice", "thermal_80mm", "a5_bilingual_patti", "lr_3copy_bilty"] },
    ],
    hooksEmitted: ["invoice.finalized", "payment.recorded"],
    hooksConsumed: ["pod.verified"],
  },
  inventory: {
    key: "inventory",
    name: "Inventory & Godown",
    shortName: "Inventory",
    description:
      "Multi-godown racks, batch/expiry tracking & alerts, GRN inward, outward dispatch, hamali/pallet-rent logs, and CSV/Excel import.",
    routePrefix: "/inventory",
    icon: "Boxes",
    category: "Operations",
    dependencies: [],
    optionalIntegrations: ["billing", "client_portal"],
    defaultLandingPath: "/inventory",
    navOrder: 20,
    configSchema: inventoryConfigSchema as unknown as z.ZodType<Record<string, unknown>>,
    defaultConfig: {
      enforceBatchExpiry: true,
      allowNegativeStock: false,
      expiryAlertDays: 60,
      enableHamaliRentLogs: true,
      autoFefoSelection: true,
    },
    policyFields: [
      { key: "enforceBatchExpiry", label: "Enforce Batch & Expiry", type: "boolean", description: "Track batch numbers and expiry dates on stock movements." },
      { key: "allowNegativeStock", label: "Allow Negative Stock", type: "boolean", description: "Permit deductions below zero (recommended OFF)." },
      { key: "expiryAlertDays", label: "Expiry Alert Window (Days)", type: "number", description: "Flag batches expiring within this threshold." },
      { key: "enableHamaliRentLogs", label: "Hamali & Pallet Rent Logs", type: "boolean", description: "Enable C&F labour and space rent logs." },
      { key: "autoFefoSelection", label: "Auto FEFO Allocation", type: "boolean", description: "Pick earliest-expiry batch when invoice line omits batchId." },
    ],
    hooksEmitted: [],
    hooksConsumed: ["invoice.finalized"],
  },
  booking_units: {
    key: "booking_units",
    name: "Units, Seats & Plot Map",
    shortName: "Units",
    description:
      "Interactive 60-seat Abhyasika shift grid, PG rooms/beds, or SVG plot layout map with 48-hr holds, InnoDB row-locked booking, and electricity sub-meter splits.",
    routePrefix: "/units",
    icon: "LayoutGrid",
    category: "Operations",
    dependencies: [],
    optionalIntegrations: ["billing", "whatsapp_recovery", "client_portal"],
    defaultLandingPath: "/units",
    navOrder: 30,
    configSchema: bookingUnitsConfigSchema as unknown as z.ZodType<Record<string, unknown>>,
    defaultConfig: {
      gridMode: "STUDY_SEATS",
      holdDurationHours: 48,
      enableSubMeterSplitting: true,
      defaultElectricityRate: 9.5,
      enableShiftBookings: true,
    },
    policyFields: [
      { key: "gridMode", label: "Grid Mode", type: "select", description: "Visual layout presentation.", options: ["STUDY_SEATS", "PG_ROOMS", "PLOT_LAYOUT"] },
      { key: "holdDurationHours", label: "Hold Expiry (Hours)", type: "number", description: "Duration before unconfirmed plot/seat holds expire." },
      { key: "enableSubMeterSplitting", label: "Sub-Meter Auto Split", type: "boolean", description: "Split electricity meter deltas across active occupants." },
      { key: "defaultElectricityRate", label: "Rate per kWh (₹)", type: "number", description: "Default electricity unit charge." },
    ],
    hooksEmitted: ["booking.confirmed"],
    hooksConsumed: [],
  },
  logistics_lr: {
    key: "logistics_lr",
    name: "Logistics, LR & PTL",
    shortName: "Logistics",
    description:
      "Sequential LR/Bilty, 3-copy PDF, PTL loading manifests, To-Pay cash reconciliation, offline PWA trip expenses, and signed POD auto-billing.",
    routePrefix: "/logistics",
    icon: "Truck",
    category: "Logistics",
    dependencies: [],
    optionalIntegrations: ["billing", "client_portal"],
    defaultLandingPath: "/logistics",
    navOrder: 40,
    configSchema: logisticsConfigSchema as unknown as z.ZodType<Record<string, unknown>>,
    defaultConfig: {
      enablePtlManifests: true,
      enableToPayReconciliation: true,
      autoDraftFreightInvoiceOnPod: true,
      defaultDocketCharge: 50,
      requirePodSignature: true,
    },
    policyFields: [
      { key: "enablePtlManifests", label: "PTL Loading Manifests", type: "boolean", description: "Enable multi-LR hub loading manifests." },
      { key: "enableToPayReconciliation", label: "To-Pay Cash Reconciliation", type: "boolean", description: "Reconcile destination cash collected per manifest." },
      { key: "autoDraftFreightInvoiceOnPod", label: "Auto-Draft Invoice on POD", type: "boolean", description: "Create draft freight invoice when POD is verified (if billing is active)." },
      { key: "defaultDocketCharge", label: "Default Docket Charge (₹)", type: "number", description: "Base docket/builty charge." },
    ],
    hooksEmitted: ["pod.verified", "document.dispatched"],
    hooksConsumed: [],
  },
  whatsapp_recovery: {
    key: "whatsapp_recovery",
    name: "WhatsApp Recovery",
    shortName: "Recovery",
    description:
      "Aging buckets (0–7, 8–15, 16–30, 30+ days), multilingual EN/MR/HI reminders with UPI QR, Outbox drawer (wa.me + Meta Cloud API), and HTTP cron triggers.",
    routePrefix: "/recovery",
    icon: "MessageCircleMore",
    category: "Engagement",
    dependencies: [],
    optionalIntegrations: ["billing", "booking_units"],
    defaultLandingPath: "/recovery",
    navOrder: 50,
    configSchema: recoveryConfigSchema as unknown as z.ZodType<Record<string, unknown>>,
    defaultConfig: {
      defaultLanguage: "en",
      includeUpiQrLink: true,
      autoQueueCronReminders: true,
      minOverdueDays: 1,
    },
    policyFields: [
      { key: "defaultLanguage", label: "Default Language", type: "select", description: "Default message language.", options: ["en", "mr", "hi"] },
      { key: "includeUpiQrLink", label: "Include UPI Pay Link", type: "boolean", description: "Embed upi://pay deep link in reminders." },
      { key: "autoQueueCronReminders", label: "Automated Cron Queueing", type: "boolean", description: "Include tenant in /api/cron/daily-reminders runs." },
      { key: "minOverdueDays", label: "Minimum Overdue Days", type: "number", description: "Days past due before reminder triggers." },
    ],
    hooksEmitted: [],
    hooksConsumed: ["payment.recorded"],
  },
  client_portal: {
    key: "client_portal",
    name: "Client Portal",
    shortName: "Portal",
    description:
      "White-labeled external portal dynamically displaying tabs matching enabled parent modules (brand stock, plot holds, LR/POD tracking, invoices & PDFs).",
    routePrefix: "/portal",
    icon: "Globe",
    category: "External",
    dependencies: [],
    optionalIntegrations: ["billing", "inventory", "booking_units", "logistics_lr"],
    defaultLandingPath: "/portal",
    navOrder: 60,
    configSchema: portalConfigSchema as unknown as z.ZodType<Record<string, unknown>>,
    defaultConfig: {
      allowInvoicePdfDownload: true,
      allowPlotHoldRequests: true,
      allowBrandStockView: true,
      allowPodTrackingView: true,
    },
    policyFields: [
      { key: "allowInvoicePdfDownload", label: "Invoice PDF Downloads", type: "boolean", description: "Allow portal users to download their invoice PDFs." },
      { key: "allowPlotHoldRequests", label: "Plot / Unit Holds", type: "boolean", description: "Allow brokers/clients to inspect unit holds." },
      { key: "allowBrandStockView", label: "Live Brand Stock", type: "boolean", description: "Expose batch/expiry stock filtered to the linked principal." },
      { key: "allowPodTrackingView", label: "LR / POD Tracking", type: "boolean", description: "Expose consignment and POD status." },
    ],
    hooksEmitted: [],
    hooksConsumed: [],
  },
};

export function isValidModuleKey(key: string): key is ModuleKey {
  return (MODULE_KEYS as readonly string[]).includes(key);
}

export function getModuleManifest(key: ModuleKey): ModuleManifest {
  return MODULE_MANIFESTS[key];
}

export function getAllModuleManifests(): ModuleManifest[] {
  return MODULE_KEYS.map((k) => MODULE_MANIFESTS[k]).sort((a, b) => a.navOrder - b.navOrder);
}

/**
 * Resolves full transitive dependency closure when enabling a module.
 */
export function resolveEnableDependencies(targetKey: ModuleKey, currentEnabled: Set<ModuleKey>): ModuleKey[] {
  const toEnable = new Set<ModuleKey>();
  const visit = (k: ModuleKey) => {
    if (toEnable.has(k) || currentEnabled.has(k)) return;
    const manifest = MODULE_MANIFESTS[k];
    for (const dep of manifest.dependencies) {
      visit(dep);
    }
    toEnable.add(k);
  };
  visit(targetKey);
  return Array.from(toEnable);
}

/**
 * Returns active modules that strictly depend on `targetKey` (blocks disable until resolved).
 */
export function findDependentModules(targetKey: ModuleKey, currentEnabled: Set<ModuleKey>): ModuleKey[] {
  const dependents: ModuleKey[] = [];
  for (const key of currentEnabled) {
    if (key === targetKey) continue;
    if (MODULE_MANIFESTS[key].dependencies.includes(targetKey)) {
      dependents.push(key);
    }
  }
  return dependents;
}
