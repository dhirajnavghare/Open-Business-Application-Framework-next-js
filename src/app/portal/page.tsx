import { requireModule } from "@/core/security/guard";
import { getPortalWorkspaceData } from "@/modules/client_portal/queries";
import { parsePortalConfig } from "@/modules/client_portal/config";
import { PortalWorkspace } from "@/modules/client_portal/components/portal-workspace";

export default async function PortalPage() {
  const { ctx, blueprint } = await requireModule("client_portal");
  const portalCfg = parsePortalConfig(blueprint.moduleConfigs.client_portal);
  const data = await getPortalWorkspaceData(
    ctx.tenantId,
    blueprint.enabledModules,
    portalCfg,
    ctx.portalScope,
  );
  return <PortalWorkspace tenantName={blueprint.profile.legalName} {...data} />;
}
