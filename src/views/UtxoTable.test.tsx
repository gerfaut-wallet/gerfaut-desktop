import { mockIPC } from "@tauri-apps/api/mocks";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { CoinState, UtxoInfo } from "../lib/ipc";
import { digestBranch, type NamedBranch } from "../lib/policy";
import { useUi } from "../state/store";
import { MULTISIG, RECOVERY_PATHS } from "../test/corePolicies";
import { PRICE_TABLE } from "../test/fixtures";
import { renderWithQuery } from "../test/render";
import { UtxoTable } from "./UtxoTable";

function utxo(vout: number, confirmations: number): UtxoInfo {
  return {
    txid: "cd".repeat(32),
    vout,
    address: `tb1qcoin${vout}`,
    value_sats: 10_000 * (vout + 1),
    status:
      confirmations === 0
        ? { state: "pending" }
        : { state: "confirmed", height: 200_000 - confirmations + 1, timestamp: 1_755_000_000 },
    confirmations,
    keychain: "external",
    derivation_index: vout,
    reused: false,
  };
}

/** The table with what its amounts ask for: the settings and a price
    table, no price. */
function renderTable(utxos: UtxoInfo[], timed: NamedBranch | null = null) {
  mockIPC((cmd) => {
    if (cmd === "get_settings") return { active_network: "signet", app_prefs: {} };
    if (cmd === "price_table") return PRICE_TABLE;
    return null;
  });
  return renderWithQuery(<UtxoTable utxos={utxos} timed={timed} />);
}

/** The row holding a coin's outpoint, found by what it shows. */
function rowOf(vout: number): HTMLElement {
  const row = screen.getByText(`:${vout}`, { exact: false }).closest("tr");
  if (!row) throw new Error(`no row for output ${vout}`);
  return row;
}

