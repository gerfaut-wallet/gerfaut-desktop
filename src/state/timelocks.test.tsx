// The timelock alerts across the views that show them: the switcher, the
// rows of Settings › Wallets and the Policy page.

import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { formatDate } from "../lib/format";
import type { MutedUntil, PolicySnapshot, TimelockAlert, WalletMeta } from "../lib/ipc";
import { Sidebar } from "../shell/Sidebar";
import { coreCase } from "../test/core";
import { PolicyView } from "../views/PolicyView";
import { WalletsSection } from "../views/settings/WalletsSection";
import { useWallets } from "./queries";
import { useUi } from "./store";
import { raisedFirst } from "./walletOrder";

const META = coreCase<WalletMeta>("WalletMeta", "own_timelock_alerts");
const WALLETS = [
  { ...META, id: "a", name: "Alpha" },
  { ...META, id: "b", name: "Bravo" },
  { ...META, id: "c", name: "Charlie" },
];
const CLOSING = coreCase<TimelockAlert>("TimelockAlert", "closing");
const OPEN = coreCase<TimelockAlert>("TimelockAlert", "open");
const alertOf = (wallet_id: string, from = CLOSING, change: Partial<TimelockAlert> = {}) => ({
  ...from,
  wallet_id,
  ...change,
});

interface Core {
  alerts: TimelockAlert[];
  reordered: string[][];
  mutes: unknown[];
  refuse: boolean;
}

function mockCore(alerts: TimelockAlert[]): Core {
  const core: Core = { alerts, reordered: [], mutes: [], refuse: false };
  mockIPC((cmd, args) => {
    switch (cmd) {
      case "list_wallets":
        return WALLETS;
      case "timelock_alerts":
        return core.alerts;
      case "reorder_wallets":
        core.reordered.push((args as { ids: string[] }).ids);
        return undefined;
      case "wallet_policy":
        return coreCase<PolicySnapshot>("PolicySnapshot", "relative");
      case "wallet_snapshot":
        return { meta: WALLETS[0], balance: META.cached.balance, txs: [], tip_height: 1, truncated: false };
      case "mute_timelock_alert": {
        if (core.refuse) throw { kind: "storage", message: "the disk is full" };
        core.mutes.push(args);
        const { muted } = args as { muted: boolean };
        const until: MutedUntil = { kind: "opening" };
        core.alerts = core.alerts.map((alert) => ({
          ...alert,
          badge: !muted,
          on_top: !muted,
          muted: muted ? until : null,
        }));
        return undefined;
      }
      default:
        throw new Error(`unexpected command ${cmd}`);
    }
  });
  return core;
}

function renderIn(children: ReactNode) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}>{children}</QueryClientProvider>);
  return client;
}

function Rail({ active = "a" }: { active?: string }) {
  const wallets = useWallets("signet");
  if (!wallets.data) return null;
  return (
    <Sidebar
      wallets={wallets.data}
      activeWalletId={active}
      network="signet"
      syncing={false}
      walletsReading={false}
      onSyncAll={() => {}}
    />
  );
}

const switcher = () => screen.findByRole("button", { name: /^Wallet: / });
const rows = () =>
  within(screen.getByRole("menu", { name: "Wallets" })).getAllByRole("menuitemradio");
const names = () => rows().map((row) => row.querySelector("[data-full-name]")!.textContent);

beforeEach(() => useUi.setState({ sidebarCollapsed: false, masked: false, unit: "btc" }));
afterEach(() => {
  vi.restoreAllMocks();
  clearMocks();
});

describe("raisedFirst", () => {
  it("shows the raised wallets first, the most pressing first, and leaves the rest in order", () => {
    const split = (alerts: TimelockAlert[]) => {
      const { raised, rest } = raisedFirst(WALLETS, alerts);
      return [raised, rest].map((list) => list.map((wallet) => wallet.id).join(""));
    };
    expect(split([])).toEqual(["", "abc"]);
    expect(split([alertOf("c", OPEN), alertOf("b")])).toEqual(["cb", "a"]);
    // Marked only, muted, or removed meanwhile: nothing moves.
    expect(split([alertOf("c", CLOSING, { on_top: false }), alertOf("gone")])).toEqual(["", "abc"]);
  });
});

