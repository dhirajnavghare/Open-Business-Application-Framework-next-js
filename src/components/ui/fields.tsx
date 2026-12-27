import * as React from "react";
import { cn } from "@/lib/utils";

export const Input = React.forwardRef<HTMLInputElement, React.InputHTMLAttributes<HTMLInputElement>>(
  ({ className, type, ...props }, ref) => (
    <input
      ref={ref}
      type={type}
      className={cn(
        "flex h-11 sm:h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 shadow-xs transition-colors placeholder:text-slate-500 focus-visible:border-[var(--obaf-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--obaf-primary)]/25 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500",
        className,
      )}
      {...props}
    />
  ),
);
Input.displayName = "Input";

export const Textarea = React.forwardRef<
  HTMLTextAreaElement,
  React.TextareaHTMLAttributes<HTMLTextAreaElement>
>(({ className, ...props }, ref) => (
  <textarea
    ref={ref}
    className={cn(
      "flex min-h-[88px] w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 shadow-xs placeholder:text-slate-500 focus-visible:border-[var(--obaf-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--obaf-primary)]/25 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500",
      className,
    )}
    {...props}
  />
));
Textarea.displayName = "Textarea";

export const Label = React.forwardRef<HTMLLabelElement, React.LabelHTMLAttributes<HTMLLabelElement>>(
  ({ className, ...props }, ref) => (
    <label
      ref={ref}
      className={cn("inline-flex items-center gap-1 text-[13px] font-medium text-slate-800 leading-snug", className)}
      {...props}
    />
  ),
);
Label.displayName = "Label";

export const Select = React.forwardRef<
  HTMLSelectElement,
  React.SelectHTMLAttributes<HTMLSelectElement>
>(({ className, ...props }, ref) => (
  <select
    ref={ref}
    className={cn(
      "flex h-11 sm:h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-base sm:text-sm text-slate-900 shadow-xs focus-visible:border-[var(--obaf-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--obaf-primary)]/25 disabled:cursor-not-allowed disabled:bg-slate-100 disabled:text-slate-500",
      className,
    )}
    {...props}
  />
));
Select.displayName = "Select";
