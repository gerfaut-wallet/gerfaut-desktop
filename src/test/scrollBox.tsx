// A box that scrolls in jsdom, which lays nothing out: the list inside
// is as far up as the box is scrolled.

import { act, fireEvent } from "@testing-library/react";
import type { ReactNode } from "react";
import { vi } from "vitest";

/** Wraps a list in the box its page scrolls it in. */
export function ScrollBox({ children }: { children: ReactNode }) {
  return (
    <div data-testid="scroll" style={{ overflowY: "auto" }}>
      {children}
    </div>
  );
}

const box = () => document.querySelector<HTMLElement>("[data-testid='scroll']")!;

/** Places `selector`, the list, under a header of `header` pixels. Its
    rows have no height to measure, or `rowHeight`. */
export function layOutUnder(header: number, selector: string, rowHeight = 0) {
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockImplementation(function (this: Element) {
    const top = this.matches(selector) ? header - box().scrollTop : 0;
    return new DOMRect(0, top, 0, this.matches("[aria-posinset], [aria-rowindex]") ? rowHeight : 0);
  });
}

export const scrollTop = () => box().scrollTop;

export function scrollTo(top: number) {
  box().scrollTop = top;
  act(() => {
    fireEvent.scroll(box());
  });
}

/** The height the children of a list take, its gaps included. */
export const gapsOf = (list: Element) =>
  [...list.querySelectorAll<HTMLElement>("[style*='height']")].reduce(
    (sum, gap) => sum + parseFloat(gap.style.height),
    0,
  );
