import { requirePlatformAdmin } from "@/core/security/guard";
import { ProvisionTenantForm } from "@/components/admin/provision-tenant-form";

export default async function NewTenantPage({
  searchParams,
}: {
  searchParams: Promise<{ preset?: string }>;
}) {
  await requirePlatformAdmin();
  const sp = await searchParams;
  return (
    <div className="mx-auto max-w-4xl space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-slate-900">
          2-Minute Tenant Provisioning Wizard
        </h1>
        <p className="text-sm text-slate-500">
          Launch a focused vertical SaaS tenant from one shared codebase with isolated keys and policies.
        </p>
      </div>
      <ProvisionTenantForm initialPresetKey={sp.preset} />
    </div>
  );
}
