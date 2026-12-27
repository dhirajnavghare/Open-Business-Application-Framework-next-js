import { requireModule } from "@/core/security/guard";
import { getRecoveryWorkspaceData } from "@/modules/whatsapp_recovery/queries";
import { parseRecoveryConfig } from "@/modules/whatsapp_recovery/config";
import { RecoveryWorkspace } from "@/modules/whatsapp_recovery/components/recovery-workspace";

export default async function RecoveryPage() {
  const { ctx, blueprint } = await requireModule("whatsapp_recovery");
  const cfg = parseRecoveryConfig(blueprint.moduleConfigs.whatsapp_recovery);
  const data = await getRecoveryWorkspaceData(ctx.tenantId);
  return <RecoveryWorkspace defaultLanguage={cfg.defaultLanguage} overdue={data.overdue} outbox={data.outbox} />;
}
