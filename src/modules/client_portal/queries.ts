import { and, desc, eq, inArray, ne, or } from "drizzle-orm";
import { db } from "@/db";
import {
  coreCatalogItems,
  modBillingInvoices,
  modInventoryBatches,
  modInventoryGodowns,
  modLogisticsLrs,
  modUnitsBookings,
  modUnitsItems,
} from "@/db/schema";
import type { ModuleKey } from "@/core/config/modules";
import type { PortalAccessScope } from "@/core/security/guard";
import type { PortalConfig } from "./config";

/**
 * Queries Client Portal data strictly scoped to:
 * - Active parent modules enabled for the tenant
 * - Tenant `portalConfigSchema` policy flags
 * - When `portalScope` is present (`portal_client` role): ONLY records belonging to `portalScope.partyId`
 *   and permitted by `canView*` flags! Never leaks DRAFT invoices or another party's data.
 */
export async function getPortalWorkspaceData(
  tenantId: string,
  enabledModules: ModuleKey[],
  portalConfig: PortalConfig,
  portalScope: PortalAccessScope | null,
) {
  const hasBilling =
    enabledModules.includes("billing") &&
    portalConfig.allowInvoicePdfDownload &&
    (!portalScope || portalScope.canViewBilling);
  const hasInventory =
    enabledModules.includes("inventory") &&
    portalConfig.allowBrandStockView &&
    (!portalScope || portalScope.canViewInventory);
  const hasUnits =
    enabledModules.includes("booking_units") &&
    portalConfig.allowPlotHoldRequests &&
    (!portalScope || portalScope.canViewUnits);
  const hasLogistics =
    enabledModules.includes("logistics_lr") &&
    portalConfig.allowPodTrackingView &&
    (!portalScope || portalScope.canViewLogistics);

  const invoiceConds = [
    eq(modBillingInvoices.tenantId, tenantId),
    ne(modBillingInvoices.status, "DRAFT"),
  ];
  if (portalScope) {
    invoiceConds.push(ne(modBillingInvoices.status, "CANCELLED"));
    invoiceConds.push(eq(modBillingInvoices.partyId, portalScope.partyId));
  }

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
        .where(and(...invoiceConds))
        .orderBy(desc(modBillingInvoices.createdAt))
        .limit(25)
    : [];

  const stockConds = [eq(modInventoryBatches.tenantId, tenantId)];
  if (portalScope) {
    stockConds.push(eq(modInventoryBatches.partyId, portalScope.partyId));
  }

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
        .innerJoin(
          coreCatalogItems,
          and(eq(modInventoryBatches.itemId, coreCatalogItems.id), eq(coreCatalogItems.tenantId, tenantId)),
        )
        .innerJoin(
          modInventoryGodowns,
          and(eq(modInventoryBatches.godownId, modInventoryGodowns.id), eq(modInventoryGodowns.tenantId, tenantId)),
        )
        .where(and(...stockConds))
        .limit(30)
    : [];

  let units: Array<{
    id: string;
    code: string;
    unitType: string;
    areaSqft: string;
    basePrice: string;
    status: string;
  }> = [];

  if (hasUnits) {
    if (portalScope) {
      const myBookings = await db
        .select({ unitId: modUnitsBookings.unitId })
        .from(modUnitsBookings)
        .where(
          and(
            eq(modUnitsBookings.tenantId, tenantId),
            eq(modUnitsBookings.partyId, portalScope.partyId),
            inArray(modUnitsBookings.status, ["HELD", "CONFIRMED"]),
          ),
        )
        .limit(100);
      const unitIds = Array.from(new Set(myBookings.map((b) => b.unitId)));
      if (unitIds.length > 0) {
        units = await db
          .select({
            id: modUnitsItems.id,
            code: modUnitsItems.code,
            unitType: modUnitsItems.unitType,
            areaSqft: modUnitsItems.areaSqft,
            basePrice: modUnitsItems.basePrice,
            status: modUnitsItems.status,
          })
          .from(modUnitsItems)
          .where(
            and(
              eq(modUnitsItems.tenantId, tenantId),
              eq(modUnitsItems.active, true),
              inArray(modUnitsItems.id, unitIds),
            ),
          )
          .limit(60);
      }
    } else {
      units = await db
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
        .limit(60);
    }
  }

  const lrConds = [eq(modLogisticsLrs.tenantId, tenantId)];
  if (portalScope) {
    lrConds.push(ne(modLogisticsLrs.status, "CANCELLED"));
    lrConds.push(
      or(
        eq(modLogisticsLrs.consignorId, portalScope.partyId),
        eq(modLogisticsLrs.consigneeId, portalScope.partyId),
      )!,
    );
  }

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
        .where(and(...lrConds))
        .orderBy(desc(modLogisticsLrs.createdAt))
        .limit(25)
    : [];

  return { hasBilling, hasInventory, hasUnits, hasLogistics, invoices, stock, units, lrs };
}
