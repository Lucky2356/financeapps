import type { LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

export function EmptyState({
  icon: Icon,
  title,
  description,
  action
}: {
  icon: LucideIcon;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col items-center justify-center rounded-2xl bg-card px-[var(--density-card)] py-6 sm:py-8 [overflow-wrap:anywhere] text-center">
      <div className="text-muted-foreground">
        <Icon aria-hidden className="size-8" strokeWidth={1.5} />
      </div>
      <h3 className="relative mt-4 text-base font-semibold">{title}</h3>
      <p className="relative mt-2 max-w-md text-sm text-muted-foreground">{description}</p>
      {action ? <div className="mt-4 max-w-full">{action}</div> : null}
    </div>
  );
}
