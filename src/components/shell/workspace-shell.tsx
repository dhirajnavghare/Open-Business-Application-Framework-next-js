"use client";

import React, { useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  Boxes,
  CalendarDays,
  Droplets,
  Factory,
  Globe,
  Hammer,
  Handshake,
  HelpCircle,
  LayoutDashboard,
  LayoutGrid,
  LogOut,
  MessageCircleMore,
  ReceiptIndianRupee,
  Scale,
  Search,
  ShieldAlert,
  ShieldCheck,
  Stethoscope,
  Sun,
  Truck,
  Building2,
  Menu,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { MODULE_MANIFESTS, type ModuleKey } from "@/core/config/modules";
import type { TenantBlueprint } from "@/core/config/tenant-blueprint";
import { TerminologyProvider } from "@/components/providers/terminology-provider";
import { CommandPalette } from "@/components/shell/command-palette";
import { useFocusTrap } from "@/components/ui/ux";
import { signOut } from "@/lib/auth-client";
import { clearOfflineExpensesDb } from "@/lib/offline-queue";
import { cn, getContrastForeground } from "@/lib/utils";
import { Badge } from "@/components/ui/card";

const ICON_MAP: Record<string, React.ComponentType<{ className?: string }>> = {
  ReceiptIndianRupee,
  Boxes,
  LayoutGrid,
  Truck,
  MessageCircleMore,
  Globe,
  Handshake,
  ShieldAlert,
  Hammer,
  Stethoscope,
  CalendarDays,
  Droplets,
  Sun,
  Factory,
  Scale,
};

const FRIENDLY_ROLES: Record<string, string> = {
  platform_admin: "Platform Admin",
  owner: "Owner",
  admin: "Manager",
  accountant: "Accountant",
  dispatcher: "Dispatcher",
  staff: "Staff",
  member: "Team Member",
  portal_client: "Client Portal",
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
  const [mobileOpen, setMobileOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const drawerRef = useRef<HTMLDivElement>(null);

  const primaryBg = blueprint.profile.primaryColor || "#0f766e";
  const primaryFg = getContrastForeground(primaryBg);

  useFocusTrap(mobileOpen, drawerRef, () => setMobileOpen(false));

  const navItems = blueprint.enabledModules
    .filter((key: ModuleKey) => {
      if (role === "portal_client") return key === "client_portal";
      return true;
    })
    .map((key) => {
      const m = MODULE_MANIFESTS[key];
      return { key, href: m.routePrefix, label: m.shortName, icon: m.icon };
    });

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await signOut();
      if (typeof caches !== "undefined") {
        // Clear runtime caches without wiping Serwist's static precached /offline fallback assets
        const names = await caches.keys();
        await Promise.all(
          names
            .filter((n) => !n.includes("serwist-precache"))
            .map((n) => caches.delete(n)),
        );
      }
      await clearOfflineExpensesDb().catch(() => {});
      router.push("/login");
      router.refresh();
    } catch {
      toast.error("Sign out failed. Please try again.");
    } finally {
      setSigningOut(false);
    }
  };

  const sidebarContent = (
    <div className="flex h-full flex-col bg-slate-950 text-slate-100">
      <div className="flex h-16 items-center gap-3 border-b border-slate-800 px-4">
        <div
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-sm font-bold shadow-sm"
          style={{ backgroundColor: primaryBg, color: primaryFg }}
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
        {mobileOpen && (
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation menu"
            className="flex h-11 w-11 items-center justify-center rounded-md text-slate-400 hover:bg-white/10 hover:text-white lg:hidden"
          >
            <X className="h-5 w-5" />
          </button>
        )}
      </div>

      <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Workspace navigation">
        {role !== "portal_client" && blueprint.enabledModules.length > 1 && (
          <Link
            href="/dashboard"
            onClick={() => setMobileOpen(false)}
            aria-current={pathname === "/dashboard" ? "page" : undefined}
            className={cn(
              "flex min-h-11 items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400",
              pathname === "/dashboard"
                ? "bg-white/15 text-white"
                : "text-slate-200 hover:bg-white/10 hover:text-white",
            )}
          >
            <LayoutDashboard className="h-4 w-4 shrink-0" aria-hidden="true" />
            Home
          </Link>
        )}

        <div className="px-3 pt-4 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
          Your Menu ({navItems.length})
        </div>

        {navItems.map((item) => {
          const Icon = ICON_MAP[item.icon] ?? Boxes;
          const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
          return (
            <Link
              key={item.key}
              href={item.href}
              onClick={() => setMobileOpen(false)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex min-h-11 items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400",
                active ? "shadow-sm" : "text-slate-200 hover:bg-white/10 hover:text-white",
              )}
              style={active ? { backgroundColor: primaryBg, color: primaryFg } : undefined}
            >
              <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{item.label}</span>
            </Link>
          );
        })}

        {isPlatformAdmin && (
          <>
            <div className="px-3 pt-5 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
              Admin Tools
            </div>
            <Link
              href="/platform-admin"
              onClick={() => setMobileOpen(false)}
              aria-current={
                pathname === "/platform-admin" ||
                (pathname.startsWith("/platform-admin/") && !pathname.startsWith("/platform-admin/security"))
                  ? "page"
                  : undefined
              }
              className={cn(
                "flex min-h-11 items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400",
                pathname === "/platform-admin" ||
                  (pathname.startsWith("/platform-admin/") && !pathname.startsWith("/platform-admin/security"))
                  ? "bg-white/15 text-white"
                  : "text-slate-200 hover:bg-white/10 hover:text-white",
              )}
            >
              <Building2 className="h-4 w-4 shrink-0" aria-hidden="true" />
              All Businesses
            </Link>
            <Link
              href="/platform-admin/security"
              onClick={() => setMobileOpen(false)}
              aria-current={pathname.startsWith("/platform-admin/security") ? "page" : undefined}
              className={cn(
                "flex min-h-11 items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400",
                pathname.startsWith("/platform-admin/security")
                  ? "bg-white/15 text-white"
                  : "text-slate-200 hover:bg-white/10 hover:text-white",
              )}
            >
              <ShieldCheck className="h-4 w-4 shrink-0 text-teal-400" aria-hidden="true" />
              Security & Keys
            </Link>
          </>
        )}
      </nav>

      <div className="border-t border-slate-800 p-3">
        <div className="mb-2 flex items-center gap-2 rounded-lg bg-slate-900 px-3 py-2">
          <ShieldCheck className="h-4 w-4 shrink-0 text-teal-400" aria-hidden="true" />
          <div className="min-w-0 text-[11px] text-slate-300">
            <div className="font-medium text-teal-300">Data Protected</div>
            <div className="truncate text-slate-400">Encrypted workspace</div>
          </div>
        </div>
        <div className="flex items-center justify-between gap-2 px-1">
          <Link
            href="/account"
            onClick={() => setMobileOpen(false)}
            className="min-w-0 flex-1 rounded-md px-1 py-1 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400"
            title="Account & 2FA Settings"
          >
            <div className="truncate text-sm font-medium text-white">{userName}</div>
            <div className="truncate text-xs text-slate-400">{userEmail}</div>
          </Link>
          <button
            type="button"
            disabled={signingOut}
            onClick={handleSignOut}
            className="flex h-10 w-10 shrink-0 cursor-pointer items-center justify-center rounded-md text-slate-300 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-400 disabled:opacity-50"
            aria-label="Sign out"
            title="Sign out"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <TerminologyProvider terminology={blueprint.profile.terminology}>
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      <div
        className="flex min-h-screen bg-slate-50"
        style={
          {
            "--obaf-primary": primaryBg,
            "--obaf-primary-foreground": primaryFg,
            "--obaf-accent": blueprint.profile.accentColor || "#d97706",
            "--obaf-accent-foreground": getContrastForeground(
              blueprint.profile.accentColor || "#d97706",
            ),
          } as React.CSSProperties
        }
      >
        <aside className="no-print hidden w-64 shrink-0 lg:block">{sidebarContent}</aside>

        {mobileOpen && (
          <div
            className="fixed inset-0 z-50 flex lg:hidden"
            role="dialog"
            aria-modal="true"
            aria-label="Workspace menu"
          >
            <div ref={drawerRef} className="relative w-64 max-w-[85vw]">{sidebarContent}</div>
            <button
              type="button"
              aria-label="Close navigation backdrop"
              onClick={() => setMobileOpen(false)}
              className="flex-1 bg-slate-950/60"
            />
          </div>
        )}

        <div className="flex min-w-0 flex-1 flex-col">
          <header className="no-print sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-slate-200 bg-white/95 px-4 backdrop-blur-sm lg:px-6">
            <div className="flex min-w-0 items-center gap-3">
              <button
                type="button"
                className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 lg:hidden"
                onClick={() => setMobileOpen(true)}
                aria-label="Open menu"
                aria-expanded={mobileOpen}
              >
                <Menu className="h-5 w-5" />
              </button>
              <div className="flex min-w-0 items-center gap-2">
                <span className="truncate text-sm font-semibold text-slate-900">
                  {blueprint.profile.legalName}
                </span>
                {blueprint.profile.gstinMasked && (
                  <Badge variant="secondary" className="hidden font-mono sm:inline-flex">
                    GSTIN {blueprint.profile.gstinMasked}
                  </Badge>
                )}
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                aria-label="Quick search and commands"
                aria-keyshortcuts="Meta+k Control+k"
                className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 text-xs font-medium text-slate-600 transition hover:border-slate-300 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--obaf-primary)] sm:min-h-9 sm:px-2.5 cursor-pointer"
              >
                <Search className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                <span className="hidden md:inline">Quick Jump…</span>
                <kbd className="hidden rounded border border-slate-300 bg-white px-1 font-mono text-[10px] text-slate-500 md:inline">
                  ⌘K
                </kbd>
              </button>
              <button
                type="button"
                onClick={() => setHelpOpen(true)}
                aria-label="Keyboard shortcuts and help"
                aria-keyshortcuts="?"
                title="Shortcuts & Help (?)"
                className="inline-flex h-11 w-11 items-center justify-center rounded-lg border border-transparent text-slate-600 hover:border-slate-200 hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--obaf-primary)] sm:h-9 sm:w-9 cursor-pointer"
              >
                <HelpCircle className="h-4 w-4" aria-hidden="true" />
              </button>
              <Badge variant="pqc" className="hidden lg:inline-flex">
                <ShieldCheck className="h-3.5 w-3.5" aria-hidden="true" /> Protected
              </Badge>
              <Badge variant="secondary" className="hidden sm:inline-flex">{FRIENDLY_ROLES[role] ?? role}</Badge>
            </div>
          </header>

          <main id="main-content" className="mx-auto w-full max-w-7xl flex-1 p-4 lg:p-6 scroll-mt-16">
            {children}
          </main>
        </div>
      </div>
      <CommandPalette
        enabledModules={blueprint.enabledModules}
        role={role}
        isPlatformAdmin={isPlatformAdmin}
        open={paletteOpen}
        onOpenChange={setPaletteOpen}
        helpOpen={helpOpen}
        onHelpOpenChange={setHelpOpen}
      />
    </TerminologyProvider>
  );
}
