import { requireModule } from "@/core/security/guard";
import { getPortalWorkspaceData } from "@/modules/client_portal/queries";
import { PortalWorkspace } from "@/modules/client_portal/components/portal-workspace";

export default async function PortalPage() {
  const { ctx, blueprint } = await requireModule("client_portal");
  const data = await getPortalWorkspaceData(ctx.tenantId, blueprint.enabledModules);
  return <PortalWorkspace tenantName={blueprint.profile.legalName} {...data} />;
}
