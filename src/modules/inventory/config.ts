import { inventoryConfigSchema } from "@/core/config/modules";

export type InventoryConfig = {
  enforceBatchExpiry: boolean;
  allowNegativeStock: boolean;
  expiryAlertDays: number;
  enableHamaliRentLogs: boolean;
  autoFefoSelection: boolean;
};

export function parseInventoryConfig(raw: Record<string, unknown> | undefined): InventoryConfig {
  return inventoryConfigSchema.parse(raw ?? {}) as InventoryConfig;
}
