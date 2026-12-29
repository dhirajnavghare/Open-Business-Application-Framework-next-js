"use client";

import React, { useEffect, useId, useRef, useState } from "react";
import { AlertCircle, HelpCircle, Info, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/fields";
import { cn } from "@/lib/utils";

const FOCUSABLE_SELECTOR = [
  "a[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

/**
 * WCAG 2.2 AA accessible focus trap for modals, alert dialogs, drawers, and palettes.
 * - Moves focus inside on open (or to `initialFocusRef` if provided)
 * - Wraps Tab / Shift+Tab inside the container
 * - Closes on Escape (when enabled)
 * - Locks body scroll and restores focus to the triggering element on close
 */
// Module-level trap stack ensures nested dialogs (e.g. ConfirmDialog inside modal) only trap/close the topmost layer
const activeTrapStack: symbol[] = [];
let savedBodyOverflow: string | null = null;

function isElementVisible(el: HTMLElement): boolean {
  if (el.getClientRects().length === 0) return false;
  return window.getComputedStyle(el).visibility !== "hidden";
}

export function useFocusTrap(
  open: boolean,
  containerRef: React.RefObject<HTMLElement | null>,
  onClose?: () => void,
  initialFocusRef?: React.RefObject<HTMLElement | null>,
  allowClose = true,
) {
  const onCloseRef = useRef(onClose);
  const allowCloseRef = useRef(allowClose);
  useEffect(() => {
    onCloseRef.current = onClose;
    allowCloseRef.current = allowClose;
  }, [onClose, allowClose]);

  useEffect(() => {
    if (!open) return;
    const trapId = Symbol("obaf-focus-trap");
    const prevFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (activeTrapStack.length === 0) {
      savedBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = "hidden";
    }
    activeTrapStack.push(trapId);

    const getFocusable = () => {
      const root = containerRef.current;
      if (!root) return [];
      return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR)).filter(
        (el) => isElementVisible(el) || el === document.activeElement,
      );
    };

    const rafId = window.requestAnimationFrame(() => {
      if (activeTrapStack[activeTrapStack.length - 1] !== trapId) return;
      if (initialFocusRef?.current) {
        initialFocusRef.current.focus();
      } else {
        const focusables = getFocusable();
        if (focusables[0]) focusables[0].focus();
      }
    });

    const onKeyDown = (e: KeyboardEvent) => {
      if (activeTrapStack[activeTrapStack.length - 1] !== trapId) return;
      if (e.key === "Escape") {
        if (allowCloseRef.current && onCloseRef.current) {
          e.preventDefault();
          onCloseRef.current();
        }
        return;
      }
      if (e.key !== "Tab") return;
      const focusables = getFocusable();
      if (focusables.length === 0) {
        e.preventDefault();
        return;
      }
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey) {
        if (!active || active === first || !containerRef.current?.contains(active)) {
          e.preventDefault();
          last.focus();
        }
      } else if (!active || active === last || !containerRef.current?.contains(active)) {
        e.preventDefault();
        first.focus();
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener("keydown", onKeyDown);
      const idx = activeTrapStack.lastIndexOf(trapId);
      if (idx !== -1) activeTrapStack.splice(idx, 1);
      if (activeTrapStack.length === 0) {
        document.body.style.overflow = savedBodyOverflow ?? "";
        savedBodyOverflow = null;
      }
      if (prevFocused?.isConnected) {
        prevFocused.focus();
      }
    };
  }, [open, containerRef, initialFocusRef]);
}

/**
 * Accessible empty state with clear next-step guidance.
 */
export function EmptyState({
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
  className,
}: {
  icon: React.ComponentType<{ className?: string }>;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}) {
  return (
    <div className={cn("flex flex-col items-center justify-center px-6 py-12 text-center", className)}>
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-slate-100 text-slate-600">
        <Icon className="h-6 w-6" aria-hidden="true" />
      </div>
      <h3 className="mt-3 text-base font-semibold text-slate-900">{title}</h3>
      <p className="mt-1 max-w-md text-sm text-slate-600">{description}</p>
      {actionLabel && onAction && (
        <Button type="button" onClick={onAction} className="mt-4">
          {actionLabel}
        </Button>
      )}
    </div>
  );
}

/**
 * Accessible in-page confirmation dialog (replaces native window.confirm).
 * Supports Escape close, backdrop cancel, and clear consequence copy.
 */
