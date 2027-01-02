// The two lists past the size they mount whole: what is mounted moves
// with the view, and nothing else tells it.

import { mockIPC } from "@tauri-apps/api/mocks";
import { act, fireEvent, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { TxSummary, UtxoInfo } from "../lib/ipc";
import { WHOLE_UP_TO } from "../lib/windowed";
import { useUi } from "../state/store";
import { renderWithQuery } from "../test/render";
import { ScrollBox, gapsOf, layOutUnder, scrollTo, scrollTop } from "../test/scrollBox";
import { TxList } from "./TxList";
import { UtxoTable } from "./UtxoTable";

const name = (n: number) => n.toString(16).padStart(64, "0");

/** A transaction a day, the latest first, noon so that no time zone
    moves it to another month. */
function history(count: number): TxSummary[] {
  return Array.from({ length: count }, (_, i) => ({
    txid: name(i),
    net_sats: 1_000 + i,
    fee_sats: 141,
    status: {
      state: "confirmed",
      height: 200_000 - i,
      timestamp: new Date(2026, 5, 30 - i, 12).getTime() / 1000,
    },
    confirmations: i + 10,
  }));
}

const arrival = (n: number): TxSummary => ({
  txid: name(0xf000 + n),
  net_sats: 5_000,
  fee_sats: 141,
  status: { state: "pending" },
  confirmations: 0,
});

function coins(count: number): UtxoInfo[] {
  return Array.from({ length: count }, (_, i) => ({
    txid: name(i),
    vout: 0,
    address: `tb1qcoin${i}`,
    value_sats: 1_000_000 - i,
    status: { state: "confirmed", height: 200_000 - i, timestamp: 1_755_000_000 },
    confirmations: i + 10,
    keychain: "external",
    derivation_index: i,
    reused: false,
  }));
}

/** Whether the engine keeps what is read in place, as Chromium does. */
function engineAnchors(anchors: boolean) {
  vi.stubGlobal("CSS", { supports: () => anchors });
}

beforeEach(() => {
  useUi.setState({ masked: false, selectedTxid: null, unit: "btc", fiatEnabled: false });
  mockIPC((cmd) =>
    cmd === "get_settings" ? { active_network: "signet", app_prefs: {} } : null,
  );
  engineAnchors(true);
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("a long history", () => {
  const list = () => screen.getByRole("list", { name: "Transactions" });
  const rows = () => [...list().querySelectorAll<HTMLElement>("li[aria-posinset]")];
  const places = () => rows().map((row) => Number(row.getAttribute("aria-posinset")));
  const bands = () =>
    [...list().querySelectorAll("li.sticky")].map((band) => band.textContent ?? "");
  const button = (place: number) =>
    within(list().querySelector<HTMLElement>(`li[aria-posinset="${place}"]`)!).getByRole("button");
  /** Rows, bands and gaps, as the list stacks them. */
  const height = () =>
    gapsOf(list()) + bands().length * 36 + rows().reduce((sum, row) => sum + (row.className ? 44 : 43), 0);

  function open(txs: TxSummary[], rowHeight?: number) {
    layOutUnder(32, "ul", rowHeight);
    const ui = (shown: TxSummary[]) => (
      <ScrollBox>
        <TxList txs={shown} />
      </ScrollBox>
    );
    const { rerender } = renderWithQuery(ui(txs));
    return { show: (shown: TxSummary[]) => rerender(ui(shown)) };
  }

  it("mounts every row up to a hundred items", () => {
    const txs = history(WHOLE_UP_TO - 10);
    open(txs);
    expect(rows()).toHaveLength(txs.length);
    expect(gapsOf(list())).toBe(0);
  });

  /** Each row says its place and how many they are, mounted or not. */
  it("mounts the rows around the view, as tall as the whole list", () => {
    open(history(1_000));
    const whole = height();
    // 33 months: June 2026 down to October 2023.
    expect(whole).toBe(1_000 * 44 - 1 + 33 * 36);
    expect(rows().length).toBeLessThan(60);

    for (const top of [300, 20_000, whole]) {
      scrollTo(top);
      expect(rows().length).toBeLessThan(60);
      expect(height()).toBe(whole);
      expect(new Set(rows().map((row) => row.getAttribute("aria-setsize")))).toEqual(new Set(["1000"]));
    }
    // WebKit scrolls a list back that is not as tall at every moment.
    expect(list()).toHaveStyle({ minHeight: `${whole}px` });
    expect(places()).toContain(1_000);
    expect(button(1_000).closest("li")).not.toHaveClass("border-b");
  });

  /** The band pinned at the top is the month of the rows under it, its
      first row far above. */
  it("keeps the month of the rows in view, with the days of all of it", () => {
    // Every transaction within two months.
    const txs = history(600).map((tx, i) => ({
      ...tx,
      status: {
        state: "confirmed" as const,
        height: 200_000 - i,
        timestamp: new Date(2026, i < 300 ? 5 : 4, 28 - Math.floor((i % 300) / 12), 12).getTime() / 1000,
      },
    }));
    open(txs);
    const june = list().querySelectorAll("li.sticky")[0].querySelectorAll("rect").length;
    scrollTo(9_000);
    expect(places()).not.toContain(3);
    expect(bands()).toEqual(["June 2026"]);
    expect(list().querySelectorAll("li.sticky")[0].querySelectorAll("rect")).toHaveLength(june);
    scrollTo(20_000);
    expect(bands().at(-1)).toBe("May 2026");
  });

  it("keeps the row that has the focus wherever the list is scrolled", async () => {
    const user = userEvent.setup();
    open(history(1_000));
    await user.tab();
    await user.keyboard("{ArrowDown}{ArrowDown}");
    const held = button(3);
    expect(held).toHaveFocus();

    scrollTo(30_000);
    expect(held).toHaveFocus();
    expect(held).toBeInTheDocument();
    expect(places()).not.toContain(20);

    // The arrows go on from it.
    await user.keyboard("{ArrowDown}");
    expect(button(4)).toHaveFocus();
  });

  it("goes to the last row and back with End and Home", async () => {
    const user = userEvent.setup();
    open(history(1_000));
    await user.tab();
    await user.keyboard("{End}");
    expect(button(1_000)).toHaveFocus();
    await user.keyboard("{Home}");
    expect(button(1)).toHaveFocus();
    expect(rows().filter((row) => row.querySelector("button")!.tabIndex === 0)).toHaveLength(1);
  });

  it("leaves the focus and the tab order on a row when one comes in above it", async () => {
    const user = userEvent.setup();
    const txs = history(1_000);
    const { show } = open(txs);
    await user.tab();
    await user.keyboard("{ArrowDown}");
    const held = button(2);
    scrollTo(30_000);

    show([arrival(0), ...txs]);
    expect(held).toHaveFocus();
    expect(held).toBe(button(3));
    expect(held.tabIndex).toBe(0);
  });

  it("keeps the rows in view in place when others come in above, where the engine does", () => {
    const txs = history(1_000);
    const { show } = open(txs);
    scrollTo(20_000);
    show([...Array.from({ length: 60 }, (_, i) => arrival(i)), ...txs]);
    expect(scrollTop()).toBe(20_000 + 60 * 44);
    // At the top, the newcomers show.
    scrollTo(0);
    show([arrival(99), ...txs]);
    expect(scrollTop()).toBe(0);
  });

  it("leaves the scroll alone in an engine that does not hold it", () => {
    engineAnchors(false);
    const txs = history(1_000);
    const { show } = open(txs);
    scrollTo(20_000);
    show([arrival(0), ...txs]);
    expect(scrollTop()).toBe(20_000);
  });

  it("shows the end of a list that got shorter", () => {
    const txs = history(1_000);
    const { show } = open(txs);
    scrollTo(40_000);
    show(txs.slice(0, 200));
    expect(places()).toContain(200);
    expect(rows().length).toBeLessThan(60);
  });

  /** On "auto", Chromium lays every mounted row out again, twice, at
      each step of a scroll. */
  it("holds the scroll bar of its box as long as it leaves rows out", () => {
    const txs = history(1_000);
    const { show } = open(txs);
    const box = screen.getByTestId("scroll");
    expect(box.style.overflowY).toBe("scroll");
    show(txs.slice(0, 50));
    expect(box.style.overflowY).toBe("auto");
  });

  /** WebView2 opens its search on these keys, over the page as it is.
      WebKit has none, and the list would be drawn whole for nothing. */
  it.each([{ key: "f", ctrlKey: true }, { key: "F3" }])(
    "mounts every row before a webview that searches the page does: $key",
    (press) => {
      const hit = () =>
        act(() => {
          fireEvent.keyDown(document.body, press);
        });
      open(history(300));
      hit();
      expect(rows().length).toBeLessThan(60);
      vi.stubGlobal("chrome", { webview: {} });
      hit();
      expect(rows()).toHaveLength(300);
    },
  );

  /** At 125 %, Windows draws a hairline of 0.8 CSS pixel. */
  it("is as tall as its rows on a screen scaled by a fraction", () => {
    open(history(1_000), 43.8);
    const mounted = rows().length * 43.8 + bands().length * 36;
    expect(gapsOf(list()) + mounted).toBeCloseTo(999 * 43.8 + 43 + 33 * 36, 3);
  });
});

describe("a long table of coins", () => {
  const body = () => screen.getByRole("table").querySelector("tbody")!;
  const rows = () => [...body().querySelectorAll<HTMLElement>("tr[aria-rowindex]")];
  const indexes = () => rows().map((row) => Number(row.getAttribute("aria-rowindex")));
  const copy = (rowIndex: number, what: string) =>
    within(body().querySelector<HTMLElement>(`tr[aria-rowindex="${rowIndex}"]`)!).getByRole("button", {
      name: `Copy ${what}`,
    });

  function open(utxos: UtxoInfo[]) {
    layOutUnder(40, "tbody");
    renderWithQuery(
      <ScrollBox>
        <UtxoTable utxos={utxos} />
      </ScrollBox>,
    );
  }

  /** The header is the first of the rows a screen reader counts. */
  it("counts every coin and places each one it mounts", () => {
    open(coins(1_000));
    expect(screen.getByRole("table")).toHaveAttribute("aria-rowcount", "1001");
    expect(screen.getAllByRole("row")[0]).toHaveAttribute("aria-rowindex", "1");
    for (const top of [0, 12_345, 39_000]) {
      scrollTo(top);
      expect(rows().length).toBeLessThan(60);
      expect(rows().length * 40 + gapsOf(body())).toBe(40_000);
    }
    expect(screen.getByRole("table").parentElement).toHaveStyle({ minHeight: "40039px" });
    expect(copy(1_001, "address")).toHaveAttribute("title", "tb1qcoin999");
  });

  it("walks the coins with Tab from either end, past what was mounted", async () => {
    const user = userEvent.setup();
    open(coins(1_000));
    scrollTo(20_000);
    act(() => screen.getByRole("button", { name: "Age" }).focus());
    await user.tab();
    expect(copy(2, "address")).toHaveFocus();
    await user.tab();
    await user.tab();
    expect(copy(3, "address")).toHaveFocus();
    await user.tab({ shift: true });
    expect(copy(2, "outpoint")).toHaveFocus();

    act(() => copy(1_001, "address").focus());
    await user.tab({ shift: true });
    expect(copy(1_000, "outpoint")).toHaveFocus();
  });

  it("stays where it is scrolled when it is sorted another way", async () => {
    const user = userEvent.setup();
    open(coins(1_000));
    scrollTo(8_000);
    const before = indexes();
    await user.click(screen.getByRole("button", { name: "Age" }));
    expect(scrollTop()).toBe(8_000);
    expect(indexes()).toEqual(before);
    // Oldest first: the coin of row 202 is now the 201st from the end.
    expect(copy(202, "address")).toHaveAttribute("title", "tb1qcoin799");
  });
});
