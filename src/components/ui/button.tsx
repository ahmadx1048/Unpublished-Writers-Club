import * as React from "react";
import { cn } from "@/lib/utils";

type ButtonVariant = "default" | "secondary" | "outline" | "ghost" | "destructive";
type ButtonSize = "default" | "sm" | "lg";

const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  default:
    "bg-primary text-primary-foreground shadow-sm hover:-translate-y-[0.5px] hover:bg-primary/90 hover:shadow-md active:translate-y-[1px] active:shadow-none",
  secondary:
    "bg-secondary text-secondary-foreground shadow-xs hover:-translate-y-[0.5px] hover:bg-secondary/80 hover:shadow-sm active:translate-y-[1px] active:shadow-none",
  outline:
    "border border-border bg-transparent text-foreground shadow-xs hover:bg-accent hover:text-accent-foreground active:translate-y-[1px] active:shadow-none",
  ghost:
    "text-muted-foreground hover:bg-accent hover:text-accent-foreground active:translate-y-[1px]",
  destructive:
    "bg-destructive text-destructive-foreground shadow-sm hover:-translate-y-[0.5px] hover:bg-destructive/90 hover:shadow-md active:translate-y-[1px] active:shadow-none",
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
        "inline-flex items-center justify-center gap-2 rounded-md font-medium transition-all duration-150 ease-out active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 cursor-pointer select-none",
        VARIANT_CLASSES[variant],
        SIZE_CLASSES[size],
        className,
      )}
      {...props}
    />
  ),
);
Button.displayName = "Button";
