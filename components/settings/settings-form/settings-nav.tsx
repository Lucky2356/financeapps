"use client";

import { ChevronRight, Search } from "lucide-react";

import type { Section } from "@/components/settings/settings-form/model";
import { Input } from "@/components/ui/input";
import { useI18n } from "@/lib/i18n/context";
import { cn } from "@/lib/utils";

/** Поиск по разделам — над оглавлением и, на телефоне, над найденным. */
export function SettingsSearch({
  query,
  onQueryChange
}: {
  query: string;
  onQueryChange: (query: string) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
      <Input
        type="search"
        value={query}
        onChange={(e) => onQueryChange(e.target.value)}
        placeholder={t("set.search")}
        className="pl-9"
        aria-label={t("set.search")}
      />
    </div>
  );
}

/**
 * Оглавление. На компьютере — всегда слева; на телефоне — это и есть
 * первый экран настроек, как в настройках самого телефона: разделы с
 * пояснением «что внутри», раздел открывается касанием.
 */
export function SettingsNav({
  sections,
  currentId,
  summary,
  hidden,
  trimmedQuery,
  search,
  onOpen
}: {
  sections: Section[];
  currentId: string;
  summary: string;
  /** Открыт раздел или идёт поиск: на телефоне оглавление уступает место. */
  hidden: boolean;
  trimmedQuery: string;
  search: React.ReactNode;
  onOpen: (id: string) => void;
}) {
  const { t } = useI18n();
  const groups = trimmedQuery ? [sections] : [
    sections.filter(s => ["general", "finance", "ai"].includes(s.id)),
    sections.filter(s => !["general", "finance", "ai", "about"].includes(s.id)),
    sections.filter(s => s.id === "about")
  ];
  return (
    <aside className={cn("space-y-3 lg:sticky lg:top-6", hidden ? "hidden lg:block" : "")}>
      {search}
      <nav
        aria-label={t("set.sections")}
        data-testid="settings-nav"
        className="space-y-3 lg:space-y-2"
      >
        {sections.length === 0 && (
          <p role="status" className="px-2 py-4 text-sm text-muted-foreground">
            {t("set.nothingFound", { query: trimmedQuery })}
          </p>
        )}
        {groups.map((group) => group.length ? (
          <ul key={group[0].id} className="overflow-hidden rounded-2xl bg-card lg:rounded-none lg:bg-transparent lg:space-y-1">
            {group.map(section => {
              const Icon = section.icon;
              const active = section.id === currentId;
              return (
                <li key={section.id} className="group">
                  <button
                    type="button"
                    onClick={() => onOpen(section.id)}
                    aria-current={active && !trimmedQuery ? "page" : undefined}
                    className={cn(
                      "flex min-h-12 w-full items-center gap-3 pl-4 text-left transition-colors lg:min-h-11 lg:rounded-lg lg:px-3",
                      "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring",
                      active ? "lg:bg-primary/10 lg:text-primary" : "lg:hover:bg-muted"
                    )}
                  >
                    <Icon aria-hidden strokeWidth={1.8} className={cn("size-5 shrink-0 text-primary lg:size-[18px]", !active && "lg:text-muted-foreground")} />
                    <span className="flex min-w-0 flex-1 items-center gap-2 border-b border-border/60 py-3 pr-3 group-last:border-0 lg:border-0 lg:py-2 lg:pr-0">
                      <span className="min-w-0 flex-1">
                        <span className="block text-[15px] font-medium lg:text-sm">{section.label}</span>
                        <span className={cn("mt-0.5 block text-xs text-muted-foreground", !trimmedQuery && "lg:hidden")}>
                          {trimmedQuery && section.keywords.toLowerCase().includes(trimmedQuery) ? section.keywords.split(/[,; ]+/).filter(word => word.toLowerCase().includes(trimmedQuery)).slice(0, 3).join(" · ") : section.id === "general" ? summary : section.summary}
                        </span>
                      </span>
                      <ChevronRight aria-hidden className="size-4 shrink-0 text-muted-foreground lg:hidden" />
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : null)}
      </nav>
    </aside>
  );
}
