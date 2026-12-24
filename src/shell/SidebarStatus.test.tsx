import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { mockIPC } from "@tauri-apps/api/mocks";
import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { MASKED, UNKNOWN } from "../lib/format";
import type { TorActivity, TotalBalance } from "../lib/ipc";
import { useUi } from "../state/store";
import { AllWallets, TorRow } from "./SidebarStatus";

/** The rail's status, over a vault that answers what the test says. */
function mount(
  ui: React.ReactNode,
  answers: { total?: TotalBalance; tor?: TorActivity },
) {
  mockIPC((cmd) => {
    if (cmd === "total_balance") return answers.total;
    if (cmd === "tor_activity") return answers.tor;
    return undefined;
  });
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>{ui}</QueryClientProvider>,
  );
}

const total = (over: Partial<TotalBalance>): TotalBalance => ({
  network: "signet",
  total_sats: 0,
  wallets: 1,
  unsynced: 0,
  pending: null,
  ...over,
});

beforeEach(() => {
  act(() =>
    useUi.setState({
      masked: false,
      unit: "btc",
      fiatEnabled: false,
      view: "home",
    }),
  );
});

describe("the total of every wallet", () => {
  it("is absent without a wallet", () => {
    const { container } = mount(
      <AllWallets network="signet" walletCount={0} />,
      {},
    );
    expect(container.querySelector("[data-all-wallets]")).toBeNull();
  });

  it("is the wallet's own figure with one wallet", async () => {
    mount(<AllWallets network="signet" walletCount={1} />, {
      total: total({ total_sats: 82_738_900 }),
    });
    expect(await screen.findByText("0.82738900 BTC")).toBeInTheDocument();
    expect(screen.getByText("All wallets")).toBeInTheDocument();
  });

  it("is the core's total with several wallets, and says which have not synced", async () => {
    mount(<AllWallets network="signet" walletCount={4} />, {
      total: total({ total_sats: 150_000_000, wallets: 4, unsynced: 1 }),
    });
    expect(await screen.findByText("1.50000000 BTC")).toBeInTheDocument();
    expect(screen.getByText("1 wallet not synced yet")).toBeInTheDocument();
  });

  it("shows the dash while no wallet has synced, never the vault's zero", async () => {
    mount(<AllWallets network="signet" walletCount={2} />, {
      total: total({ wallets: 2, unsynced: 2 }),
    });
    expect(await screen.findByText(UNKNOWN)).toBeInTheDocument();
    expect(screen.queryByText(/0\.00000000/)).toBeNull();
  });

  it("is hidden with the amounts", async () => {
    act(() => useUi.setState({ masked: true }));
    mount(<AllWallets network="signet" walletCount={2} />, {
      total: total({ total_sats: 150_000_000, wallets: 2 }),
    });
    expect(await screen.findByText(MASKED)).toBeInTheDocument();
    expect(screen.queryByText(/1\.5/)).toBeNull();
  });
});

describe("the Tor row", () => {
  const cases: [TorActivity, string, RegExp][] = [
    [{ state: "off" }, "Tor off", /reached directly/],
    [{ state: "standby" }, "Tor not started", /next sync/],
    [
      { state: "connecting", percent: 40 },
      "Connecting to Tor… 40%",
      /wait for Tor/,
    ],
    [
      { state: "connecting", percent: null },
      "Connecting to Tor…",
      /wait for Tor/,
    ],
    [{ state: "on", via: "embedded" }, "Tor on", /built-in Tor/],
    [{ state: "on", via: "system" }, "Tor on", /running on this computer/],
    [
      { state: "failed", error: "no Tor proxy answers at 127.0.0.1:9050" },
      "Tor failed",
      /127\.0\.0\.1:9050/,
    ],
  ];
  for (const [activity, label, detail] of cases) {
    it(`says "${label}" for ${JSON.stringify(activity)}`, async () => {
      mount(<TorRow collapsed={false} />, { tor: activity });
      const row = await screen.findByRole("button", { name: label });
      expect(row).toHaveAccessibleDescription(detail);
    });
  }

  it("draws each state in a shape of its own, never in the chain's red", async () => {
    const shapes = new Set<string>();
    for (const [activity, label] of cases) {
      const { unmount } = mount(<TorRow collapsed={false} />, { tor: activity });
      const row = await screen.findByRole("button", { name: label });
      const mark = row.querySelector("svg");
      const shape = [...(mark?.classList ?? [])].find((name) =>
        /^lucide-(?!icon)/.test(name),
      );
      if (shape) shapes.add(`${activity.state}:${shape}`);
      expect(row.outerHTML).not.toMatch(/\b(text|bg|border)-alert\b/);
      unmount();
    }
    // One shape per state, whatever the detail of the state.
    const byState = new Map([...shapes].map((s) => s.split(":") as [string, string]));
    expect(byState.size).toBe(5);
    expect(new Set(byState.values()).size).toBe(5);
  });

  it("gives the reason of a failure as a sentence of its own", async () => {
    const tor: TorActivity = {
      state: "failed",
      error: "no Tor proxy answers at 127.0.0.1:9050",
    };
    const reason = "No Tor proxy answers at 127.0.0.1:9050.";
    const { unmount } = mount(<TorRow collapsed={false} />, { tor });
    const row = await screen.findByRole("button", { name: "Tor failed" });
    expect(row).toHaveAccessibleDescription(reason);
    expect(row).toHaveAttribute("title", reason);
    unmount();

    mount(<TorRow collapsed />, { tor });
    const folded = await screen.findByRole("button", { name: "Tor failed" });
    expect(folded).toHaveAttribute("title", `Tor failed. ${reason}`);
  });

  it("keeps its name folded, and opens the Tor settings", async () => {
    mount(<TorRow collapsed />, { tor: { state: "on", via: "embedded" } });
    const row = await screen.findByRole("button", { name: "Tor on" });
    await userEvent.setup().click(row);
    expect(useUi.getState().view).toBe("settings");
    expect(useUi.getState().settingsSection).toBe("network");
  });
});
