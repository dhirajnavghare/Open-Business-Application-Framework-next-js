import { initBillingModuleHooks } from "@/modules/billing/hooks";
import { initInventoryModuleHooks } from "@/modules/inventory/hooks";
import { initBookingUnitsModuleHooks } from "@/modules/booking_units/hooks";
import { initLogisticsModuleHooks } from "@/modules/logistics_lr/hooks";
import { initWhatsAppRecoveryHooks } from "@/modules/whatsapp_recovery/hooks";

type GlobalWithBootstrap = typeof globalThis & {
  __obafHooksBootstrapped?: boolean;
};

export function ensureAllModuleHooksRegistered() {
  const g = globalThis as GlobalWithBootstrap;
  if (g.__obafHooksBootstrapped) return;
  initBillingModuleHooks();
  initInventoryModuleHooks();
  initBookingUnitsModuleHooks();
  initLogisticsModuleHooks();
  initWhatsAppRecoveryHooks();
  g.__obafHooksBootstrapped = true;
}
