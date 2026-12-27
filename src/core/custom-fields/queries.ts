import { and, asc, eq } from "drizzle-orm";
import { db, type DbOrTx } from "@/db";
import { tenantCustomFields } from "@/db/schema";
import type { CustomFieldDefinition } from "./schema";

export async function getActiveCustomFields(
  tenantId: string,
  entityType: string,
  conn: DbOrTx = db,
): Promise<CustomFieldDefinition[]> {
  const rows = await conn
    .select({
      fieldKey: tenantCustomFields.fieldKey,
      label: tenantCustomFields.label,
      fieldType: tenantCustomFields.fieldType,
      required: tenantCustomFields.required,
      optionsJson: tenantCustomFields.optionsJson,
    })
    .from(tenantCustomFields)
    .where(
      and(
        eq(tenantCustomFields.tenantId, tenantId),
        eq(tenantCustomFields.entityType, entityType),
        eq(tenantCustomFields.active, true),
      ),
    )
    .orderBy(asc(tenantCustomFields.sortOrder), asc(tenantCustomFields.createdAt));

  return rows.map((r) => ({
    fieldKey: r.fieldKey,
    label: r.label,
    fieldType: r.fieldType as CustomFieldDefinition["fieldType"],
    required: r.required,
    options: r.optionsJson ?? null,
  }));
}
