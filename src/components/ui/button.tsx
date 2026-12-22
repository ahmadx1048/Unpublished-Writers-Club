import * as React from "react";
import { cn } from "@/lib/utils";

type ButtonVariant = "default" | "secondary" | "outline" | "ghost" | "destructive";
type ButtonSize = "default" | "sm" | "lg";

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  default:
    "bg-neutral-100 text-neutral-950 hover:bg-neutral-200 disabled:bg-neutral-700 disabled:text-neutral-400",
  secondary:
    "bg-neutral-800 text-neutral-100 hover:bg-neutral-700",
  outline:
    "border border-neutral-700 bg-transparent text-neutral-100 hover:bg-neutral-900",
  ghost:
    "text-neutral-300 hover:bg-neutral-900 hover:text-neutral-100",
  destructive:
    "bg-red-900/80 text-red-100 border border-red-700/60 hover:bg-red-900",
};

const SIZE_CLASSES: Record<ButtonSize, string> = {
  default: "h-9 px-4 py-2 text-sm",
  sm: "h-8 px-3 text-xs",
  lg: "h-10 px-6 text-sm",
};

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  size?: ButtonSize;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant = "default", size = "default", ...props }, ref) => (
    <button
      ref={ref}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-md font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-400 disabled:pointer-events-none disabled:opacity-50",
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className,
      )}
      {...props}
    />
  ),
);
Button.displayName = "Button";
