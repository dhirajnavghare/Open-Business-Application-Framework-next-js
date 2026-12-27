import Link from "next/link";
export const instant = false;
import { Building2, PlusCircle, ShieldCheck, ArrowLeft } from "lucide-react";
import { requirePlatformAdmin } from "@/core/security/guard";
import { Badge } from "@/components/ui/card";

export default async function PlatformAdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const admin = await requirePlatformAdmin();

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-slate-950 text-white">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between px-4 lg:px-6">
          <div className="flex items-center gap-6">
            <Link href="/platform-admin" className="flex items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-600 text-xs font-bold">
                OB
              </div>
              <div>
                <div className="text-sm font-semibold leading-tight">OBAF Platform Admin</div>
                <div className="text-[10px] text-slate-400">Multi-Tenant Control Plane</div>
              </div>
            </Link>
            <nav className="hidden items-center gap-1 md:flex">
              <Link
                href="/platform-admin"
                className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
              >
                <Building2 className="h-3.5 w-3.5" /> Tenants
              </Link>
              <Link
                href="/platform-admin/tenants/new"
                className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium text-slate-200 hover:bg-white/10"
              >
                <PlusCircle className="h-3.5 w-3.5" /> Provision Tenant
              </Link>
              <Link
                href="/platform-admin/security"
                className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium text-teal-300 hover:bg-white/10"
              >
                <ShieldCheck className="h-3.5 w-3.5" /> Security & PQC
              </Link>
            </nav>
          </div>
          <div className="flex items-center gap-3">
            <Badge variant="pqc" className="hidden sm:inline-flex bg-teal-950 text-teal-300 border-teal-700">
              {admin.userEmail}
            </Badge>
            <Link
              href="/dashboard"
              className="inline-flex items-center gap-1 rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800"
            >
              <ArrowLeft className="h-3 w-3" /> App
            </Link>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-7xl px-4 py-6 lg:px-6">{children}</main>
    </div>
  );
}
