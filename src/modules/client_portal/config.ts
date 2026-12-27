import { portalConfigSchema } from "@/core/config/modules";
export type PortalConfig = {
  allowInvoicePdfDownload: boolean;
  allowPlotHoldRequests: boolean;
  allowBrandStockView: boolean;
  allowPodTrackingView: boolean;
};
export function parsePortalConfig(raw: Record<string, unknown> | undefined): PortalConfig {
  return portalConfigSchema.parse(raw ?? {}) as PortalConfig;
}
