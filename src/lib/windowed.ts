// A long list mounts the items in view and a margin around them. Every
// item has a known height, so gaps hold the room of the others and the
// list is as tall as if they were all there.

import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";

/** Up to this many items, a list mounts them all. */
export const WHOLE_UP_TO = 100;
/** How far past the view the items are mounted, above and below: what a
    fast scroll crosses before the list is drawn again. */
const MARGIN = 528;
/** The view moves by steps of this many pixels: drawing the list again
    costs more than the rows a step brings, so a step is eight of them. */
const STEP = 352;

export type Mounted =
  | { kind: "item"; index: number }
  /** The room of the items left out, up to the next one mounted. */
  | { kind: "gap"; top: number; size: number };

/** The item at `y`, the nearest one outside the list. `tops` holds the
    top of each item, then the bottom of the last. */
function itemAt(tops: Float64Array, y: number): number {
  let low = 0;
  let high = tops.length - 2;
  while (low < high) {
    const middle = (low + high) >> 1;
    if (tops[middle + 1] > y) high = middle;
    else low = middle + 1;
  }
  return low;
}

/** `indexes` in the order of the list, and the gaps between them. */
function withGaps(tops: Float64Array, indexes: Set<number>): Mounted[] {
  const mounted: Mounted[] = [];
  let bottom = 0;
  const gapTo = (top: number) => {
    if (top > bottom) mounted.push({ kind: "gap", top: bottom, size: top - bottom });
  };
  for (const index of [...indexes].sort((a, b) => a - b)) {
    gapTo(tops[index]);
    mounted.push({ kind: "item", index });
    bottom = tops[index + 1];
  }
  gapTo(tops[tops.length - 1]);
  return mounted;
}

function scrollBoxOf(element: HTMLElement): HTMLElement | null {
  for (let box = element.parentElement; box; box = box.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(box).overflowY)) return box;
  }
  return null;
}

/** Whether the engine keeps what is read in place when the content above
    it grows: Chromium does, WebKit does not. */
const anchorsScroll = () => globalThis.CSS?.supports?.("overflow-anchor", "auto") ?? false;

/** Whether the webview searches the page on Ctrl+F and F3, and so finds
    only what is mounted: WebView2 does, WebKit has no search. */
const searchesPage = () => "webview" in ((globalThis as { chrome?: object }).chrome ?? {});

/** What a list mounts of `items`, an array that is the same one as long
    as the list does not change. The rows share one height: `rowHeight`
    until one is measured, a hairline being thinner than a CSS pixel on
    a screen scaled by a fraction. */
