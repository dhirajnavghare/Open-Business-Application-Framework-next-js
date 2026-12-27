import { requireModule } from "@/core/security/guard";
export const instant = false;
import { WorkspaceShell } from "@/components/shell/workspace-shell";

export default async function MillLayout({ children }: { children: React.ReactNode }) {
  const { ctx, blueprint } = await requireModule("agro_mill");
  return (
    <WorkspaceShell
      blueprint={blueprint}
      userEmail={ctx.userEmail}
      userName={ctx.userName}
      role={ctx.tenantRole}
      isPlatformAdmin={ctx.isPlatformAdmin}
    >
      {children}
    </WorkspaceShell>
  );
}