describe("UtxoTable", () => {
  it("marks the coins of a reused address", () => {
    renderTable([{ ...utxo(0, 12), reused: true }, utxo(1, 12)]);
    expect(within(rowOf(0)).getByText("Reused")).toBeInTheDocument();
    expect(within(rowOf(1)).queryByText("Reused")).not.toBeInTheDocument();
    // The button's label hides the mark inside it, so it says it too.
    expect(within(rowOf(0)).getByRole("button", { name: "Copy reused address" })).toBeInTheDocument();
    expect(within(rowOf(1)).getByRole("button", { name: "Copy address" })).toBeInTheDocument();
  });

  /** A coin counts its blocks like a transaction does: the pill and
      the pie under six, the muted check from six on. */
  it("gives each coin its standing", () => {
    renderTable([utxo(0, 3), utxo(1, 6), utxo(2, 0)]);

    const counting = rowOf(0);
    // The row is named from what it holds: the sentence once, and the
    // short count left to the eye.
    const spokenOnce = (name: string) =>
      name.split("3 of 6 confirmations").length === 2 && !/\b3 conf\b/.test(name);
    expect(screen.getByRole("row", { name: spokenOnce })).toBe(counting);
    expect(counting.querySelector("[data-glyph='pie']")).toHaveAttribute("data-parts", "3");
    // The pill shows the short count, which is not read.
    expect(within(counting).getByText("3 conf")).toHaveAttribute("aria-hidden", "true");

    const settled = rowOf(1);
    expect(settled.querySelector("[data-tone]")).toBe(null);
    expect(settled.querySelector("[title='Confirmed'] [data-glyph='check']")).not.toBe(null);

    const pending = rowOf(2);
    expect(pending.querySelector("[data-tone='pending']")).toHaveTextContent("Pending");
    expect(pending.querySelector("[data-glyph='pie']")).toBe(null);
  });

  /** The coins of the core's three-path wallet, under the branch the
      Overview names: one past the lock, one 319 blocks off, one not in
      a block yet. */
  it("says where each coin stands on the recovery path", () => {
    const coin = (tag: string, confirmations: number): UtxoInfo => ({
      ...utxo(0, confirmations),
      txid: tag.repeat(32),
    });
    renderTable([coin("aa", 60_001), coin("bb", 4_001), coin("cc", 0)], digestBranch(RECOVERY_PATHS));

    expect(screen.getByRole("columnheader", { name: "Recovery" })).toBeInTheDocument();
    const delay = (tag: string) => {
      const row = screen.getByText(tag.repeat(4), { exact: false }).closest("tr");
      return row?.querySelector("[data-coin-delay]");
    };
    expect(delay("aa")).toHaveTextContent("Unlocked");
    expect(delay("aa")).toHaveClass("text-confirmed");
    expect(delay("bb")).toHaveTextContent("In 2 days");
    expect(delay("bb")).toHaveClass("text-imminent");
    expect(delay("cc")).toHaveTextContent("After 30 days");
    expect(delay("cc")).toHaveClass("text-muted");
  });

  /** A policy with no timed path adds no column. */
  it("has no delay column without a timed path", () => {
    expect(digestBranch(MULTISIG)).toBeNull();
    renderTable([utxo(0, 9)], digestBranch(MULTISIG));
    expect(screen.getAllByRole("columnheader").map((cell) => cell.textContent)).not.toContain(
      "Recovery",
    );
    expect(document.querySelector("[data-coin-delay]")).toBeNull();
  });

  /** A settled coin's check keeps its word for a screen reader. */
  it("keeps the word of a settled coin", () => {
    renderTable([utxo(0, 9)]);
    expect(screen.getByRole("row", { name: /Confirmed/ })).toBe(rowOf(0));
  });

  /** The age a coin can tell without an hour made up. */
  it("tells each coin's age in the mempool, then in blocks", () => {
    renderTable([utxo(0, 0), utxo(1, 1), utxo(2, 2_903)]);
    const age = (vout: number) => within(rowOf(vout)).getAllByRole("cell").at(-1)!;
    expect(age(0)).toHaveTextContent(/^In mempool$/);
    expect(age(1)).toHaveTextContent(/^1 block$/);
    // Thousands grouped with a no-break space, as every figure of the app.
    expect(age(2).textContent).toBe("2 903 blocks");
  });

  /** A script with no address form says so, in the Android app's words. */
  it("says when a coin has no address", () => {
    renderTable([{ ...utxo(0, 9), address: null }]);
    expect(within(rowOf(0)).getByText("No address")).toBeInTheDocument();
  });

  /** Amount and Age sort, down first, then up, then back to the
      core's order, and the header says which. */
  it("sorts by amount and by age and says so", async () => {
    const user = userEvent.setup();
    // Core order: amounts 10k, 30k, 20k; ages 50, 2, 700.
    renderTable([utxo(0, 50), utxo(2, 2), utxo(1, 700)]);
    const order = () =>
      screen
        .getAllByRole("button", { name: "Copy outpoint" })
        .map((b) => b.getAttribute("title")?.split(":")[1]);
    const header = (name: string) => screen.getByRole("columnheader", { name: new RegExp(name) });

    expect(header("Amount")).toHaveAttribute("aria-sort", "none");
    await user.click(screen.getByRole("button", { name: "Amount" }));
    expect(header("Amount")).toHaveAttribute("aria-sort", "descending");
    expect(order()).toEqual(["2", "1", "0"]);
    await user.click(screen.getByRole("button", { name: "Amount" }));
    expect(header("Amount")).toHaveAttribute("aria-sort", "ascending");
    expect(order()).toEqual(["0", "1", "2"]);
    await user.click(screen.getByRole("button", { name: "Amount" }));
    expect(header("Amount")).toHaveAttribute("aria-sort", "none");
    expect(order()).toEqual(["0", "2", "1"]);

    await user.click(screen.getByRole("button", { name: "Age" }));
    expect(header("Age")).toHaveAttribute("aria-sort", "descending");
    expect(header("Amount")).toHaveAttribute("aria-sort", "none");
    expect(order()).toEqual(["1", "0", "2"]);
  });

  describe("sorted by the recovery delay", () => {
    const timed = digestBranch(RECOVERY_PATHS)!;
    const locked = (seconds: number): CoinState => ({
      kind: "locked",
      until: {
        remaining_blocks: seconds / 600,
        remaining_seconds: seconds,
        unlocks_at_unix: 1_750_000_000 + seconds,
      },
    });
    const DAY = 86_400;
    /** The branch with these coins on it, by output number. */
    const branchOf = (states: Record<number, CoinState>): NamedBranch => ({
      ...timed,
      branch: {
        ...timed.branch,
        coins: Object.entries(states).map(([vout, state]) => ({
          outpoint: `${"cd".repeat(32)}:${vout}`,
          state,
          tone: "neutral",
        })),
      },
    });
    const order = () =>
      screen
        .getAllByRole("button", { name: "Copy outpoint" })
        .map((b) => Number(b.getAttribute("title")?.split(":")[1]));
    const header = () => screen.getByRole("columnheader", { name: "Recovery" });
    const button = () => screen.getByRole("button", { name: "Recovery" });

    /** The ages say the opposite of the delays, so that one cannot pass
        for the other. Output 3 is not on the branch: its cell is empty. */
    it("puts the nearest coin first, then the farthest, an empty cell last both ways", async () => {
      const user = userEvent.setup();
      renderTable(
        [utxo(3, 900), utxo(0, 800), utxo(1, 10), utxo(4, 0), utxo(2, 400)],
        branchOf({
          0: locked(20 * DAY),
          1: { kind: "unlocked" },
          2: locked(2 * DAY),
          4: { kind: "waiting" },
        }),
      );
      expect(rowOf(3).querySelector("[data-coin-delay]")).toBeNull();
      expect(rowOf(4)).toHaveTextContent("After 30 days");
      expect(header()).toHaveAttribute("aria-sort", "none");

      await user.click(button());
      expect(header()).toHaveAttribute("aria-sort", "ascending");
      expect(order()).toEqual([1, 2, 0, 4, 3]);
      await user.click(button());
      expect(header()).toHaveAttribute("aria-sort", "descending");
      expect(order()).toEqual([4, 0, 2, 1, 3]);
      await user.click(button());
      expect(header()).toHaveAttribute("aria-sort", "none");
      expect(order()).toEqual([3, 0, 1, 4, 2]);
    });

    /** Before the first sync a lock has no figure: "Locked". */
    it("puts a delay nobody knows after the known ones, before an empty cell", async () => {
      const user = userEvent.setup();
      const unknown: CoinState = {
        kind: "locked",
        until: { remaining_blocks: null, remaining_seconds: null, unlocks_at_unix: null },
      };
      renderTable([utxo(2, 9), utxo(0, 9), utxo(1, 9)], branchOf({ 0: unknown, 1: locked(900 * DAY) }));
      await user.click(button());
      expect(order()).toEqual([1, 0, 2]);
    });

    /** Days after the last sync, the time left of several coins is down
        to one block: the blocks the chain still had to go decide. */
    it("tells coins down to the last block apart", async () => {
      const user = userEvent.setup();
      const down = (remaining_blocks: number): CoinState => ({
        kind: "locked",
        until: { remaining_blocks, remaining_seconds: 600, unlocks_at_unix: 1_750_000_600 },
      });
      renderTable([utxo(1, 9), utxo(0, 9)], branchOf({ 0: down(5), 1: down(1_000) }));
      await user.click(button());
      expect(order()).toEqual([0, 1]);
      await user.click(button());
      expect(order()).toEqual([1, 0]);
    });

    it("sorts from the keyboard", async () => {
      const user = userEvent.setup();
      renderTable([utxo(0, 9), utxo(1, 9)], branchOf({ 0: locked(9 * DAY), 1: locked(DAY) }));
      button().focus();
      await user.keyboard("{Enter}");
      expect(order()).toEqual([1, 0]);
      await user.keyboard(" ");
      expect(header()).toHaveAttribute("aria-sort", "descending");
      expect(order()).toEqual([0, 1]);
    });

    /** The core sends the biggest coin first: coins that wait the same,
        or show nothing, must not keep that order once it is hidden. */
    it("sorts hidden amounts without telling their order", async () => {
      const user = userEvent.setup();
      useUi.setState({ masked: true });
      try {
        renderTable(
          [utxo(5, 6), utxo(4, 6), utxo(3, 6), utxo(2, 700), utxo(1, 6), utxo(0, 6)],
          branchOf({ 5: locked(DAY), 3: locked(DAY), 1: locked(DAY), 2: { kind: "unlocked" } }),
        );
        await user.click(button());
        expect(order()).toEqual([2, 1, 3, 5, 0, 4]);
        await user.click(button());
        expect(order()).toEqual([1, 3, 5, 2, 0, 4]);
      } finally {
        useUi.setState({ masked: false });
      }
    });
  });

  /** Each identifier is copied by a button that says what it copies. */
  it("names each copy button", () => {
    renderTable([utxo(0, 3), utxo(1, 6)]);
    const addresses = screen.getAllByRole("button", { name: "Copy address" });
    expect(addresses.map((b) => b.getAttribute("title"))).toEqual(["tb1qcoin0", "tb1qcoin1"]);
    const outpoints = screen.getAllByRole("button", { name: "Copy outpoint" });
    expect(outpoints.map((b) => b.getAttribute("title"))).toEqual([
      `${"cd".repeat(32)}:0`,
      `${"cd".repeat(32)}:1`,
    ]);
  });

  /** A hidden amount is not in the table, read or seen. */
  it("keeps a hidden amount out of the rows", () => {
    useUi.setState({ masked: true });
    try {
      renderTable([utxo(0, 3), utxo(1, 6)]);
      for (const row of screen.getAllByRole("row").slice(1)) {
        expect(row).not.toHaveTextContent(/0\.000[12]/);
        // The mask is shown, not read: the amount cell is heard as words.
        const amount = within(row).getAllByRole("cell")[1];
        expect(within(amount).getByText("•••••")).toHaveAttribute("aria-hidden", "true");
        expect(within(amount).getByText("Hidden amount")).toHaveClass("sr-only");
      }
      // Nor does their order: Amount no longer sorts, Age still does.
      expect(screen.queryByRole("button", { name: /Amount/ })).toBe(null);
      expect(screen.getByRole("button", { name: /Age/ })).toBeInTheDocument();
    } finally {
      useUi.setState({ masked: false });
    }
  });

  /** The core lists the biggest coin first. */
  it("lists the latest coin first while amounts are hidden", async () => {
    const user = userEvent.setup();
    const order = () =>
      screen
        .getAllByRole("button", { name: "Copy outpoint" })
        .map((b) => b.getAttribute("title")?.split(":")[1]);
    const coins = [utxo(3, 700), utxo(2, 6), utxo(1, 6), utxo(0, 700)];
    useUi.setState({ masked: true });
    try {
      renderTable(coins);
      expect(order()).toEqual(["1", "2", "0", "3"]);
      // Age keeps it between coins of one block, both ways.
      await user.click(screen.getByRole("button", { name: /Age/ }));
      expect(order()).toEqual(["0", "3", "1", "2"]);
    } finally {
      useUi.setState({ masked: false });
    }
  });
});
