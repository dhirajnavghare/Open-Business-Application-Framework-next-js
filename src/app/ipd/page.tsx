import { desc, eq } from "drizzle-orm";
import { db } from "@/db";
import { modIpdAdmissions, modLabReferrals } from "@/db/schema";
import { hasRolePermission, requireModule } from "@/core/security/guard";
import { formatDateShort } from "@/lib/utils";
import { IpdWorkspace } from "@/modules/verticals/components/ipd-workspace";

export default async function IpdPage() {
  const { ctx, blueprint } = await requireModule("clinic_ipd");
  const cfg = (blueprint.moduleConfigs.clinic_ipd ?? {}) as Record<string, unknown>;
  const [admissions, referrals] = await Promise.all([
    db.select().from(modIpdAdmissions).where(eq(modIpdAdmissions.tenantId, ctx.tenantId)).orderBy(desc(modIpdAdmissions.admittedAt)).limit(100),
    db.select().from(modLabReferrals).where(eq(modLabReferrals.tenantId, ctx.tenantId)).orderBy(desc(modLabReferrals.createdAt)).limit(100),
  ]);

  return (
    <IpdWorkspace
      defaultReferralPct={Number(cfg.defaultReferralPct ?? 15)}
      tokenPrefix={typeof cfg.integrationTokenPrefix === "string" ? cfg.integrationTokenPrefix : null}
      canManageKey={hasRolePermission(ctx.tenantRole, "admin")}
      admissions={admissions.map((a) => ({
        id: a.id,
        admissionNumber: a.admissionNumber,
        patientName: a.patientName,
        patientPhone: a.patientPhone,
        wardBed: a.wardBed,
        doctorName: a.doctorName,
        diagnosisOrOt: a.diagnosisOrOt,
        tpaInsurer: a.tpaInsurer,
        tpaStatus: a.tpaStatus,
        estimatedAmount: a.estimatedAmount,
        approvedAmount: a.approvedAmount,
        status: a.status,
        admittedAt: formatDateShort(a.admittedAt),
      }))}
      referrals={referrals.map((r) => ({
        id: r.id,
        sampleCode: r.sampleCode,
        patientName: r.patientName,
        patientPhone: r.patientPhone,
        testPanel: r.testPanel,
        referringDoctor: r.referringDoctor,
        billAmount: r.billAmount,
        referralPct: r.referralPct,
        referralAmount: r.referralAmount,
        reportFileName: r.reportFileName,
        reportIngestSource: r.reportIngestSource,
        status: r.status,
        createdAt: formatDateShort(r.createdAt),
      }))}
    />
  );
}
