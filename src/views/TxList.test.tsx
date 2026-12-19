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
