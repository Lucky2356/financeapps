import Link from "next/link";
import type { ReactNode } from "react";

import { cn } from "@/lib/utils";

// A list block: title on the left, an optional "see everything" link on the
// right, content below. The design's third element, used on every screen so
// lists read the same everywhere.
export function SectionCard({
  title,
  action,
  actionHref,
  children,
  className
}: {
  title: string;
  /** Label for the right-hand link; requires `actionHref`. */
  action?: string;
  actionHref?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={cn("rounded-2xl bg-card p-4 sm:p-5", className)}>
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="min-w-0 text-base leading-tight [overflow-wrap:anywhere] font-semibold">{title}</h2>
        {action && actionHref ? (
          <Link
            href={actionHref}
            className="hit-area shrink-0 text-sm font-medium text-primary transition-opacity hover:opacity-80"
          >
            {action}
          </Link>
        ) : null}
      </div>
      {children}
    </section>
  );
}
