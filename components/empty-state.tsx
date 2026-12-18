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
    <div className="flex flex-col items-center justify-center rounded-2xl bg-card px-5 py-8 text-center">
      <div className="text-muted-foreground">
        <Icon className="size-8" strokeWidth={1.5} />
      </div>
      <h3 className="relative mt-4 text-base font-semibold">{title}</h3>
      <p className="relative mt-2 max-w-md text-sm text-muted-foreground">{description}</p>
      {action ? <div className="relative mt-5">{action}</div> : null}
    </div>
  );
}
