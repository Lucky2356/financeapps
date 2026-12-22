import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex max-w-full items-center justify-center gap-2 whitespace-normal [overflow-wrap:anywhere] leading-tight rounded-xl text-sm font-medium transition-[color,background-color,border-color,transform,box-shadow] duration-200 motion-safe:active:scale-[0.96] motion-safe:hover:-translate-y-px focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0",
  {
    variants: {
      variant: {
        default: "bg-primary text-primary-foreground hover:bg-primary/90 active:bg-primary/85",
        destructive:
          "bg-destructive/5 text-destructive hover:bg-destructive/12 active:bg-destructive/20",
        outline: "border border-border hover:bg-foreground/[0.07] active:bg-foreground/[0.14]",
        secondary: "bg-secondary text-secondary-foreground hover:bg-secondary/75 active:bg-muted",
        ghost: "text-primary hover:bg-primary/10 active:bg-primary/[0.18]",
        link: "text-primary underline-offset-4 hover:underline",
        accent: "bg-primary text-primary-foreground shadow-soft hover:brightness-110"
      },
      size: {
        default: "min-h-10 px-4 py-2",
        sm: "min-h-9 px-3 py-1",
        lg: "min-h-11 px-6 py-2",
        icon: "h-9 w-9"
      }
    },
    defaultVariants: {
      variant: "default",
      size: "default"
    }
  }
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({ className, variant, size, asChild = false, ...props }, ref) => {
    const Comp = asChild ? Slot : "button";
    return (
      <Comp className={cn(buttonVariants({ variant, size, className }))} ref={ref} {...props} />
    );
  }
);
Button.displayName = "Button";

export { Button, buttonVariants };
