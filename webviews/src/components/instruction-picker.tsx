import * as React from "react";
import { AnimatePresence, motion } from "motion/react";
import { Command, CornerDownLeft, Search } from "lucide-react";
import {
  type InstructionCatalogItem,
  searchInstructionCatalog,
  instructionCatalog,
  aoiToCatalogItem,
  groupByCategory,
  getCategoryOrder,
  instructionItemFromSource,
  sortInstructionCategoriesForQuery,
} from "../instruction-catalog";
import { getInstructionIcon } from "../instruction-renderers/instruction-icons";
import type { AoiNode } from "../types";
import { cn } from "@/lib/utils";
import { Badge } from "./ui/badge";
import { Button } from "./ui/button";
import { Input } from "./ui/input";

const MAX_MOTION = { duration: 0.16, ease: [0.22, 1, 0.36, 1] } as const;
const QUICK_MOTION = { duration: 0.11, ease: "easeOut" } as const;
const STAGGER = 0.01;
const PICKER_WIDTH = 520;
const PICKER_HEIGHT = 500;

const MotionButton = motion.create(Button);
const MotionFilterButton = motion.create(Button);

export interface PickerState {
  x: number;
  y: number;
}

export interface InstructionPickerProps {
  state: PickerState;
  aois?: AoiNode[];
  message?: string;
  onClose(): void;
  onSelect(item: InstructionCatalogItem): void;
}

