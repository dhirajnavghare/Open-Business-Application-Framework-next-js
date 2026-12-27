import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import {
  coreCatalogItems,
  modBillingInvoices,
  modInventoryBatches,
  modInventoryGodowns,
  modLogisticsLrs,
  modUnitsItems,
} from "@/db/schema";
import type { ModuleKey } from "@/core/config/modules";

export async function getPortalWorkspaceData(
  tenantId: string,
  enabledModules: ModuleKey[],
) {
  const hasBilling = enabledModules.includes("billing");
  const hasInventory = enabledModules.includes("inventory");
  const hasUnits = enabledModules.includes("booking_units");
  const hasLogistics = enabledModules.includes("logistics_lr");

  const invoices = hasBilling
    ? await db
        .select({
          id: modBillingInvoices.id,
          invoiceNumber: modBillingInvoices.invoiceNumber,
          issueDate: modBillingInvoices.issueDate,
          grandTotal: modBillingInvoices.grandTotal,
          status: modBillingInvoices.status,
          docSignatureId: modBillingInvoices.docSignatureId,
        })
        .from(modBillingInvoices)
        .where(eq(modBillingInvoices.tenantId, tenantId))
        .orderBy(desc(modBillingInvoices.createdAt))
        .limit(25)
    : [];

  const stock = hasInventory
    ? await db
        .select({
          id: modInventoryBatches.id,
          itemName: coreCatalogItems.name,
          sku: coreCatalogItems.sku,
          godownName: modInventoryGodowns.name,
          batchNumber: modInventoryBatches.batchNumber,
          expiryDate: modInventoryBatches.expiryDate,
          qtyAvailable: modInventoryBatches.qtyAvailable,
        })
        .from(modInventoryBatches)
        .innerJoin(coreCatalogItems, eq(modInventoryBatches.itemId, coreCatalogItems.id))
        .innerJoin(modInventoryGodowns, eq(modInventoryBatches.godownId, modInventoryGodowns.id))
        .where(eq(modInventoryBatches.tenantId, tenantId))
        .limit(30)
    : [];

  const units = hasUnits
    ? await db
        .select({
          id: modUnitsItems.id,
          code: modUnitsItems.code,
          unitType: modUnitsItems.unitType,
          areaSqft: modUnitsItems.areaSqft,
          basePrice: modUnitsItems.basePrice,
          status: modUnitsItems.status,
        })
        .from(modUnitsItems)
        .where(and(eq(modUnitsItems.tenantId, tenantId), eq(modUnitsItems.active, true)))
        .limit(60)
    : [];

  const lrs = hasLogistics
    ? await db
        .select({
          id: modLogisticsLrs.id,
          lrNumber: modLogisticsLrs.lrNumber,
          originCity: modLogisticsLrs.originCity,
          destinationCity: modLogisticsLrs.destinationCity,
          status: modLogisticsLrs.status,
          totalFreight: modLogisticsLrs.totalFreight,
          docSignatureId: modLogisticsLrs.docSignatureId,
        })
        .from(modLogisticsLrs)
        .where(eq(modLogisticsLrs.tenantId, tenantId))
        .orderBy(desc(modLogisticsLrs.createdAt))
        .limit(25)
    : [];

  return { hasBilling, hasInventory, hasUnits, hasLogistics, invoices, stock, units, lrs };
}
