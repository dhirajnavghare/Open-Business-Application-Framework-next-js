"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Boxes,
  Globe,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  MessageCircleMore,
  ReceiptIndianRupee,
  ShieldCheck,
  Truck,
  Building2,
  Menu,
  X,
} from "lucide-react";
import { MODULE_MANIFESTS, type ModuleKey } from "@/core/config/modules";
import type { TenantBlueprint } from "@/core/config/tenant-blueprint";
import { TerminologyProvider } from "@/components/providers/terminology-provider";
import { signOut } from "@/lib/auth-client";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/card";

const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  ReceiptIndianRupee,
  Boxes,
  LayoutGrid,
  Truck,
  MessageCircleMore,
  Globe,
};

export function WorkspaceShell({
  blueprint,
  userEmail,
  userName,
  role,
  isPlatformAdmin,
  children,
}: {
  blueprint: TenantBlueprint;
  userEmail: string;
  userName: string;
  role: string;
  isPlatformAdmin: boolean;
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const router = useRouter();
  const [mobileOpen, setMobileOpen] = React.useState(false);

  const navItems = blueprint.enabledModules
    .filter((key: ModuleKey) => {
      if (role === "portal_client") return key === "client_portal";
      return true;
    })
    .map((key) => {
      const m = MODULE_MANIFESTS[key];
      return {
        key,
        href: m.routePrefix,
        label: m.shortName,
        icon: m.icon,
      };
    });

  const handleSignOut = async () => {
    await signOut();
    router.push("/login");
    router.refresh();
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-slate-950 text-slate-100">
      <div className="flex h-16 items-center gap-3 border-b border-slate-800 px-4">
        <div
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-sm font-bold text-white shadow-sm"
          style={{ backgroundColor: blueprint.profile.primaryColor || "#0f766e" }}
        >
          {blueprint.name.slice(0, 2).toUpperCase()}
        </div>
        <div className="min-w-0 flex-1">
          <div className="truncate text-sm font-semibold text-white">
            {blueprint.profile.tradeName ?? blueprint.name}
          </div>
          <div className="flex items-center gap-1.5 text-[10px] text-slate-400">
            <span className="truncate">{blueprint.slug}</span>
            <span>•</span>
            <span>{blueprint.profile.taxMode}</span>
          </div>
        </div>
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {role !== "portal_client" && blueprint.enabledModules.length > 1 && (
          <Link
            href="/dashboard"
            onClick={() => setMobileOpen(false)}
            className={cn(
              "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
              pathname === "/dashboard"
                ? "bg-white/15 text-white"
                : "text-slate-300 hover:bg-white/5 hover:text-white",
            )}
          >
            <LayoutDashboard className="h-4 w-4 shrink-0" />
            Overview
          </Link>
        )}

        <div className="px-3 pt-3 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
          Active Modules ({navItems.length})
        </div>

        {navItems.map((item) => {
          const Icon = ICON_MAP[item.icon] ?? Boxes;
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.key}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              className={cn(
                "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors",
                active
                  ? "text-white shadow-sm"
                  : "text-slate-300 hover:bg-white/5 hover:text-white",
              )}
              style={
                active
                  ? { backgroundColor: blueprint.profile.primaryColor || "#0f766e" }
                  : undefined
              }
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{item.label}</span>
            </Link>
          );
        })}

        {isPlatformAdmin && (
          <>
            <div className="px-3 pt-5 pb-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
              Platform
            </div>
            <Link
              href="/platform-admin"
              className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-300 hover:bg-white/5 hover:text-white"
            >
              <Building2 className="h-4 w-4 shrink-0" />
              Admin Console
            </Link>
            <Link
              href="/platform-admin/security"
              className="flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-slate-300 hover:bg-white/5 hover:text-white"
            >
              <ShieldCheck className="h-4 w-4 shrink-0 text-teal-400" />
              PQC Security
            </Link>
          </>
        )}
      </nav>

      <div className="border-t border-slate-800 p-3">
        <div className="mb-2 flex items-center gap-2 rounded-lg bg-slate-900 px-3 py-2">
          <ShieldCheck className="h-4 w-4 shrink-0 text-teal-400" />
          <div className="min-w-0 text-[10px] text-slate-400">
            <div className="font-medium text-teal-300">PQC Protected</div>
            <div className="truncate">ML-KEM-768 • ML-DSA-65</div>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 px-1">
          <div className="min-w-0">
            <div className="truncate text-xs font-medium text-white">{userName}</div>
            <div className="truncate text-[10px] text-slate-400">{userEmail}</div>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="rounded-md p-1.5 text-slate-400 hover:bg-white/10 hover:text-white cursor-pointer"
            title="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <TerminologyProvider terminology={blueprint.profile.terminology}>
      <div
        className="flex min-h-screen bg-slate-50"
        style={
          {
            "--obaf-primary": blueprint.profile.primaryColor || "#0f766e",
            "--obaf-accent": blueprint.profile.accentColor || "#d97706",
          } as React.CSSProperties
        }
      >
        {/* Desktop Sidebar */}
        <aside className="hidden w-64 shrink-0 lg:block">{sidebarContent}</aside>

        {/* Mobile Drawer */}
        {mobileOpen && (
          <div className="fixed inset-0 z-50 flex lg:hidden">
            <div className="relative w-64 max-w-[85vw]">{sidebarContent}</div>
            <button
              type="button"
              aria-label="Close navigation"
              onClick={() => setMobileOpen(false)}
              className="flex-1 bg-slate-950/60"
            >
              <X className="ml-4 mt-4 h-6 w-6 text-white" />
            </button>
          </div>
        )}

        {/* Main area */}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between border-b border-slate-200 bg-white/95 px-4 backdrop-blur-sm lg:px-6">
            <div className="flex items-center gap-3">
              <button
                type="button"
                className="rounded-md p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden"
                onClick={() => setMobileOpen(true)}
                aria-label="Open menu"
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold text-slate-900">
                  {blueprint.profile.legalName}
                </span>
                {blueprint.profile.gstinMasked && (
                  <Badge variant="secondary" className="hidden sm:inline-flex font-mono">
                    GSTIN {blueprint.profile.gstinMasked}
                  </Badge>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <Badge variant="pqc" className="hidden sm:inline-flex">
                <ShieldCheck className="h-3 w-3" /> Quantum-Safe
              </Badge>
              <Badge variant="secondary">{role}</Badge>
            </div>
          </header>

          <main className="mx-auto w-full max-w-7xl flex-1 p-4 lg:p-6">
            {children}
          </main>
        </div>
      </div>
    </TerminologyProvider>
  );
}