export function InstructionPicker({
  state,
  aois,
  message,
  onClose,
  onSelect,
}: InstructionPickerProps): React.ReactElement {
  const popoverRef = React.useRef<HTMLDivElement>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const resultsViewportRef = React.useRef<HTMLDivElement>(null);
  const itemRefs = React.useRef<Map<string, HTMLButtonElement>>(new Map());
  const [query, setQuery] = React.useState("");
  const [activeId, setActiveId] = React.useState<string | null>(null);
  const [selectedCategory, setSelectedCategory] = React.useState<string | null>(null);

  const catalogItems = React.useMemo(() => {
    const base = [...instructionCatalog];
    if (aois && aois.length > 0) base.push(...aois.map(aoiToCatalogItem));
    return base;
  }, [aois]);

  const results = React.useMemo(
    () => searchInstructionCatalog(query, catalogItems),
    [query, catalogItems],
  );
  const sourceItem = React.useMemo(
    () => instructionItemFromSource(query, catalogItems),
    [query, catalogItems],
  );
  const sourceItemId = sourceItem ? "__source__" : null;
  const filteredResults = React.useMemo(
    () =>
      selectedCategory ? results.filter((item) => item.category === selectedCategory) : results,
    [results, selectedCategory],
  );
  const grouped = React.useMemo(() => groupByCategory(filteredResults), [filteredResults]);
  const orderedCategories = React.useMemo(
    () => sortInstructionCategoriesForQuery(Object.keys(grouped), filteredResults, query),
    [filteredResults, grouped, query],
  );
  const categoryCounts = React.useMemo(() => {
    const counts: Record<string, number> = {};
    for (const item of results) counts[item.category] = (counts[item.category] ?? 0) + 1;
    return counts;
  }, [results]);
  const flatIds = React.useMemo(
    () => [
      ...(sourceItemId ? [sourceItemId] : []),
      ...orderedCategories.flatMap((cat) => grouped[cat]!.map((item) => item.mnemonic)),
    ],
    [orderedCategories, grouped, sourceItemId],
  );
  const allCategories = React.useMemo(() => {
    const cats = new Set(catalogItems.map((i) => i.category));
    return Array.from(cats).sort((a, b) => getCategoryOrder(a) - getCategoryOrder(b));
  }, [catalogItems]);
  const filterCategories = React.useMemo(
    () =>
      [...allCategories].sort((a, b) => {
        const aHasMatches = (categoryCounts[a] ?? 0) > 0;
        const bHasMatches = (categoryCounts[b] ?? 0) > 0;
        if (aHasMatches !== bHasMatches) return aHasMatches ? -1 : 1;
        return getCategoryOrder(a) - getCategoryOrder(b);
      }),
    [allCategories, categoryCounts],
  );
  const navigableCategories = React.useMemo(
    () => filterCategories.filter((category) => categoryCounts[category]),
    [filterCategories, categoryCounts],
  );

  const hasCustom = query.trim().length > 0 && results.length === 0 && !sourceItem;
  const customMnemonic = query
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_]/g, "");

  React.useEffect(() => inputRef.current?.focus(), []);

  React.useEffect(() => {
    if (selectedCategory && !categoryCounts[selectedCategory]) setSelectedCategory(null);
  }, [categoryCounts, selectedCategory]);

  React.useEffect(() => {
    setActiveId(sourceItemId ?? (hasCustom ? "__custom__" : (flatIds[0] ?? null)));
  }, [query, selectedCategory, flatIds.length, hasCustom, sourceItemId]);

  React.useEffect(() => {
    if (!activeId) return;
    const item = itemRefs.current.get(activeId);
    const viewport = resultsViewportRef.current;
    if (!item || !viewport) return;

    const itemRect = item.getBoundingClientRect();
    const viewportRect = viewport.getBoundingClientRect();
    const stickyHeader =
      viewport.querySelector<HTMLElement>(".instruction-picker-category-header");
    const stickyOffset = stickyHeader ? stickyHeader.getBoundingClientRect().height : 0;
    const itemTop = itemRect.top - viewportRect.top + viewport.scrollTop;
    const itemBottom = itemRect.bottom - viewportRect.top + viewport.scrollTop;
    const visibleTop = viewport.scrollTop + stickyOffset;
    const visibleBottom = viewport.scrollTop + viewport.clientHeight;

    if (itemTop < visibleTop) {
      viewport.scrollTo({ top: Math.max(0, itemTop - stickyOffset), behavior: "smooth" });
    } else if (itemBottom > visibleBottom) {
      viewport.scrollTo({ top: itemBottom - viewport.clientHeight, behavior: "smooth" });
    }
  }, [activeId]);

  React.useEffect(() => {
    function onPointerDown(event: PointerEvent): void {
      const target = event.target;
      if (target instanceof Node && popoverRef.current?.contains(target)) return;
      onClose();
    }
    window.addEventListener("pointerdown", onPointerDown, { capture: true });
    return () => window.removeEventListener("pointerdown", onPointerDown, { capture: true });
  }, [onClose]);

  const position = React.useMemo(() => {
    const width = Math.min(PICKER_WIDTH, window.innerWidth - 16);
    const height = Math.min(PICKER_HEIGHT, window.innerHeight - 16);
    const preferRight = state.x + width + 16 <= window.innerWidth;
    let left = preferRight ? state.x + 14 : state.x - width - 14;
    let top = state.y - 20;
    left = Math.max(8, Math.min(left, window.innerWidth - width - 8));
    top = Math.max(8, Math.min(top, window.innerHeight - height - 8));
    return { left, top, width, height };
  }, [state.x, state.y]);

  function activateNext(): void {
    if (flatIds.length === 0) return;
    const idx = activeId ? flatIds.indexOf(activeId) : -1;
    const next = flatIds[Math.min(flatIds.length - 1, Math.max(0, idx + 1))];
    if (next) setActiveId(next);
  }

  function activatePrevious(): void {
    if (flatIds.length === 0) return;
    const idx = activeId ? flatIds.indexOf(activeId) : 0;
    const prev = flatIds[Math.max(0, idx - 1)];
    if (prev) setActiveId(prev);
  }

  function activateNextCategory(): void {
    if (navigableCategories.length === 0) return;
    if (!selectedCategory) return setSelectedCategory(navigableCategories[0]!);
    const index = navigableCategories.indexOf(selectedCategory);
    const next = navigableCategories[(Math.max(index, -1) + 1) % navigableCategories.length];
    if (next) setSelectedCategory(next);
  }

  function activatePreviousCategory(): void {
    if (navigableCategories.length === 0) return;
    if (!selectedCategory)
      return setSelectedCategory(navigableCategories[navigableCategories.length - 1]!);
    const index = navigableCategories.indexOf(selectedCategory);
    const prev =
      navigableCategories[
        (Math.max(index, 0) - 1 + navigableCategories.length) % navigableCategories.length
      ];
    if (prev) setSelectedCategory(prev);
  }

  function customItem(): InstructionCatalogItem {
    return {
      mnemonic: customMnemonic,
      title: customMnemonic,
      description: "Create custom instruction.",
      keywords: ["custom"],
      operands: ["Arg1"],
      category: "Other",
      kind: "custom",
    };
  }

  function selectActive(): void {
    if (sourceItem && activeId === sourceItemId) return onSelect(sourceItem);
    if (hasCustom && customMnemonic) return onSelect(customItem());
    const item = filteredResults.find((r) => r.mnemonic === activeId);
    if (item) onSelect(item);
  }

  return (
    <motion.div
      ref={popoverRef}
      className="fixed z-[80] flex overflow-hidden rounded-xl border border-border bg-background text-foreground shadow-2xl ring-1 ring-ring/15"
      style={{
        left: position.left,
        top: position.top,
        width: position.width,
        height: position.height,
      }}
      initial={{ opacity: 0, y: -8, scale: 0.97 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, y: -4, scale: 0.985 }}
      transition={MAX_MOTION}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        } else if (event.key === "ArrowDown") {
          event.preventDefault();
          activateNext();
        } else if (event.key === "ArrowUp") {
          event.preventDefault();
          activatePrevious();
        } else if (event.key === "Tab" && event.shiftKey) {
          event.preventDefault();
          activatePreviousCategory();
        } else if (event.key === "Tab") {
          event.preventDefault();
          activateNextCategory();
        } else if (event.key === "Enter") {
          event.preventDefault();
          selectActive();
        } else if (event.key === "Home") {
          event.preventDefault();
          setActiveId(flatIds[0] ?? null);
        } else if (event.key === "End") {
          event.preventDefault();
          setActiveId(flatIds[flatIds.length - 1] ?? null);
        }
      }}
    >
      <aside className="hidden min-h-0 w-36 shrink-0 flex-col border-r border-border bg-muted/45 p-2 sm:flex">
        <div className="mb-2 flex shrink-0 items-center gap-2 px-2 py-1 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
          <Command size={12} /> Library
        </div>
        <div className="min-h-0 flex-1 space-y-1 overflow-y-auto overscroll-contain pr-1">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className={cn(
              "instruction-picker-filter h-7 w-full justify-between px-2 text-xs",
              !selectedCategory && "instruction-picker-filter-selected shadow-sm",
            )}
            onClick={() => setSelectedCategory(null)}
          >
            All <span className="text-[10px] text-muted-foreground">{results.length}</span>
          </Button>
          {filterCategories.map((cat) => {
            const empty = !categoryCounts[cat];
            return (
              <MotionFilterButton
                key={cat}
                layout
                type="button"
                variant="ghost"
                size="sm"
                transition={MAX_MOTION}
                disabled={empty}
                className={cn(
                  "instruction-picker-filter h-7 w-full justify-between px-2 text-xs disabled:opacity-30",
                  selectedCategory === cat && "instruction-picker-filter-selected shadow-sm",
                )}
                onClick={() => setSelectedCategory(selectedCategory === cat ? null : cat)}
              >
                <span className="truncate">{cat}</span>
                <span className="text-[10px] text-muted-foreground">
                  {categoryCounts[cat] ?? 0}
                </span>
              </MotionFilterButton>
            );
          })}
        </div>
      </aside>

      <section className="flex min-h-0 min-w-0 flex-1 flex-col">
        <div className="shrink-0 border-b border-border bg-background/95 p-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              ref={inputRef}
              className="h-9 rounded-lg pl-8 font-mono text-[13px] shadow-none"
              placeholder="Search mnemonic, AOI, keyword..."
              value={query}
              onChange={(e) => setQuery(e.currentTarget.value)}
            />
          </div>
          <div className="mt-2 flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
            <span className="font-medium">{selectedCategory ?? "All instructions"}</span>
            <span>{filteredResults.length} matches</span>
          </div>
        </div>

        <div ref={resultsViewportRef} className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
          {filteredResults.length === 0 && !hasCustom && !sourceItem ? (
            <motion.div
              className="m-2 grid h-32 place-items-center rounded-lg border border-dashed border-border text-sm text-muted-foreground"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={QUICK_MOTION}
            >
              No matching instructions
            </motion.div>
          ) : (
            <AnimatePresence initial={false} mode="popLayout">
              {sourceItem && (
                <motion.div
                  layout
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={QUICK_MOTION}
                >
                  <div className="flex items-center justify-between border-b border-border bg-muted px-4 py-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
                    <span>Pasted Source</span>
                    <span className="tracking-normal">
                      {sourceItem.operands.length} arg{sourceItem.operands.length === 1 ? "" : "s"}
                    </span>
                  </div>
                  <div className="px-2 pb-1 pt-1">
                    <PickerOption
                      item={sourceItem}
                      index={0}
                      active={activeId === sourceItemId}
                      onSelect={() => onSelect(sourceItem)}
                      onHover={() => setActiveId("__source__")}
                      refEl={(el) => {
                        if (el) itemRefs.current.set("__source__", el);
                        else itemRefs.current.delete("__source__");
                      }}
                    />
                  </div>
                </motion.div>
              )}
              {orderedCategories.map((category) => {
                const items = grouped[category];
                if (!items || items.length === 0) return null;
                return (
                  <motion.div
                    key={category}
                    layout
                    initial={{ opacity: 0 }}
                    animate={{ opacity: 1 }}
                    exit={{ opacity: 0 }}
                    transition={QUICK_MOTION}
                  >
                    <div className="instruction-picker-category-header sticky top-0 z-10 mb-1 flex items-center justify-between border-b border-border bg-muted px-4 py-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground shadow-sm">
                      <span>{category}</span>
                      <span className="tracking-normal">{items.length}</span>
                    </div>
                    <div className="space-y-1 px-2 pb-1">
                      {items.map((item, index) => (
                        <PickerOption
                          key={item.mnemonic}
                          item={item}
                          index={index}
                          active={activeId === item.mnemonic}
                          onSelect={() => onSelect(item)}
                          onHover={() => setActiveId(item.mnemonic)}
                          refEl={(el) => {
                            if (el) itemRefs.current.set(item.mnemonic, el);
                            else itemRefs.current.delete(item.mnemonic);
                          }}
                        />
                      ))}
                    </div>
                  </motion.div>
                );
              })}
              {hasCustom && customMnemonic && (
                <motion.div
                  layout
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={QUICK_MOTION}
                >
                  <div className="flex items-center justify-between border-b border-border bg-muted px-4 py-1.5 text-[10px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
                    <span>Custom</span>
                    <span className="tracking-normal">1</span>
                  </div>
                  <div className="px-2 pb-1 pt-1">
                    <PickerOption
                      item={customItem()}
                      index={0}
                      active={activeId === "__custom__"}
                      onSelect={() => onSelect(customItem())}
                      onHover={() => setActiveId("__custom__")}
                      refEl={(el) => {
                        if (el) itemRefs.current.set("__custom__", el);
                        else itemRefs.current.delete("__custom__");
                      }}
                    />
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-border bg-muted/35 px-3 py-2 text-[10px] text-muted-foreground">
          {message ? (
            <span className="text-[var(--vscode-editorWarning-foreground,var(--foreground))]">
              {message}
            </span>
          ) : (
            <>
              <span className="flex items-center gap-1">
                <Badge variant="outline">↑↓</Badge> Navigate
              </span>
              <span className="flex items-center gap-1">
                <Badge variant="outline">
                  <CornerDownLeft size={10} />
                </Badge>{" "}
                Insert
              </span>
              <span className="flex items-center gap-1">
                <Badge variant="outline">Tab</Badge> Category
              </span>
              <span className="flex items-center gap-1">
                <Badge variant="outline">Esc</Badge> Close
              </span>
            </>
          )}
        </div>
      </section>
    </motion.div>
  );
}

function PickerOption({
  item,
  active,
  onSelect,
  onHover,
  refEl,
  index,
}: {
  item: InstructionCatalogItem;
  active: boolean;
  onSelect(): void;
  onHover(): void;
  refEl(el: HTMLButtonElement | null): void;
  index: number;
}): React.ReactElement {
  return (
    <MotionButton
      ref={refEl}
      layout
      initial={{ opacity: 0, y: 4 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -2 }}
      transition={{ ...QUICK_MOTION, delay: Math.min(index * STAGGER, 0.06) }}
      variant="ghost"
      className="h-auto w-full justify-start gap-3 whitespace-normal rounded-lg border border-transparent px-2.5 py-2 text-left data-[active=true]:border-ring/40 data-[active=true]:bg-[color-mix(in_srgb,var(--accent)_50%,transparent)] data-[active=true]:text-accent-foreground data-[active=true]:shadow-sm"
      data-active={active}
      onClick={onSelect}
      onMouseEnter={onHover}
      onFocus={onHover}
      type="button"
    >
      <PickerIcon item={item} active={active} />
      <div className="grid min-w-0 flex-1 gap-0.5">
        <div className="flex min-w-0 items-baseline gap-2">
          <span className="font-mono text-[13px] font-black tracking-tight text-ring">
            {item.mnemonic}
          </span>
          <span className="truncate text-xs font-semibold text-foreground">{item.title}</span>
          {(item.kind === "aoi" || item.kind === "custom") && (
            <Badge
              variant={item.kind === "custom" ? "outline" : "secondary"}
              className={cn(
                "ml-auto shrink-0",
                item.kind === "aoi" && "bg-accent text-accent-foreground",
              )}
            >
              {item.kind}
            </Badge>
          )}
        </div>
        <span className="instruction-picker-description text-[11px] text-muted-foreground">
          {item.description}
        </span>
        {item.operands.length > 0 && (
          <span className="truncate font-mono text-[10px] text-muted-foreground/80">
            {item.operands.join(", ")}
          </span>
        )}
      </div>
    </MotionButton>
  );
}

function PickerIcon({
  item,
  active,
}: {
  item: InstructionCatalogItem;
  active: boolean;
}): React.ReactElement {
  const mnemonic = item.mnemonic.toUpperCase();
  const icon = getInstructionIcon(mnemonic);
  const base =
    "relative grid h-9 w-11 shrink-0 place-items-center rounded-md border font-mono text-[10px] font-black";
  const tone = active
    ? "border-ring/60 bg-background text-ring"
    : "border-border bg-muted/60 text-muted-foreground";

  if (icon) {
    return (
      <span className={`${base} ${tone}`} aria-hidden="true">
        <span
          className="instruction-picker-icon-svg"
          dangerouslySetInnerHTML={{ __html: icon.svg }}
        />
      </span>
    );
  }

  return (
    <span className={`${base} ${tone}`} aria-hidden="true">
      {mnemonic.slice(0, 3)}
    </span>
  );
}
