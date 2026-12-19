"use client";

import { usePathname } from "next/navigation";
import { useEffect } from "react";
import { toast } from "sonner";

import { useI18n } from "@/lib/i18n/context";

// A missing screen chunk must not strand the user. Reopening the document
// can require unlocking again, so only do that on an explicit second action.
export function NavigationRecovery() {
  const { t } = useI18n();
  const pathname = usePathname();

  useEffect(() => {
    let timer: number | undefined;
    let message: string | number | undefined;

    function clear() {
      window.clearTimeout(timer);
      if (message !== undefined) toast.dismiss(message);
      message = undefined;
    }

    function watch(event: MouseEvent) {
      if (event.button !== 0 || event.ctrlKey || event.shiftKey || event.metaKey || event.altKey)
        return;
      const link =
        event.target instanceof Element
          ? event.target.closest<HTMLAnchorElement>(
              "nav a[href], header a[href], [data-surface] a[href]"
            )
          : null;
      if (!link) return;
      clear();
      if (link.target || link.origin !== location.origin || link.pathname === pathname) return;
      const target = link.href;
      const start = location.href;
      const stalled = () =>
        location.href === start &&
        link.isConnected &&
        !document.querySelector('[role="dialog"][data-state="open"]');
      timer = window.setTimeout(() => {
        if (!stalled()) return;
        message = toast.warning(t("nav.stalled"), {
          duration: 12000,
          action: {
            label: t("nav.reopen"),
            onClick: () => {
              if (stalled()) location.assign(target);
            }
          }
        });
      }, 3500);
    }

    document.addEventListener("click", watch, true);
    return () => {
      clear();
      document.removeEventListener("click", watch, true);
    };
  }, [pathname, t]);

  return null;
}
