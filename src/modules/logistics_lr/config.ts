import { logisticsConfigSchema } from "@/core/config/modules";

export type LogisticsConfig = {
  enablePtlManifests: boolean;
  enableToPayReconciliation: boolean;
  autoDraftFreightInvoiceOnPod: boolean;
  defaultDocketCharge: number;
  requirePodSignature: boolean;
};

export function parseLogisticsConfig(raw: Record<string, unknown> | undefined): LogisticsConfig {
  return logisticsConfigSchema.parse(raw ?? {}) as LogisticsConfig;
}
