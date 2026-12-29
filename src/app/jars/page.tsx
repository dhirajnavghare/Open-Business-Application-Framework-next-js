import { and, asc, desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { modJarAccounts, modJarTxns } from "@/db/schema";
import { requireModule } from "@/core/security/guard";
import { formatDateTime } from "@/lib/utils";
import { JarsWorkspace } from "@/modules/verticals/components/jars-workspace";

export default async function JarsPage() {
  const { ctx, blueprint } = await requireModule("route_deposits");
  const cfg = (blueprint.moduleConfigs.route_deposits ?? {}) as Record<string, unknown>;
  const [accounts, txns] = await Promise.all([
    db
      .select()
      .from(modJarAccounts)
      .where(eq(modJarAccounts.tenantId, ctx.tenantId))
      .orderBy(asc(modJarAccounts.routeName), asc(modJarAccounts.customerName))
      .limit(200),
    // SQL join guarantees real customerName even when account sits past the displayed list limit
    db
      .select({
        id: modJarTxns.id,
        customerName: modJarAccounts.customerName,
        jarsDelivered: modJarTxns.jarsDelivered,
        emptiesReturned: modJarTxns.emptiesReturned,
        chargeAmount: modJarTxns.chargeAmount,
        balanceAfter: modJarTxns.balanceAfter,
        createdAt: modJarTxns.createdAt,
      })
      .from(modJarTxns)
      .innerJoin(
        modJarAccounts,
        and(eq(modJarTxns.accountId, modJarAccounts.id), eq(modJarAccounts.tenantId, ctx.tenantId)),
      )
      .where(eq(modJarTxns.tenantId, ctx.tenantId))
      .orderBy(desc(modJarTxns.createdAt))
      .limit(30),
  ]);

  return (
    <JarsWorkspace
      defaultRatePerJar={Number(cfg.defaultRatePerJar ?? 30)}
      defaultDepositPerJar={Number(cfg.defaultDepositPerJar ?? 200)}
      accounts={accounts.map((a) => ({
        id: a.id,
        customerName: a.customerName,
        phone: a.phone,
        routeName: a.routeName,
        ratePerJar: a.ratePerJar,
        depositHeld: a.depositHeld,
        jarsBalance: a.jarsBalance,
        totalBilled: a.totalBilled,
      }))}
      recentTxns={txns.map((t) => ({
        id: t.id,
        customerName: t.customerName,
        jarsDelivered: t.jarsDelivered,
        emptiesReturned: t.emptiesReturned,
        chargeAmount: t.chargeAmount,
        balanceAfter: t.balanceAfter,
        createdAt: formatDateTime(t.createdAt),
      }))}
    />
  );
}
