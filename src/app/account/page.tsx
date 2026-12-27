import { eq } from "drizzle-orm";
import { db } from "@/db";
import { user as userTable } from "@/db/schema";
import { requireAuthenticatedTenant } from "@/core/security/guard";
import { WorkspaceShell } from "@/components/shell/workspace-shell";
import { AccountSecurityClient } from "@/components/account/account-security-client";

export const instant = false;

export default async function AccountPage() {
  const { ctx, blueprint } = await requireAuthenticatedTenant();
  const [userRow] = await db
    .select({ twoFactorEnabled: userTable.twoFactorEnabled })
    .from(userTable)
    .where(eq(userTable.id, ctx.userId))
    .limit(1);

  return (
    <WorkspaceShell
      blueprint={blueprint}
      userEmail={ctx.userEmail}
      userName={ctx.userName}
      role={ctx.tenantRole}
      isPlatformAdmin={ctx.isPlatformAdmin}
    >
      <AccountSecurityClient
        userName={ctx.userName}
        userEmail={ctx.userEmail}
        role={ctx.tenantRole}
        twoFactorEnabled={Boolean(userRow?.twoFactorEnabled)}
      />
    </WorkspaceShell>
  );
}
