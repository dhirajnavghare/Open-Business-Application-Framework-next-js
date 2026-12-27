import {
  boolean,
  index,
  mysqlTable,
  uniqueIndex,
  varchar,
} from "drizzle-orm/mysql-core";
import { coreParties, tenants } from "@/db/schema/core";
import { createdAtCol, idCol, tenantIdCol } from "@/db/schema/helpers";

export const modPortalAccessLinks = mysqlTable(
  "mod_portal_access_links",
  {
    id: idCol().primaryKey(),
    tenantId: tenantIdCol().references(() => tenants.id, { onDelete: "cascade" }),
    userId: varchar("user_id", { length: 36 }).notNull(),
    partyId: varchar("party_id", { length: 36 })
      .notNull()
      .references(() => coreParties.id, { onDelete: "cascade" }),
    displayName: varchar("display_name", { length: 140 }).notNull(),
    canViewBilling: boolean("can_view_billing").notNull().default(true),
    canViewInventory: boolean("can_view_inventory").notNull().default(true),
    canViewUnits: boolean("can_view_units").notNull().default(true),
    canViewLogistics: boolean("can_view_logistics").notNull().default(true),
    active: boolean("active").notNull().default(true),
    createdAt: createdAtCol(),
  },
  (t) => [
    uniqueIndex("uq_mod_portal_user_tenant").on(t.tenantId, t.userId),
    index("idx_mod_portal_party").on(t.tenantId, t.partyId),
  ],
);