export function useWindowed<E extends HTMLElement, T>({
  items,
  order = "",
  keyOf,
  heightOf,
  rowHeight,
  rowSelector,
  landmarks,
}: {
  items: readonly T[];
  /** Names the order of the items: sorted another way, the list stays
      where it is scrolled and does not follow a row to its new place. */
  order?: string;
  keyOf: (item: T) => string;
  heightOf: (item: T, rowHeight: number) => number;
  rowHeight: number;
  /** Finds the rows in the list, to measure one. */
  rowSelector: string;
  /** For each item, the one that stays pinned above it (itself for the
      pinned one), or -1. */
  landmarks?: readonly number[];
}) {
  const list = useRef<E>(null);
  const box = useRef<HTMLElement>(null);
  const [row, setRow] = useState(rowHeight);
  const [whole, setWhole] = useState(false);
  const [view, setView] = useState(() => ({ top: 0, height: window.innerHeight }));
  const tops = useMemo(() => {
    const tops = new Float64Array(items.length + 1);
    items.forEach((item, i) => {
      tops[i + 1] = tops[i] + heightOf(item, row);
    });
    return tops;
  }, [items, heightOf, row]);
  const windowed = items.length > WHOLE_UP_TO && !whole;

  // What the listeners read, as the last render left it.
  const latest = useRef({ items, keyOf, tops, landmarks });
  useLayoutEffect(() => {
    latest.current = { items, keyOf, tops, landmarks };
  });
  /** The first row in view and its top, in the order it was read in. */
  const anchor = useRef<{ key: string; top: number; order: string }>(null);

  const look = useCallback(
    (order: string) => {
      if (!box.current || !list.current) return;
      const { items, keyOf, tops, landmarks } = latest.current;
      const measured = list.current.querySelector(rowSelector)?.getBoundingClientRect().height;
      if (measured) setRow(measured);
      const scrolled = Math.max(
        0,
        box.current.getBoundingClientRect().top +
          box.current.clientTop -
          list.current.getBoundingClientRect().top,
      );
      const top = Math.floor(scrolled / STEP) * STEP;
      const height = window.innerHeight;
      setView((was) => (was.top === top && was.height === height ? was : { top, height }));
      const first = itemAt(tops, scrolled);
      const index = landmarks?.[first] === first ? first + 1 : first;
      anchor.current =
        box.current.scrollTop > 0 ? { key: keyOf(items[index]), top: tops[index], order } : null;
    },
    [rowSelector],
  );

  useLayoutEffect(() => {
    const scrolls = windowed && list.current ? scrollBoxOf(list.current) : null;
    box.current = scrolls;
    if (!scrolls) return;
    // Held below instead: the engine can only hold a row still mounted,
    // and both would move the view twice.
    scrolls.style.setProperty("overflow-anchor", "none");
    // The list is taller than the view, so the scroll bar is there either
    // way. On "auto", Chromium lays every row out twice at each change,
    // without the bar and then beside it.
    const overflow = scrolls.style.overflowY;
    scrolls.style.overflowY = "scroll";
    // Drawn within the frame that scrolls: one later, it shows a gap.
    const onMove = () => flushSync(() => look(order));
    const onKeyDown = (event: KeyboardEvent) => {
      const find = (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f";
      if ((find || event.key === "F3") && searchesPage()) setWhole(true);
    };
    scrolls.addEventListener("scroll", onMove, { passive: true });
    window.addEventListener("resize", onMove);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      scrolls.style.removeProperty("overflow-anchor");
      scrolls.style.overflowY = overflow;
      scrolls.removeEventListener("scroll", onMove);
      window.removeEventListener("resize", onMove);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [windowed, order, look]);

  // The list changed: the first row in view stays where it was, in the
  // engines that do so of themselves.
  useLayoutEffect(() => {
    const held = anchor.current;
    if (box.current && held?.order === order && anchorsScroll()) {
      const index = latest.current.items.findIndex((item) => keyOf(item) === held.key);
      if (index >= 0 && tops[index] !== held.top) box.current.scrollTop += tops[index] - held.top;
    }
    look(order);
  }, [tops, order, keyOf, windowed, look]);

  /** What to draw, top to bottom. `always` are the items that stay
      mounted wherever the view is. */
  const mounted = (always: number[]): Mounted[] => {
    if (!windowed) return items.map((_, index) => ({ kind: "item", index }));
    const indexes = new Set(always.filter((index) => index >= 0 && index < items.length));
    // A list that got shorter is scrolled back to its end.
    const top = Math.min(view.top, Math.max(0, tops[items.length] - view.height));
    const first = itemAt(tops, top - MARGIN);
    const last = itemAt(tops, top + view.height + STEP + MARGIN);
    for (let index = first; index <= last; index += 1) indexes.add(index);
    const landmark = landmarks?.[first] ?? -1;
    if (landmark >= 0) indexes.add(landmark);
    return withGaps(tops, indexes);
  };

  /** The height to hold the list at. While its rows are replaced, WebKit
      scrolls a list back as if it were shorter for that moment: to the
      very top after the End key. */
  const height = windowed ? tops[items.length] : undefined;

  return { list, mounted, height };
}
