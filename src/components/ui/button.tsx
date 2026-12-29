import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--obaf-primary)] focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 active:scale-[0.99] cursor-pointer",
  {
    variants: {
      variant: {
        default:
          "bg-[var(--obaf-primary)] text-[var(--obaf-primary-foreground)] shadow-sm hover:opacity-92",
        secondary:
          "bg-slate-100 text-slate-900 hover:bg-slate-200 border border-slate-300/80",
        outline:
          "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50 hover:border-slate-400",
        ghost: "hover:bg-slate-100 text-slate-700 hover:text-slate-900",
        destructive:
          "bg-red-600 text-white shadow-sm hover:bg-red-700",
        accent:
          "bg-[var(--obaf-accent)] text-[var(--obaf-accent-foreground)] shadow-sm hover:opacity-92",
      },
      size: {
        default: "h-11 sm:h-10 px-4 py-2",
        sm: "h-11 sm:h-8 rounded-md px-3 text-xs",
        lg: "h-12 sm:h-11 rounded-lg px-6 text-base sm:text-sm font-semibold",
        icon: "h-11 w-11 sm:h-9 sm:w-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>,
    VariantProps<typeof buttonVariants> {}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, ...props }, ref) => (
    <button
      ref={ref}
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  ),
);
Button.displayName = "Button";
