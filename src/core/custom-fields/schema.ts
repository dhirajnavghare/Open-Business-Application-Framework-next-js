import { z } from "zod";

export type CustomFieldDefinition = {
  fieldKey: string;
  label: string;
  fieldType: "text" | "number" | "date" | "select" | "boolean";
  required?: boolean;
  options?: string[] | null;
};

/**
 * Builds a strict runtime Zod schema from tenant-defined custom fields.
 * Unknown keys are stripped/rejected to keep custom_fields_json clean and injection-safe.
 */
export function buildCustomFieldsZodSchema(defs: CustomFieldDefinition[]) {
  const shape: Record<string, z.ZodTypeAny> = {};
  for (const def of defs) {
    let fieldSchema: z.ZodTypeAny;
    switch (def.fieldType) {
      case "number":
        fieldSchema = z.coerce.number().finite();
        break;
      case "boolean":
        fieldSchema = z.boolean();
        break;
      case "date":
        fieldSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}/, "Expected YYYY-MM-DD date");
        break;
      case "select":
        if (def.options && def.options.length > 0) {
          fieldSchema = z.enum(def.options as [string, ...string[]]);
        } else {
          fieldSchema = z.string().max(160);
        }
        break;
      default:
        fieldSchema = z.string().max(500);
    }
    shape[def.fieldKey] = def.required ? fieldSchema : fieldSchema.optional().nullable();
  }
  return z.object(shape).strict();
}

export function validateCustomFields(
  defs: CustomFieldDefinition[],
  values: Record<string, unknown> | undefined | null,
): Record<string, unknown> {
  if (!defs.length) return {};
  const schema = buildCustomFieldsZodSchema(defs);
  const input = values ?? {};
  return schema.parse(input);
}