describe("the switcher", () => {
  it("says nothing with no alert", async () => {
    mockCore([]);
    renderIn(<Rail />);
    const button = await switcher();
    await userEvent.setup().click(button);
    expect(names()).toEqual(["Alpha", "Bravo", "Charlie"]);
    expect(button).not.toHaveAttribute("aria-describedby");
    expect(document.querySelector("[data-timelock-mark]")).toBeNull();
  });

  it("marks a wallet with a glyph and words, near and open", async () => {
    mockCore([alertOf("c", OPEN, { on_top: false }), alertOf("b", CLOSING, { on_top: false })]);
    renderIn(<Rail />);
    await userEvent.setup().click(await switcher());
    const near = await screen.findByRole("menuitemradio", { name: /Bravo.*Recovery opens in about 12 days/ });
    expect(within(near).getByText("Recovery opens in about 12 days")).toBeInTheDocument();
    expect(near.querySelector("[data-glyph='clock']")).not.toBeNull();
    const open = screen.getByRole("menuitemradio", { name: /Charlie.*Recovery is open/ });
    expect(within(open).getByText("Recovery is open")).toBeInTheDocument();
    expect(open.querySelector("[data-glyph='lock-open']")).not.toBeNull();
    // Marked, not raised.
    expect(names()).toEqual(["Alpha", "Bravo", "Charlie"]);
  });

  it("tells on the closed button the active wallet's alert, and that another has one", async () => {
    mockCore([alertOf("a"), alertOf("b")]);
    renderIn(<Rail />);
    const button = await switcher();
    await waitFor(() =>
      expect(button).toHaveAccessibleDescription(
        "Recovery opens in about 12 days. Another wallet has a timelock alert",
      ),
    );
    // Each line says whose it is: this wallet's stands alone, the other
    // one's under its name.
    const line = (whose: string) =>
      button.querySelector<HTMLElement>(`[data-timelock-line="${whose}"]`);
    expect(line("own")).toHaveTextContent(/^Recovery opens in about 12 days$/);
    expect(line("other")).toHaveTextContent(/^BravoRecovery opens in about 12 days$/);
  });

  it("gives the date of an old sync on a line of its own", async () => {
    mockCore([alertOf("a", CLOSING, { stale: true }), alertOf("b", OPEN, { stale: true })]);
    renderIn(<Rail />);
    const button = await switcher();
    const synced = `last synced ${formatDate(CLOSING.as_of)}`;
    await waitFor(() =>
      expect(button).toHaveAccessibleDescription(
        `Recovery opens in about 12 days, ${synced}. Another wallet has a timelock alert`,
      ),
    );
    // Whole, where the sentence beside it would be cut.
    const line = button.querySelector<HTMLElement>('[data-timelock-line="own"]')!;
    expect(within(line).getByText(synced)).toBeInTheDocument();
    await userEvent.setup().click(button);
    const open = screen.getByRole("menuitemradio", { name: /Bravo.*Recovery is open/ });
    expect(within(open).getByText(`last synced ${formatDate(OPEN.as_of)}`)).toBeInTheDocument();
  });

  it("does not count the active wallet as another one", async () => {
    mockCore([alertOf("a")]);
    renderIn(<Rail />);
    const button = await switcher();
    await waitFor(() =>
      expect(button).toHaveAccessibleDescription("Recovery opens in about 12 days"),
    );
    expect(button.querySelector('[data-timelock-line="own"]')).not.toBeNull();
    expect(button.querySelector('[data-timelock-line="other"]')).toBeNull();
  });

  it("keeps the glyph at the corner of the icon when folded", async () => {
    useUi.setState({ sidebarCollapsed: true });
    mockCore([alertOf("b")]);
    renderIn(<Rail />);
    const button = await switcher();
    await waitFor(() => expect(button.querySelector("[data-timelock-corner]")).not.toBeNull());
    expect(button).toHaveAttribute("title", "Alpha · Another wallet has a timelock alert");
  });

  /** jsdom lays nothing out: every row is 40px tall, 48px apart, in the
      order of the document. */
  function mockGeometry() {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
      this: HTMLElement,
    ) {
      const all = rows().map((row) => row.parentElement);
      const index = all.indexOf(this);
      const top = index === -1 ? 0 : index * 48;
      const bottom = index === -1 ? 0 : top + 40;
      return { top, bottom, height: bottom - top, left: 0, right: 0, width: 0, x: 0, y: top } as DOMRect;
    });
  }

  it("raises a wallet without a grip, and moves the others among themselves", async () => {
    const core = mockCore([alertOf("c")]);
    renderIn(<Rail />);
    await userEvent.setup().click(await switcher());
    await waitFor(() => expect(names()).toEqual(["Charlie", "Alpha", "Bravo"]));
    mockGeometry();
    const grips = screen
      .getByRole("menu", { name: "Wallets" })
      .querySelectorAll("[title='Drag to reorder']");
    expect(grips).toHaveLength(2);

    // Alpha, the first that moves, past Bravo.
    fireEvent.pointerDown(grips[0], { button: 0, clientY: 68 });
    fireEvent.pointerMove(grips[0], { clientY: 130 });
    fireEvent.pointerUp(grips[0]);
    expect(names()).toEqual(["Charlie", "Bravo", "Alpha"]);
    // The raised one is not in what the vault is asked to order.
    await waitFor(() => expect(core.reordered).toEqual([["b", "a"]]));
  });
});

