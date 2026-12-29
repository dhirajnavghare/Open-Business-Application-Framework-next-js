"use client";

import React, { useEffect, useId, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowRight,
  Building2,
  FilePlus2,
  HelpCircle,
  Keyboard,
  PackagePlus,
  Search,
  ShieldCheck,
  Truck,
  UserCog,
  X,
} from "lucide-react";
import { MODULE_MANIFESTS, type ModuleKey } from "@/core/config/modules";
import { useFocusTrap } from "@/components/ui/ux";
import { cn } from "@/lib/utils";

export type CommandItem = {
  id: string;
  label: string;
  subtitle: string;
  group: "Quick Actions" | "Workspace" | "Account & Admin";
  href: string;
  keywords: string;
  icon: "create-bill" | "grn" | "lr" | "module" | "account" | "admin" | "security";
};

function CommandIcon({ kind }: { kind: CommandItem["icon"] }) {
  switch (kind) {
    case "create-bill":
      return <FilePlus2 className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />;
    case "grn":
      return <PackagePlus className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />;
    case "lr":
      return <Truck className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />;
    case "account":
      return <UserCog className="h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />;
    case "admin":
      return <Building2 className="h-4 w-4 shrink-0 text-slate-600" aria-hidden="true" />;
    case "security":
      return <ShieldCheck className="h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />;
    default:
      return <ArrowRight className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />;
  }
}

function isEditableTarget(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || el.isContentEditable;
}

