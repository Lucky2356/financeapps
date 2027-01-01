"use client";

import { useId, type ReactNode } from "react";

export function ChartImage({
  description,
  children,
  ...props
}: {
  className: string;
  "aria-label": string;
  description?: string;
  children: ReactNode;
}) {
  const id = useId();
  return (
    <>
      <div {...props} role="img" aria-describedby={description ? id : undefined}>
        {children}
      </div>
      {description ? <span id={id} hidden>{description}</span> : null}
    </>
  );
}
