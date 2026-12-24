import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { mockIPC } from "@tauri-apps/api/mocks";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import type { TxSummary } from "../lib/ipc";
import { useUi } from "../state/store";
import { PRICE_TABLE } from "../test/fixtures";
import { TxList } from "./TxList";

function tx(n: number, net_sats: number, confirmations: number): TxSummary {
  return {
    txid: String(n).repeat(64),
    net_sats,
    fee_sats: 141,
    status:
      confirmations === 0
        ? { state: "pending" }
        : { state: "confirmed", height: 200_000 - confirmations + 1, timestamp: 1_755_000_000 },
    confirmations,
  };
}

/** In the core's order: a settled receipt, a spend on its way, a
    spend that waits. */
const TXS = [tx(1, 250_000, 12), tx(2, -4_213_577, 3), tx(3, -1_000, 0)];

function renderList(txs: TxSummary[]) {
  mockIPC((cmd) => {
    if (cmd === "get_settings") return { active_network: "signet", app_prefs: {} };
    if (cmd === "price_table") return PRICE_TABLE;
    return null;
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <TxList txs={txs} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  useUi.setState({ masked: false, selectedTxid: null, unit: "btc", fiatEnabled: false });
});

describe("TxList", () => {
  /** Each row is named from what it shows: direction, amount, state,
      then the date once it has one. The waiting one comes first. */
  it("names each row and puts what waits first", () => {
    renderList(TXS);
    const names = screen.getAllByRole("button").map((b) => b.getAttribute("aria-label"));
    expect(names[0]).toMatch(/^Sent, .*0\.00001000 BTC, Pending$/);
    expect(names[1]).toMatch(/^Received, \+0\.00250000 BTC, Confirmed, /);
    expect(names[2]).toMatch(/^Sent, .*0\.04213577 BTC, 3 of 6 confirmations, /);
  });

  /** Every row carries its txid beside its direction; one that waits
      has no date, and the column says so rather than lend it another. */
  it("names each row by its txid, and leaves a waiting one no date", () => {
    renderList(TXS);
    const [waiting, settled] = screen.getAllByRole("button");
    expect(waiting).toHaveTextContent(/Sent33333333…33333333—/);
    expect(settled).toHaveTextContent(/11111111…11111111[A-Z][a-z]{2} \d{2}, \d{4}/);
  });

  /** One row in the tab order; the arrows walk the rest, and Enter
      opens the row that has the focus. */
  it("walks the rows with the arrows and opens one with Enter", async () => {
    const user = userEvent.setup();
    renderList(TXS);
    const rows = screen.getAllByRole("button");
    expect(rows.map((r) => r.tabIndex)).toEqual([0, -1, -1]);

    await user.tab();
    expect(rows[0]).toHaveFocus();
    await user.keyboard("{ArrowDown}{ArrowDown}{ArrowDown}");
    expect(rows[2]).toHaveFocus();
    await user.keyboard("{ArrowUp}");
    expect(rows[1]).toHaveFocus();
    expect(rows.map((r) => r.tabIndex)).toEqual([-1, 0, -1]);

    await user.keyboard("{Enter}");
    expect(useUi.getState().selectedTxid).toBe(TXS[0].txid);
  });

  /** A hidden amount is never spoken, not even as its mask. */
  it("keeps a hidden amount out of every row's name", () => {
    useUi.setState({ masked: true });
    renderList(TXS);
    for (const row of screen.getAllByRole("button")) {
      const name = row.getAttribute("aria-label") ?? "";
      expect(name).toContain("Hidden amount");
      expect(name).not.toMatch(/\d\.\d|•/);
    }
  });

  /** A settled row has the bare check, and the word for a screen reader. */
  it("marks a settled row with the check and keeps its word", () => {
    renderList(TXS);
    const settled = screen.getByRole("button", { name: /Confirmed/ });
    expect(settled.querySelector("[data-glyph='check']")).not.toBe(null);
    expect(settled.querySelector("[data-tone]")).toBe(null);
    expect(settled).toHaveTextContent("Confirmed");
  });
});

describe("the months of a history", () => {
  const at = (year: number, month: number, day: number, hour = 12) =>
    new Date(year, month - 1, day, hour).getTime() / 1000;
  const on = (n: number, timestamp: number): TxSummary => ({
    ...tx(n, 1_000 * n, 12),
    status: { state: "confirmed", height: 200_000 - n, timestamp },
  });
  /** The text of the list from top to bottom, months and dates. */
  const read = () =>
    [...screen.getByRole("list", { name: "Transactions" }).children].map((li) =>
      li.getAttribute("aria-hidden") ? li.textContent : "row",
    );

  it("names each month once, over its first row, below what waits", () => {
    renderList([
      tx(1, 5_000, 0),
      on(2, at(2026, 1, 9)),
      on(3, at(2026, 1, 2)),
      on(4, at(2025, 12, 30)),
    ]);
    expect(read()).toEqual(["row", "January 2026", "row", "row", "December 2025", "row"]);
  });

  /** A block may be dated a little before the one under it: around the
      turn of a month, that must not open the later month again. */
  it("never goes back to a month it left", () => {
    renderList([
      on(1, at(2026, 1, 1, 1)),
      on(2, at(2025, 12, 31, 23)),
      on(3, at(2026, 1, 1, 0)),
    ]);
    expect(read()).toEqual(["January 2026", "row", "December 2025", "row", "row"]);
  });

  it("says nothing when one month holds them all", () => {
    renderList([on(1, at(2026, 1, 9)), on(2, at(2026, 1, 2))]);
    expect(read()).toEqual(["row", "row"]);
  });
});
