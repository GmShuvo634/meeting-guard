import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";
import { cn } from "@/lib/utils";

const alertVariants = cva("relative w-full rounded-lg border px-4 py-3 text-sm", {
  variants: {
    variant: {
      default: "bg-card text-foreground",
      destructive: "border-[#f0c4bf] bg-[#fbe4e1] text-[#97201a]",
      warning: "border-[#ecd49a] bg-[#fbefd2] text-[#7a5200]",
      success: "border-[#b9dfd2] bg-[#dff1ea] text-[#0b5a49]",
    },
  },
  defaultVariants: { variant: "default" },
});

const Alert = ({ className, variant, ...props }: React.HTMLAttributes<HTMLDivElement> & VariantProps<typeof alertVariants>) => (
  <div role="alert" className={cn(alertVariants({ variant }), className)} {...props} />
);
export { Alert };