export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = "Confirm",
  cancelLabel = "Cancel",
  destructive = false,
  busy = false,
  onConfirm,
  onCancel,
  children,
}: {
  open: boolean;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  destructive?: boolean;
  busy?: boolean;
  onConfirm: () => void | Promise<void>;
  onCancel: () => void;
  children?: React.ReactNode;
}) {
  const titleId = useId();
  const descId = useId();
  const dialogRef = useRef<HTMLDivElement>(null);
  useFocusTrap(open, dialogRef, onCancel, undefined, !busy);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]"
      role="alertdialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={descId}
      onClick={() => {
        if (!busy) onCancel();
      }}
    >
      <div
        ref={dialogRef}
        className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start gap-3">
          <div
            className={cn(
              "flex h-10 w-10 shrink-0 items-center justify-center rounded-full",
              destructive ? "bg-red-100 text-red-700" : "bg-amber-100 text-amber-800",
            )}
          >
            <AlertCircle className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 id={titleId} className="text-base font-semibold text-slate-900">
              {title}
            </h2>
            <p id={descId} className="mt-1.5 text-sm leading-relaxed text-slate-600">
              {description}
            </p>
            {children && <div className="mt-3">{children}</div>}
          </div>
        </div>
        <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>
            {cancelLabel}
          </Button>
          <Button
            type="button"
            variant={destructive ? "destructive" : "default"}
            disabled={busy}
            onClick={() => void onConfirm()}
          >
            {busy ? "Please wait..." : confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * Search input with clear button and screen-reader label.
 */
export function SearchInput({
  value,
  onChange,
  placeholder = "Search...",
  label = "Search",
  className,
}: {
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
  label?: string;
  className?: string;
}) {
  return (
    <div className={cn("relative flex-1 min-w-[200px]", className)}>
      <Search
        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
        aria-hidden="true"
      />
      <Input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        aria-label={label}
        className="pl-9 pr-9"
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          aria-label="Clear search"
          className="absolute right-1 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-900"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

/**
 * Calm contextual explanation strip answering "What does this do / what happens next?"
 */
export function InlineHint({
  children,
  tone = "info",
  className,
}: {
  children: React.ReactNode;
  tone?: "info" | "warning";
  className?: string;
}) {
  return (
    <div
      className={cn(
        "flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm leading-relaxed",
        tone === "warning"
          ? "border-amber-200 bg-amber-50 text-amber-900"
          : "border-teal-200 bg-teal-50/70 text-teal-950",
        className,
      )}
    >
      <Info
        className={cn(
          "mt-0.5 h-4 w-4 shrink-0",
          tone === "warning" ? "text-amber-700" : "text-teal-700",
        )}
        aria-hidden="true"
      />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

/**
 * Accessible click/tap helper tooltip for unfamiliar terms (works on mobile & keyboard).
 */
export function HelpTip({ label, text }: { label: string; text: string }) {
  const [open, setOpen] = useState(false);
  const tipId = useId();
  return (
    <span className="relative inline-flex items-center">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        onBlur={() => setOpen(false)}
        onKeyDown={(e) => {
          if (e.key === "Escape") setOpen(false);
        }}
        aria-label={`Explain ${label}`}
        aria-expanded={open}
        aria-describedby={open ? tipId : undefined}
        className="inline-flex h-7 w-7 items-center justify-center rounded-full text-slate-500 hover:bg-slate-200 hover:text-slate-800 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--obaf-primary)]"
      >
        <HelpCircle className="h-4 w-4" aria-hidden="true" />
      </button>
      {open && (
        <span
          id={tipId}
          role="tooltip"
          className="fixed bottom-4 left-4 right-4 z-50 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-normal leading-relaxed text-white shadow-lg sm:absolute sm:bottom-full sm:left-1/2 sm:right-auto sm:mb-2 sm:w-56 sm:-translate-x-1/2"
        >
          {text}
        </span>
      )}
    </span>
  );
}

/**
 * Mobile-scrollable accessible horizontal tab strip (roving tabindex + arrow/Home/End focus move).
 */
export function TabBar<T extends string>({
  tabs,
  active,
  onChange,
  ariaLabel,
}: {
  tabs: Array<{
    key: T;
    label: string;
    icon?: React.ComponentType<{ className?: string }>;
    badge?: number | string;
  }>;
  active: T;
  onChange: (key: T) => void;
  ariaLabel: string;
}) {
  const btnRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const focusAndChange = (nextIdx: number) => {
    const nextTab = tabs[nextIdx];
    if (!nextTab) return;
    onChange(nextTab.key);
    btnRefs.current[nextIdx]?.focus();
  };

  return (
    <div
      role="tablist"
      aria-label={ariaLabel}
      className="flex gap-1.5 overflow-x-auto pb-1 [scrollbar-width:thin]"
    >
      {tabs.map((tab, idx) => {
        const Icon = tab.icon;
        const selected = tab.key === active;
        return (
          <button
            key={tab.key}
            ref={(el) => {
              btnRefs.current[idx] = el;
            }}
            type="button"
            role="tab"
            aria-selected={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab.key)}
            onKeyDown={(e) => {
              if (e.key === "ArrowRight") {
                e.preventDefault();
                focusAndChange((idx + 1) % tabs.length);
              } else if (e.key === "ArrowLeft") {
                e.preventDefault();
                focusAndChange((idx - 1 + tabs.length) % tabs.length);
              } else if (e.key === "Home") {
                e.preventDefault();
                focusAndChange(0);
              } else if (e.key === "End") {
                e.preventDefault();
                focusAndChange(tabs.length - 1);
              }
            }}
            className={cn(
              "inline-flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg border px-3.5 py-2 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--obaf-primary)] sm:min-h-10 cursor-pointer",
              selected
                ? "border-[var(--obaf-primary)] bg-[var(--obaf-primary)] text-[var(--obaf-primary-foreground)] shadow-xs"
                : "border-slate-300 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-900",
            )}
          >
            {Icon && <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />}
            <span>{tab.label}</span>
            {tab.badge !== undefined && tab.badge !== 0 && (
              <span
                className={cn(
                  "rounded-full px-1.5 py-0.5 text-[11px] font-semibold leading-none",
                  selected ? "bg-white/25 text-current" : "bg-slate-100 text-slate-700",
                )}
              >
                {tab.badge}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