describe("Settings › Wallets", () => {
  it("marks the wallet, and keeps the order chosen by hand", async () => {
    mockCore([alertOf("c")]);
    renderIn(<WalletsSection wallets={WALLETS} gapLimit={20} />);
    const pill = await screen.findByText("Recovery opens in about 12 days");
    const listed = screen.getAllByRole("listitem");
    expect(listed.map((item) => within(item).queryByText(/Alpha|Bravo|Charlie/)?.textContent)).toEqual(
      ["Alpha", "Bravo", "Charlie"],
    );
    expect(listed[2]).toContainElement(pill);
    expect(pill.closest("[data-tone]")).toHaveAttribute("data-tone", "pending");
    expect(listed[2]).not.toHaveTextContent("last synced");
  });

  it("gives the date of an old sync under the name", async () => {
    mockCore([alertOf("b", OPEN, { stale: true })]);
    renderIn(<WalletsSection wallets={WALLETS} gapLimit={20} />);
    const date = formatDate(OPEN.as_of);
    const line = await screen.findByText(`Descriptor wallet, last synced ${date}`);
    expect(screen.getAllByRole("listitem")[1]).toContainElement(line);
  });
});

describe("the Policy page", () => {
  it("says the alert, mutes it until the core has something new, and brings it back", async () => {
    const core = mockCore([alertOf("a")]);
    renderIn(<PolicyView walletId="a" />);
    const user = userEvent.setup();
    const said = await screen.findByText("Recovery opens in about 12 days for 1 of 2 coins.");
    expect(said.closest("[data-tone]")).toHaveAttribute("data-tone", "info");

    const button = screen.getByRole("button", { name: "Mute" });
    await user.click(button);
    const muted = await screen.findByText("Muted until the path opens.");
    expect(muted.closest("[data-tone]")).toHaveAttribute("data-tone", "neutral");
    expect(core.mutes).toEqual([{ id: "a", muted: true }]);
    // The same button through both: the keyboard is not thrown back.
    expect(screen.getByRole("button", { name: "Unmute" })).toBe(button);
    expect(button).toHaveFocus();

    await user.click(button);
    expect(
      await screen.findByText("Recovery opens in about 12 days for 1 of 2 coins."),
    ).toBeInTheDocument();
    expect(core.mutes).toEqual([
      { id: "a", muted: true },
      { id: "a", muted: false },
    ]);
  });

  it("says a mute the vault refused, and leaves the alert", async () => {
    const core = mockCore([alertOf("a", OPEN)]);
    core.refuse = true;
    renderIn(<PolicyView walletId="a" />);
    await userEvent.setup().click(await screen.findByRole("button", { name: "Mute" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Not saved: the disk is full");
    expect(screen.getByText("Recovery is open.")).toBeInTheDocument();
  });

  it("has no note for a wallet with no alert, whatever another one says", async () => {
    mockCore([alertOf("b")]);
    const client = renderIn(<PolicyView walletId="a" />);
    await waitFor(() =>
      expect(client.getQueryData(["wallets", "signet", "timelock-alerts"])).toBeDefined(),
    );
    await screen.findByText("Descriptor");
    expect(screen.queryByRole("button", { name: "Mute" })).not.toBeInTheDocument();
  });
});
