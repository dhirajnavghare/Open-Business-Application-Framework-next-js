import { z } from "zod";

export const MODULE_KEYS = [
  "billing",
  "inventory",
  "booking_units",
  "logistics_lr",
  "whatsapp_recovery",
  "client_portal",
  "vertical_dalali",
  "warehouse_gate",
  "rmc_supply",
  "clinic_ipd",
  "events_catering",
  "route_deposits",
  "solar_pipeline",
  "agro_mill",
  "jewellery_ledger",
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
      { key: "enableInterStateIgst", label: "Inter-State IGST", type: "boolean", description: "Allow IGST calculation for inter-state invoices." },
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
      { key: "enableShiftBookings", label: "Shift Seat Bookings", type: "boolean", description: "Allow morning/evening shift seat reservations." },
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
      { key: "requirePodSignature", label: "Require POD Signature", type: "boolean", description: "Require recipient signature proof before verifying POD." },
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
  vertical_dalali: {
    key: "vertical_dalali",
    name: "Freight Broker (Dalali) & Fleet P&L",
    shortName: "Broker & P&L",
    description: "Market-truck hire slips, advance/diesel deductions, dalali commission, and line-haul vendor route P&L.",
    routePrefix: "/broker",
    icon: "Handshake",
    category: "Logistics",
    dependencies: [],
    optionalIntegrations: ["billing", "logistics_lr"],
    defaultLandingPath: "/broker",
    navOrder: 70,
    configSchema: z.object({ defaultDalaliPct: z.coerce.number().min(0).max(50).default(2) }).strict() as unknown as z.ZodType<Record<string, unknown>>,
    defaultConfig: { defaultDalaliPct: 2 },
    policyFields: [
      { key: "defaultDalaliPct", label: "Default Dalali (%)", type: "number", description: "Default broker commission percentage on gross freight." },
    ],
    hooksEmitted: [],
    hooksConsumed: [],
  },
  warehouse_gate: {
    key: "warehouse_gate",
    name: "Warehouse Gate-In & Dock-TAT",
    shortName: "Gate & TAT",
    description: "Vehicle Gate-In/Out register, dock assignments, turnaround minutes, and detention charge proof.",
    routePrefix: "/gate",
    icon: "ShieldAlert",
    category: "Operations",
    dependencies: [],
    optionalIntegrations: ["inventory", "logistics_lr"],
    defaultLandingPath: "/gate",
    navOrder: 75,
    configSchema: z.object({ defaultFreeHours: z.coerce.number().int().min(1).max(72).default(4), defaultDetentionRate: z.coerce.number().min(0).max(10000).default(250) }).strict() as unknown as z.ZodType<Record<string, unknown>>,
    defaultConfig: { defaultFreeHours: 4, defaultDetentionRate: 250 },
    policyFields: [
      { key: "defaultFreeHours", label: "Free Waiting Hours", type: "number", description: "Hours allowed before detention applies." },
      { key: "defaultDetentionRate", label: "Detention Rate / Hr (₹)", type: "number", description: "Hourly charge after free time." },
    ],
    hooksEmitted: [],
    hooksConsumed: [],
  },
  rmc_supply: {
    key: "rmc_supply",
    name: "RMC & Building Material Chalan",
    shortName: "RMC Supply",
    description: "Concrete mix chalans, mixer truck tracking, site delivery confirmations, and site-wise quantity totals.",
    routePrefix: "/rmc",
    icon: "Hammer",
    category: "Operations",
    dependencies: [],
    optionalIntegrations: ["billing"],
    defaultLandingPath: "/rmc",
    navOrder: 80,
    configSchema: z.object({ defaultRatePerCum: z.coerce.number().min(0).max(50000).default(4500) }).strict() as unknown as z.ZodType<Record<string, unknown>>,
    defaultConfig: { defaultRatePerCum: 4500 },
    policyFields: [
      { key: "defaultRatePerCum", label: "Default Rate / m³ (₹)", type: "number", description: "Starting rate for new chalans." },
    ],
    hooksEmitted: [],
    hooksConsumed: [],
  },
  clinic_ipd: {
    key: "clinic_ipd",
    name: "Nursing Home IPD, TPA & Lab Watcher",
    shortName: "IPD & Lab",
    description: "IPD bed admissions, OT notes, TPA cashless pre-auth tracking, doctor referral ledger, and Lab Watcher ingest API.",
    routePrefix: "/ipd",
    icon: "Stethoscope",
    category: "Operations",
    dependencies: [],
    optionalIntegrations: ["billing", "whatsapp_recovery"],
    defaultLandingPath: "/ipd",
    navOrder: 85,
    configSchema: z.object({ defaultReferralPct: z.coerce.number().min(0).max(50).default(15), integrationTokenHash: z.string().optional(), integrationTokenPrefix: z.string().optional() }).strict() as unknown as z.ZodType<Record<string, unknown>>,
    defaultConfig: { defaultReferralPct: 15 },
    policyFields: [
      { key: "defaultReferralPct", label: "Default Referral (%)", type: "number", description: "Default doctor referral percentage for lab panels." },
    ],
    hooksEmitted: [],
    hooksConsumed: [],
  },
  events_catering: {
    key: "events_catering",
    name: "Tent House & Catering Inventory",
    shortName: "Events & Tent",
    description: "Wedding/event bookings, issued vs returned item tracking, and automatic damage charge calculation.",
    routePrefix: "/events",
    icon: "CalendarDays",
    category: "Operations",
    dependencies: [],
    optionalIntegrations: ["billing"],
    defaultLandingPath: "/events",
    navOrder: 90,
    configSchema: z.object({ warnOnOverlappingEventDate: z.boolean().default(true) }).strict() as unknown as z.ZodType<Record<string, unknown>>,
    defaultConfig: { warnOnOverlappingEventDate: true },
    policyFields: [
      { key: "warnOnOverlappingEventDate", label: "Date Overlap Warning", type: "boolean", description: "Flag bookings sharing the same event date." },
    ],
    hooksEmitted: [],
    hooksConsumed: [],
  },
  route_deposits: {
    key: "route_deposits",
    name: "Water Jar & Deposit Route OS",
    shortName: "Jar Routes",
    description: "Daily 20L jar delivery & empty return tracking, live customer jar balances, and refundable deposits.",
    routePrefix: "/jars",
    icon: "Droplets",
    category: "Operations",
    dependencies: [],
    optionalIntegrations: ["billing", "whatsapp_recovery"],
    defaultLandingPath: "/jars",
    navOrder: 95,
    configSchema: z.object({ defaultRatePerJar: z.coerce.number().min(0).max(500).default(30), defaultDepositPerJar: z.coerce.number().min(0).max(5000).default(200) }).strict() as unknown as z.ZodType<Record<string, unknown>>,
    defaultConfig: { defaultRatePerJar: 30, defaultDepositPerJar: 200 },
    policyFields: [
      { key: "defaultRatePerJar", label: "Default Rate / Jar (₹)", type: "number", description: "Default delivery rate per 20L jar." },
      { key: "defaultDepositPerJar", label: "Default Deposit / Jar (₹)", type: "number", description: "Refundable deposit per jar." },
    ],
    hooksEmitted: [],
    hooksConsumed: [],
  },
  solar_pipeline: {
    key: "solar_pipeline",
    name: "Solar EPC & Net-Metering Pipeline",
    shortName: "Solar EPC",
    description: "Lead-to-commissioning solar workflow, MSEDCL net-metering status, subsidy tracking, and AMC cleaning dates.",
    routePrefix: "/solar",
    icon: "Sun",
    category: "Operations",
    dependencies: [],
    optionalIntegrations: ["billing", "inventory"],
    defaultLandingPath: "/solar",
    navOrder: 100,
    configSchema: z.object({ amcCleaningCycleDays: z.coerce.number().int().min(7).max(365).default(30) }).strict() as unknown as z.ZodType<Record<string, unknown>>,
    defaultConfig: { amcCleaningCycleDays: 30 },
    policyFields: [
      { key: "amcCleaningCycleDays", label: "AMC Cleaning Cycle (days)", type: "number", description: "Default interval for scheduled panel cleaning." },
    ],
    hooksEmitted: [],
    hooksConsumed: [],
  },
  agro_mill: {
    key: "agro_mill",
    name: "Agro Mill Yield & Weighbridge",
    shortName: "Mill Yield",
    description: "Input-to-output grain/cotton yield %, byproduct & loss tracking, and HTTP weighbridge ingest API.",
    routePrefix: "/mill",
    icon: "Factory",
    category: "Operations",
    dependencies: [],
    optionalIntegrations: ["billing", "inventory"],
    defaultLandingPath: "/mill",
    navOrder: 105,
    configSchema: z.object({ minTargetYieldPct: z.coerce.number().min(0).max(100).default(70), integrationTokenHash: z.string().optional(), integrationTokenPrefix: z.string().optional() }).strict() as unknown as z.ZodType<Record<string, unknown>>,
    defaultConfig: { minTargetYieldPct: 70 },
    policyFields: [
      { key: "minTargetYieldPct", label: "Target Yield (%)", type: "number", description: "Highlights runs falling below this yield percentage." },
    ],
    hooksEmitted: [],
    hooksConsumed: [],
  },
  jewellery_ledger: {
    key: "jewellery_ledger",
    name: "Jewellery Karigar & Gold Scheme",
    shortName: "Jewellery",
    description: "Fine-gold/silver weight ledger (issue/receipt/melting loss), purity tracking, and monthly gold savings schemes.",
    routePrefix: "/jewellery",
    icon: "Scale",
    category: "Finance",
    dependencies: [],
    optionalIntegrations: ["billing", "whatsapp_recovery"],
    defaultLandingPath: "/jewellery",
    navOrder: 110,
    configSchema: z.object({ defaultGoldPurityPct: z.coerce.number().min(1).max(100).default(91.6) }).strict() as unknown as z.ZodType<Record<string, unknown>>,
    defaultConfig: { defaultGoldPurityPct: 91.6 },
    policyFields: [
      { key: "defaultGoldPurityPct", label: "Default Purity (%)", type: "number", description: "91.6% for 22K hallmark gold, 99.9% for 24K." },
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
