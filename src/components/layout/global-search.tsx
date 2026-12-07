"use client";

import * as React from "react";
import { useRouter } from "next/navigation";
import { Search, Users, BookOpen, Megaphone, Calendar, CheckSquare, FileText, Loader2 } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import type { GlobalSearchResult } from "@/types/database";

const ICON_MAP = {
  student: Users,
  module: BookOpen,
  announcement: Megaphone,
  event: Calendar,
  task: CheckSquare,
  document: FileText,
};

export function GlobalSearchDialog({ appName = "BatchSphere" }: { appName?: string }) {
  const router = useRouter();
  const [open, setOpen] = React.useState(false);
  const [query, setQuery] = React.useState("");
  const [filter, setFilter] = React.useState<string>("all");
  const [results, setResults] = React.useState<GlobalSearchResult[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [searchError, setSearchError] = React.useState<string | null>(null);
  const [selectedIndex, setSelectedIndex] = React.useState(0);

  React.useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((prev) => !prev);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  React.useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (trimmed.length < 2) {
      setResults([]);
      setSearchError(null);
      return;
    }

    const controller = new AbortController();
    const timer = setTimeout(async () => {
      setLoading(true);
      setSearchError(null);
      try {
        const res = await fetch(
          `/api/search?q=${encodeURIComponent(trimmed)}&type=${encodeURIComponent(filter)}`,
          { signal: controller.signal }
        );
        if (!res.ok) {
          setResults([]);
          setSearchError("Unable to complete search right now. Please try again.");
          return;
        }
        const data = (await res.json()) as { results?: GlobalSearchResult[] };
        setResults(data.results ?? []);
        setSelectedIndex(0);
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
        setResults([]);
        setSearchError("Network error while searching. Please try again.");
      } finally {
        setLoading(false);
      }
    }, 220);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, filter, open]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setSelectedIndex((i) => Math.min(i + 1, Math.max(0, results.length - 1)));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setSelectedIndex((i) => Math.max(i - 1, 0));
    } else if (e.key === "Enter" && results[selectedIndex]) {
      e.preventDefault();
      setOpen(false);
      router.push(results[selectedIndex].url_path);
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open global search"
        className="flex h-9 w-full max-w-xs items-center justify-between rounded-md border border-border/70 bg-background/50 px-3 text-sm text-muted-foreground transition-colors hover:border-aurora-violet/40 hover:bg-accent/60 hover:text-foreground aurora-ring"
      >
        <span className="flex items-center gap-2">
          <Search className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Search batch...</span>
        </span>
        <kbd className="pointer-events-none hidden rounded border bg-background px-1.5 py-0.5 font-mono text-[10px] font-medium text-muted-foreground sm:inline-block">
          Ctrl+K
        </kbd>
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="glass-elevated max-w-xl gap-0 overflow-hidden border p-0 shadow-elevated">
          <DialogTitle className="sr-only">Search {appName}</DialogTitle>
          <div className="flex items-center border-b px-3">
            <Search className="mr-2 h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
            <input
              autoFocus
              aria-label="Search students, registration numbers, modules, events"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={handleKeyDown}
              placeholder="Search students, registration numbers, modules, events..."
              className="flex h-12 w-full bg-transparent pr-8 text-sm outline-none placeholder:text-muted-foreground"
            />
            {loading && <Loader2 className="mr-6 h-4 w-4 animate-spin text-muted-foreground" aria-hidden="true" />}
          </div>

          <div
            role="group"
            aria-label="Filter search results by type"
            className="flex gap-1.5 overflow-x-auto border-b bg-muted/30 px-3 py-2 text-xs"
          >
            {["all", "student", "module", "announcement", "event", "task", "document"].map(
              (type) => (
                <button
                  key={type}
                  type="button"
                  aria-pressed={filter === type}
                  onClick={() => setFilter(type)}
                  className={`rounded-md px-2.5 py-1 capitalize transition-colors aurora-ring ${
                    filter === type
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-muted"
                  }`}
                >
                  {type === "all" ? "All" : `${type}s`}
                </button>
              )
            )}
          </div>

          <div className="max-h-80 overflow-y-auto p-2">
            {query.trim().length < 2 ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                Type at least 2 characters to search across {appName}.
              </p>
            ) : searchError ? (
              <p role="alert" className="py-8 text-center text-xs text-destructive">
                {searchError}
              </p>
            ) : results.length === 0 && !loading ? (
              <p className="py-8 text-center text-xs text-muted-foreground">
                No matching records found.
              </p>
            ) : (
              <div role="listbox" aria-label="Search results" className="space-y-1">
                {results.map((item, idx) => {
                  const Icon = ICON_MAP[item.entity_type] ?? FileText;
                  return (
                    <button
                      key={`${item.entity_type}-${item.entity_id}`}
                      type="button"
                      role="option"
                      aria-selected={idx === selectedIndex}
                      onClick={() => {
                        setOpen(false);
                        router.push(item.url_path);
                      }}
                      className={`flex w-full items-center justify-between rounded-md px-3 py-2 text-left text-sm transition-colors aurora-ring ${
                        idx === selectedIndex ? "bg-accent" : "hover:bg-accent/50"
                      }`}
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                        <div className="min-w-0">
                          <p className="truncate font-medium">{item.title}</p>
                          <p className="truncate text-xs text-muted-foreground">
                            {item.subtitle}
                          </p>
                        </div>
                      </div>
                      <Badge variant="secondary" className="ml-2 shrink-0 capitalize">
                        {item.entity_type}
                      </Badge>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
