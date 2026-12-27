import { billingConfigSchema } from "@/core/config/modules";

export type BillingConfig = {
  enableMandiPatti: boolean;
  enableThermal80mm: boolean;
  enableInterStateIgst: boolean;
  autoSignPqcQr: boolean;
  autoDeductInventoryOnFinalize: boolean;
  defaultDueDays: number;
  defaultTemplate: "a4_gst_invoice" | "thermal_80mm" | "a5_bilingual_patti" | "lr_3copy_bilty";
};

export function parseBillingConfig(raw: Record<string, unknown> | undefined): BillingConfig {
  return billingConfigSchema.parse(raw ?? {}) as BillingConfig;
}