export function CommandPalette({
  enabledModules,
  role,
  isPlatformAdmin,
  open,
  onOpenChange,
  helpOpen,
  onHelpOpenChange,
}: {
  enabledModules: ModuleKey[];
  role: string;
  isPlatformAdmin: boolean;
  open: boolean;
  onOpenChange: (next: boolean) => void;
  helpOpen: boolean;
  onHelpOpenChange: (next: boolean) => void;
}) {
  const router = useRouter();
  const paletteRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const optionRefs = useRef<Array<HTMLLIElement | null>>([]);
  const helpRef = useRef<HTMLDivElement>(null);
  const listId = useId();
  const helpTitleId = useId();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  const closePalette = () => {
    onOpenChange(false);
    setQuery("");
    setActiveIndex(0);
  };

  useFocusTrap(open, paletteRef, closePalette, inputRef);
  useFocusTrap(helpOpen, helpRef, () => onHelpOpenChange(false));

  // Global keyboard shortcuts: Cmd/Ctrl+K for palette, ? (outside inputs) for help
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        onHelpOpenChange(false);
        onOpenChange(!open);
        return;
      }
      if (e.key === "?" && !e.metaKey && !e.ctrlKey && !e.altKey && !open && !isEditableTarget(e.target)) {
        e.preventDefault();
        onHelpOpenChange(!helpOpen);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open, helpOpen, onOpenChange, onHelpOpenChange]);

  const items = useMemo<CommandItem[]>(() => {
    const list: CommandItem[] = [];
    const isPortal = role === "portal_client";

    if (!isPortal) {
      if (enabledModules.includes("billing")) {
        list.push({
          id: "act-new-bill",
          label: "New Invoice / Bill",
          subtitle: "Jump straight to the billing composer",
          group: "Quick Actions",
          href: "/billing?tab=new",
          keywords: "create invoice bill patti gst sale receipt",
          icon: "create-bill",
        });
      }
      if (enabledModules.includes("inventory")) {
        list.push({
          id: "act-grn",
          label: "Record GRN Stock Inward",
          subtitle: "Receive new batches into a godown",
          group: "Quick Actions",
          href: "/inventory?tab=grn",
          keywords: "grn inward stock batch receive warehouse",
          icon: "grn",
        });
      }
      if (enabledModules.includes("logistics_lr")) {
        list.push({
          id: "act-new-lr",
          label: "Book New LR / Bilty",
          subtitle: "Issue a 3-copy consignment note",
          group: "Quick Actions",
          href: "/logistics?tab=new",
          keywords: "book lr bilty transport dispatch freight",
          icon: "lr",
        });
      }
      if (enabledModules.length > 1) {
        list.push({
          id: "nav-dashboard",
          label: "Home & Cashflow Pulse",
          subtitle: "Overview, aging buckets, and attention alerts",
          group: "Workspace",
          href: "/dashboard",
          keywords: "home dashboard overview pulse aging alerts kpi",
          icon: "module",
        });
      }
    }

    for (const key of enabledModules) {
      if (isPortal && key !== "client_portal") continue;
      const m = MODULE_MANIFESTS[key];
      list.push({
        id: `mod-${key}`,
        label: m.shortName,
        subtitle: m.description,
        group: "Workspace",
        href: m.routePrefix,
        keywords: `${m.name} ${m.shortName} ${m.category} ${m.routePrefix}`,
        icon: "module",
      });
    }

    list.push({
      id: "nav-account",
      label: "Account, Password & 2FA",
      subtitle: "Manage password and two-factor authentication",
      group: "Account & Admin",
      href: "/account",
      keywords: "account password 2fa totp security profile",
      icon: "account",
    });

    if (isPlatformAdmin) {
      list.push(
        {
          id: "nav-admin-tenants",
          label: "All Businesses (Platform Admin)",
          subtitle: "Toggle modules, manage quotas, domains, webhooks & portal logins",
          group: "Account & Admin",
          href: "/platform-admin",
          keywords: "admin tenants businesses presets provision",
          icon: "admin",
        },
        {
          id: "nav-admin-security",
          label: "Security & Post-Quantum Keys",
          subtitle: "Inspect PQC provider, audit chain checkpoints & rotate keys",
          group: "Account & Admin",
          href: "/platform-admin/security",
          keywords: "security pqc keys audit rotate ml-dsa ml-kem",
          icon: "security",
        },
      );
    }

    return list;
  }, [enabledModules, role, isPlatformAdmin]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    const tokens = q.split(/\s+/).filter(Boolean);
    return items.filter((item) => {
      const hay = `${item.label} ${item.subtitle} ${item.keywords}`.toLowerCase();
      return tokens.every((tok) => hay.includes(tok));
    });
  }, [items, query]);

  const safeIndex = Math.min(activeIndex, Math.max(0, filtered.length - 1));

  useEffect(() => {
    if (!open) return;
    optionRefs.current[safeIndex]?.scrollIntoView({ block: "nearest" });
  }, [open, safeIndex, filtered.length]);

  const runSelection = (item: CommandItem) => {
    closePalette();
    router.push(item.href);
  };

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-slate-950/60 px-4 pt-[12vh] backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-label="Quick command palette"
          onClick={closePalette}
        >
          <div
            ref={paletteRef}
            className="w-full max-w-xl overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center gap-2 border-b border-slate-200 px-4 py-3">
              <Search className="h-4 w-4 shrink-0 text-slate-500" aria-hidden="true" />
              <input
                ref={inputRef}
                type="text"
                role="combobox"
                aria-autocomplete="list"
                aria-expanded={filtered.length > 0}
                aria-controls={filtered.length > 0 ? listId : undefined}
                aria-activedescendant={filtered[safeIndex] ? `${listId}-${safeIndex}` : undefined}
                aria-label="Jump to module or action"
                placeholder="Jump to a module or action… (e.g. new invoice, grn, gstr)"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveIndex(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    if (filtered.length > 0) setActiveIndex((i) => (i + 1) % filtered.length);
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    if (filtered.length > 0) {
                      setActiveIndex((i) => (i - 1 + filtered.length) % filtered.length);
                    }
                  } else if (e.key === "Enter" && filtered[safeIndex]) {
                    e.preventDefault();
                    runSelection(filtered[safeIndex]!);
                  }
                }}
                className="flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-500 focus:outline-none"
              />
              <button
                type="button"
                onClick={closePalette}
                aria-label="Close command palette"
                className="inline-flex h-10 w-10 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900 sm:h-8 sm:w-8"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="sr-only" aria-live="polite">
              {filtered.length} command{filtered.length === 1 ? "" : "s"} available
            </div>

            {filtered.length === 0 ? (
              <p role="status" className="px-4 py-8 text-center text-sm text-slate-600">
                No matching commands for &ldquo;{query}&rdquo;. Try searching for billing, stock, LR, or security.
              </p>
            ) : (
              <ul
                id={listId}
                role="listbox"
                aria-label="Available commands"
                className="max-h-80 overflow-y-auto p-2"
              >
                {filtered.map((item, idx) => {
                  const selected = idx === safeIndex;
                  const showGroup = idx === 0 || filtered[idx - 1]?.group !== item.group;
                  return (
                    <React.Fragment key={item.id}>
                      {showGroup && (
                        <li
                          role="presentation"
                          className="px-3 pt-2 pb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-500"
                        >
                          {item.group}
                        </li>
                      )}
                      <li
                        ref={(el) => {
                          optionRefs.current[idx] = el;
                        }}
                        id={`${listId}-${idx}`}
                        role="option"
                        aria-selected={selected}
                        onMouseEnter={() => setActiveIndex(idx)}
                        onClick={() => runSelection(item)}
                        className={cn(
                          "flex cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-sm transition-colors",
                          selected ? "bg-teal-50 text-teal-950" : "text-slate-800 hover:bg-slate-50",
                        )}
                      >
                        <CommandIcon kind={item.icon} />
                        <div className="min-w-0 flex-1">
                          <div className="truncate font-medium">{item.label}</div>
                          <div className="truncate text-xs text-slate-600">{item.subtitle}</div>
                        </div>
                        <kbd className="hidden rounded border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-slate-500 sm:inline-block">
                          ↵
                        </kbd>
                      </li>
                    </React.Fragment>
                  );
                })}
              </ul>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 bg-slate-50 px-4 py-2 text-[11px] text-slate-600">
              <span>↑↓ navigate • ↵ open • Esc close</span>
              <span>Tip: Press <kbd className="rounded border border-slate-300 bg-white px-1 font-mono">?</kbd> anytime for help</span>
            </div>
          </div>
        </div>
      )}

      {helpOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]"
          role="dialog"
          aria-modal="true"
          aria-labelledby={helpTitleId}
          onClick={() => onHelpOpenChange(false)}
        >
          <div
            ref={helpRef}
            className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-teal-50 text-teal-700">
                  <Keyboard className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <h2 id={helpTitleId} className="text-base font-semibold text-slate-900">
                    Shortcuts & Help
                  </h2>
                  <p className="text-xs text-slate-600">Consistent across every workspace page</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onHelpOpenChange(false)}
                aria-label="Close help dialog"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <dl className="mt-4 space-y-2 text-sm">
              {[
                ["Ctrl + K / ⌘K", "Open quick command palette"],
                ["?", "Show or hide this help dialog"],
                ["← / →", "Switch tabs inside a focused tab strip"],
                ["Tab / Shift + Tab", "Move between controls (trapped inside dialogs)"],
                ["Esc", "Close any open modal, drawer, or palette"],
              ].map(([keys, desc]) => (
                <div key={keys} className="flex items-center justify-between gap-3 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2">
                  <dt className="text-slate-700">{desc}</dt>
                  <dd className="shrink-0">
                    <kbd className="rounded border border-slate-300 bg-white px-2 py-0.5 font-mono text-xs text-slate-800">
                      {keys}
                    </kbd>
                  </dd>
                </div>
              ))}
            </dl>

            <div className="mt-4 flex items-start gap-2 rounded-xl border border-teal-200 bg-teal-50/70 p-3 text-xs leading-relaxed text-teal-950">
              <HelpCircle className="mt-0.5 h-4 w-4 shrink-0 text-teal-700" aria-hidden="true" />
              <span>
                Need a module enabled, password reset, or portal client account? Ask your business
                administrator or visit <strong>Account &amp; 2FA</strong> in the sidebar.
              </span>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
