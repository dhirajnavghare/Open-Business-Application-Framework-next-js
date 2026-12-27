import { requireModule } from "@/core/security/guard";
export const instant = false;
import { WorkspaceShell } from "@/components/shell/workspace-shell";

export default async function JewelleryLayout({ children }: { children: React.ReactNode }) {
  const { ctx, blueprint } = await requireModule("jewellery_ledger");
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
