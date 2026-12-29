import Link from "next/link";
import { Building2, PlusCircle, ShieldCheck, ArrowLeft } from "lucide-react";
import { requirePlatformAdmin } from "@/core/security/guard";
import { Badge } from "@/components/ui/card";

export const instant = false;

export default async function PlatformAdminLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const admin = await requirePlatformAdmin();

  return (
    <div className="min-h-screen bg-slate-50">
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950 text-white">
        <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-2 px-4 lg:px-6">
          <div className="flex min-w-0 items-center gap-6">
            <Link href="/platform-admin" className="flex shrink-0 items-center gap-2.5">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-teal-600 text-xs font-bold">
                OB
              </div>
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold leading-tight">OBAF Platform Admin</div>
                <div className="hidden text-[10px] text-slate-400 sm:block">Open Business Application Framework</div>
              </div>
            </Link>
            <nav className="hidden items-center gap-1 md:flex" aria-label="Platform Admin navigation">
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
          <div className="flex shrink-0 items-center gap-2">
            <Badge variant="pqc" className="hidden border-teal-700 bg-teal-950 text-teal-300 sm:inline-flex">
              {admin.userEmail}
            </Badge>
            <Link
              href="/dashboard"
              className="inline-flex min-h-9 sm:min-h-8 items-center gap-1 rounded-md border border-slate-700 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-800"
            >
              <ArrowLeft className="h-3 w-3" aria-hidden="true" /> App
            </Link>
          </div>
        </div>
        {/* Mobile navigation strip */}
        <nav
          className="flex items-center gap-1 overflow-x-auto border-t border-slate-800 px-4 py-2 md:hidden"
          aria-label="Mobile Platform Admin navigation"
        >
          <Link href="/platform-admin" className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-md bg-white/5 px-2.5 py-1 text-xs text-slate-200">
            <Building2 className="h-3.5 w-3.5" aria-hidden="true" /> Tenants
          </Link>
          <Link href="/platform-admin/tenants/new" className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-md bg-white/5 px-2.5 py-1 text-xs text-slate-200">
            <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" /> Provision
          </Link>
          <Link href="/platform-admin/security" className="inline-flex min-h-9 shrink-0 items-center gap-1 rounded-md bg-teal-900/50 px-2.5 py-1 text-xs text-teal-200">
            <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" /> Security & PQC
          </Link>
        </nav>
      </header>
      <main id="main-content" className="mx-auto max-w-7xl px-4 py-6 lg:px-6">{children}</main>
    </div>
  );
}
