import type { TerminologyMap } from "@/db/schema/core";
import type { ModuleKey } from "./modules";

export type IndustryPresetDefinition = {
  key: string;
  name: string;
  category: string;
  description: string;
  modules: ModuleKey[];
  terminology: TerminologyMap;
  defaultPolicies: Partial<Record<ModuleKey, Record<string, unknown>>>;
  customFields: Array<{
    entityType: string;
    fieldKey: string;
    label: string;
    fieldType: "text" | "number" | "date" | "select" | "boolean";
    required?: boolean;
    options?: string[];
  }>;
  defaultPrintTemplate: "a4_gst_invoice" | "thermal_80mm" | "a5_bilingual_patti" | "lr_3copy_bilty";
  defaultLandingPath: string;
  taxMode: "GST" | "NON_GST" | "COMPOSITION";
  primaryColor: string;
  accentColor: string;
};

export const INDUSTRY_PRESETS: IndustryPresetDefinition[] = [
  {
    key: "billing_only",
    name: "Focused Billing App",
    category: "Finance",
    description: "Minimal GST/Non-GST billing workspace with zero UI clutter from unused modules.",
    modules: ["billing"],
    terminology: {
      party: "Customer",
      parties: "Customers",
      item: "Product / Service",
      invoice: "Invoice",
      unit: "Unit",
    },
    defaultPolicies: {
      billing: { defaultTemplate: "a4_gst_invoice", enableThermal80mm: true, enableMandiPatti: false },
    },
    customFields: [
      { entityType: "invoice", fieldKey: "po_number", label: "PO Reference", fieldType: "text" },
    ],
    defaultPrintTemplate: "a4_gst_invoice",
    defaultLandingPath: "/billing",
    taxMode: "GST",
    primaryColor: "#0f766e",
    accentColor: "#0284c7",
  },
  {
    key: "cnf_godown_portal",
    name: "C&F Agent & Godown Portal",
    category: "Distribution",
    description: "Atomic invoice-to-batch-stock deduction, hamali/pallet logs, expiry alerts, and live Brand Principal portal.",
    modules: ["billing", "inventory", "whatsapp_recovery", "client_portal"],
    terminology: {
      party: "Brand Principal",
      parties: "Brand Principals",
      item: "SKU / Pack",
      invoice: "CFA Dispatch Bill",
      godown: "Godown / Depot",
      batch: "Batch / Lot",
    },
    defaultPolicies: {
      billing: { autoDeductInventoryOnFinalize: true, defaultTemplate: "a4_gst_invoice" },
      inventory: { enforceBatchExpiry: true, enableHamaliRentLogs: true, expiryAlertDays: 90, autoFefoSelection: true },
      client_portal: { allowBrandStockView: true, allowInvoicePdfDownload: true },
    },
    customFields: [
      { entityType: "party", fieldKey: "drug_license_no", label: "License / Depot Code", fieldType: "text" },
      { entityType: "invoice", fieldKey: "vehicle_no", label: "Dispatch Vehicle No.", fieldType: "text" },
    ],
    defaultPrintTemplate: "a4_gst_invoice",
    defaultLandingPath: "/billing",
    taxMode: "GST",
    primaryColor: "#1d4ed8",
    accentColor: "#f59e0b",
  },
  {
    key: "ptl_parcel_manifest",
    name: "PTL Parcel & Manifest Ops",
    category: "Logistics",
    description: "Part-truck-load hub manifests, destination To-Pay cash reconciliation, offline driver trip expenses, and consignee tracking.",
    modules: ["logistics_lr", "billing", "whatsapp_recovery", "client_portal"],
    terminology: {
      party: "Consignee",
      parties: "Consignees",
      lr: "LR / Bilty",
      manifest: "Loading Challan",
      invoice: "Freight Bill",
    },
    defaultPolicies: {
      logistics_lr: { enablePtlManifests: true, enableToPayReconciliation: true, autoDraftFreightInvoiceOnPod: true },
      billing: { defaultTemplate: "lr_3copy_bilty" },
      client_portal: { allowPodTrackingView: true, allowInvoicePdfDownload: true },
    },
    customFields: [
      { entityType: "lr", fieldKey: "eway_bill_no", label: "E-Way Bill No.", fieldType: "text" },
      { entityType: "lr", fieldKey: "declared_value", label: "Declared Value (₹)", fieldType: "number" },
    ],
    defaultPrintTemplate: "lr_3copy_bilty",
    defaultLandingPath: "/logistics",
    taxMode: "GST",
    primaryColor: "#b45309",
    accentColor: "#0f766e",
  },
  {
    key: "transport_bilty_lr",
    name: "Transport Bilty & Freight",
    category: "Logistics",
    description: "Classic Indian transport office with 3-copy LR/Bilty PDFs, POD capture, and auto-drafted freight invoices.",
    modules: ["logistics_lr", "billing"],
    terminology: {
      party: "Consignor / Consignee",
      parties: "Transport Parties",
      lr: "Bilty (LR)",
      invoice: "Freight Invoice",
    },
    defaultPolicies: {
      logistics_lr: { autoDraftFreightInvoiceOnPod: true, defaultDocketCharge: 60 },
      billing: { defaultTemplate: "lr_3copy_bilty" },
    },
    customFields: [
      { entityType: "lr", fieldKey: "private_mark", label: "Private Mark / Challan", fieldType: "text" },
    ],
    defaultPrintTemplate: "lr_3copy_bilty",
    defaultLandingPath: "/logistics",
    taxMode: "GST",
    primaryColor: "#4338ca",
    accentColor: "#d97706",
  },
  {
    key: "abhyasika_pg_ops",
    name: "Abhyasika & PG Operations",
    category: "Spaces & Hospitality",
    description: "60-seat shift study hall + PG beds with zero-double-booking locks, sub-meter electricity auto-split, and fee reminders.",
    modules: ["booking_units", "billing", "whatsapp_recovery"],
    terminology: {
      party: "Student",
      parties: "Students / Residents",
      unit: "Seat / Bed",
      units: "Seats & Beds",
      invoice: "Fee Receipt",
    },
    defaultPolicies: {
      booking_units: { gridMode: "STUDY_SEATS", enableSubMeterSplitting: true, defaultElectricityRate: 10, holdDurationHours: 24 },
      billing: { defaultTemplate: "thermal_80mm", enableThermal80mm: true },
      whatsapp_recovery: { defaultLanguage: "mr", includeUpiQrLink: true },
    },
    customFields: [
      { entityType: "party", fieldKey: "exam_target", label: "Exam / Course", fieldType: "text" },
      { entityType: "party", fieldKey: "emergency_contact", label: "Guardian Contact", fieldType: "text" },
    ],
    defaultPrintTemplate: "thermal_80mm",
    defaultLandingPath: "/units",
    taxMode: "NON_GST",
    primaryColor: "#7c3aed",
    accentColor: "#10b981",
  },
  {
    key: "nmrda_layout_portal",
    name: "NMRDA Layout & Plot Portal",
    category: "Real Estate",
    description: "Interactive SVG plot layout map with 48-hour broker holds, booking locks, payment schedules, and broker portal.",
    modules: ["booking_units", "billing", "whatsapp_recovery", "client_portal"],
    terminology: {
      party: "Buyer",
      parties: "Buyers / Brokers",
      unit: "Plot",
      units: "Plots",
      invoice: "Allotment / Demand Note",
    },
    defaultPolicies: {
      booking_units: { gridMode: "PLOT_LAYOUT", holdDurationHours: 48, enableSubMeterSplitting: false },
      client_portal: { allowPlotHoldRequests: true, allowInvoicePdfDownload: true },
    },
    customFields: [
      { entityType: "unit", fieldKey: "facing", label: "Plot Facing", fieldType: "select", options: ["East", "West", "North", "South", "Corner"] },
      { entityType: "unit", fieldKey: "rera_ref", label: "RERA / Sanction Ref", fieldType: "text" },
    ],
    defaultPrintTemplate: "a4_gst_invoice",
    defaultLandingPath: "/units",
    taxMode: "NON_GST",
    primaryColor: "#047857",
    accentColor: "#ca8a04",
  },
  {
    key: "mandi_credit_patti",
    name: "Mandi Credit & Bilingual Patti",
    category: "Agri-Trade",
    description: "APMC Mandi weight settlement (gross/tare/net, hamali, tulai, commission), bilingual Marathi/Hindi A5 Patti PDFs, and WhatsApp recovery.",
    modules: ["billing", "whatsapp_recovery"],
    terminology: {
      party: "Farmer / Merchant",
      parties: "Farmers & Buyers",
      invoice: "Vikri Patti",
      item: "Commodity",
    },
    defaultPolicies: {
      billing: { enableMandiPatti: true, defaultTemplate: "a5_bilingual_patti" },
      whatsapp_recovery: { defaultLanguage: "mr", includeUpiQrLink: true },
    },
    customFields: [
      { entityType: "party", fieldKey: "village", label: "Village / Taluka", fieldType: "text" },
    ],
    defaultPrintTemplate: "a5_bilingual_patti",
    defaultLandingPath: "/billing",
    taxMode: "NON_GST",
    primaryColor: "#15803d",
    accentColor: "#ea580c",
  },
  {
    key: "diagnostics_lab",
    name: "Diagnostics & Pathology Lab",
    category: "Healthcare",
    description: "Patient billing, reagent batch/expiry inventory tracking, and WhatsApp report/payment reminders.",
    modules: ["billing", "inventory", "whatsapp_recovery"],
    terminology: {
      party: "Patient",
      parties: "Patients",
      item: "Test / Panel",
      invoice: "Lab Bill",
    },
    defaultPolicies: {
      inventory: { enforceBatchExpiry: true, expiryAlertDays: 30 },
      billing: { defaultTemplate: "a4_gst_invoice" },
    },
    customFields: [
      { entityType: "invoice", fieldKey: "referring_doctor", label: "Referring Doctor", fieldType: "text" },
    ],
    defaultPrintTemplate: "a4_gst_invoice",
    defaultLandingPath: "/billing",
    taxMode: "NON_GST",
    primaryColor: "#0369a1",
    accentColor: "#14b8a6",
  },
  {
    key: "solar_epc_om",
    name: "Solar EPC & O&M Contractor",
    category: "Energy",
    description: "Site milestone invoicing, inverter/panel serial batch tracking, dispatch logistics, and client document portal.",
    modules: ["billing", "inventory", "logistics_lr", "client_portal"],
    terminology: {
      party: "Site Owner",
      parties: "Site Owners",
      item: "Solar Component",
      invoice: "Milestone Bill",
    },
    defaultPolicies: {
      billing: { autoDeductInventoryOnFinalize: true },
    },
    customFields: [
      { entityType: "party", fieldKey: "kw_capacity", label: "Plant Capacity (kW)", fieldType: "number" },
      { entityType: "party", fieldKey: "discom_consumer_no", label: "DISCOM Consumer No.", fieldType: "text" },
    ],
    defaultPrintTemplate: "a4_gst_invoice",
    defaultLandingPath: "/billing",
    taxMode: "GST",
    primaryColor: "#ea580c",
    accentColor: "#0284c7",
  },
  {
    key: "retail_grocery",
    name: "Retail & Kirana Supermart",
    category: "Retail",
    description: "Fast 80mm thermal billing, batch/expiry inventory tracking, and customer khata WhatsApp recovery.",
    modules: ["billing", "inventory", "whatsapp_recovery"],
    terminology: {
      party: "Customer",
      parties: "Customers",
      item: "Product",
      invoice: "Cash Memo",
    },
    defaultPolicies: {
      billing: { defaultTemplate: "thermal_80mm", enableThermal80mm: true, autoDeductInventoryOnFinalize: true },
      inventory: { enforceBatchExpiry: true, autoFefoSelection: true },
    },
    customFields: [],
    defaultPrintTemplate: "thermal_80mm",
    defaultLandingPath: "/billing",
    taxMode: "GST",
    primaryColor: "#0d9488",
    accentColor: "#f59e0b",
  },
  {
    key: "restaurant_pos",
    name: "Restaurant & Cloud Kitchen",
    category: "Hospitality",
    description: "Compact 80mm thermal KOT/bills, ingredient stock tracking, and table/cabin seating grid.",
    modules: ["billing", "inventory", "booking_units"],
    terminology: {
      party: "Guest",
      parties: "Guests",
      unit: "Table",
      units: "Tables",
      item: "Dish / Menu Item",
      invoice: "Bill",
    },
    defaultPolicies: {
      billing: { defaultTemplate: "thermal_80mm", enableThermal80mm: true },
      booking_units: { gridMode: "STUDY_SEATS", enableSubMeterSplitting: false, holdDurationHours: 2 },
    },
    customFields: [],
    defaultPrintTemplate: "thermal_80mm",
    defaultLandingPath: "/billing",
    taxMode: "COMPOSITION",
    primaryColor: "#be123c",
    accentColor: "#f59e0b",
  },
  {
    key: "equipment_rental",
    name: "Equipment & Fleet Rental",
    category: "Services",
    description: "Asset booking grid, dispatch/return LR logs, rental billing, and overdue collection reminders.",
    modules: ["booking_units", "logistics_lr", "billing", "whatsapp_recovery"],
    terminology: {
      party: "Hirer",
      parties: "Hirers",
      unit: "Equipment Asset",
      units: "Assets",
      invoice: "Rental Invoice",
    },
    defaultPolicies: {
      booking_units: { gridMode: "PG_ROOMS", enableSubMeterSplitting: false },
      logistics_lr: { autoDraftFreightInvoiceOnPod: true },
    },
    customFields: [
      { entityType: "unit", fieldKey: "serial_no", label: "Machine Serial No.", fieldType: "text" },
    ],
    defaultPrintTemplate: "a4_gst_invoice",
    defaultLandingPath: "/units",
    taxMode: "GST",
    primaryColor: "#334155",
    accentColor: "#eab308",
  },
];

export function getPresetByKey(key: string): IndustryPresetDefinition | undefined {
  return INDUSTRY_PRESETS.find((p) => p.key === key);
}
