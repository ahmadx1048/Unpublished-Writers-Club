import * as React from "react";
import { cn } from "@/lib/utils";

type BadgeVariant = "default" | "secondary" | "outline" | "success" | "warning" | "destructive";

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  default: "bg-neutral-100 text-neutral-950",
  secondary: "bg-neutral-800 text-neutral-200",
  outline: "border border-neutral-700 text-neutral-300",
  success: "border border-emerald-700/60 bg-emerald-950/60 text-emerald-200",
  warning: "border border-amber-700/60 bg-amber-950/60 text-amber-200",
  destructive: "border border-red-700/60 bg-red-950/60 text-red-200",
};

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
}

export function Badge({
  className,
  variant = "secondary",
  ...props
}: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium",
        VARIANT_CLASSES[variant],
        className,
      )}
      {...props}
    />
  );
}
