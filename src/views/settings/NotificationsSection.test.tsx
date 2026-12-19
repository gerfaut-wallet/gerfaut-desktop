import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { BackendConfig, Network, PreferencesChange, WatchStatus } from "../../lib/ipc";
import { useUi } from "../../state/store";
import { PREFERENCES } from "../../test/fixtures";
import { NotificationsSection } from "./NotificationsSection";

const OFF: WatchStatus = {
  state: "off",
  transport: null,
  server: null,
  detail: null,
  watched_scripts: 0,
  pushed_scripts: 0,
  left_out_scripts: 0,
  left_out_wallets: 0,
  wallets: [],
};

interface Desk {
  status: WatchStatus;
  /** The alerts preference, as the vault holds it. */
  alerts: boolean;
  tests: number;
  refuseTest: boolean;
  /** The networks of the wallets in the vault, one entry per wallet. */
  wallets: Network[];
  /** The networks the card asked for the wallets of. */
  listed: Network[];
}

/** The alerts after a change to the preferences. */
function alertsOf(change: unknown, before: boolean): boolean {
  return (change as PreferencesChange).notify_new_tx ?? before;
}

function mockDesk(status: WatchStatus = OFF): Desk {
  const desk: Desk = { status, alerts: false, tests: 0, refuseTest: false, wallets: ["mainnet"], listed: [] };
  mockIPC((cmd, args) => {
    const payload = (args ?? {}) as Record<string, unknown>;
    switch (cmd) {
      case "live_status":
        return { enabled: desk.alerts, status: desk.status };
      case "list_wallets":
        desk.listed.push(payload.network as Network);
        return desk.wallets
          .filter((network) => network === payload.network)
          .map((network, index) => ({ id: `w-${index}`, network }));
      case "set_preferences":
        desk.alerts = alertsOf(payload.change, desk.alerts);
        return { ...PREFERENCES, notify_new_tx: desk.alerts };
      case "send_test_notification":
        desk.tests += 1;
        if (desk.refuseTest) {
          return Promise.reject({ kind: "notification", message: "no notification server" });
        }
        return undefined;
      default:
        throw new Error(`unexpected command ${cmd}`);
    }
  });
  return desk;
}

function renderCard(
  backends: Partial<Record<Network, BackendConfig>> = {},
  network: Network = "mainnet",
) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <NotificationsSection settings={{ backends, active_network: network }} />
    </QueryClientProvider>,
  );
}

const statusLine = () => screen.getByRole("status", { name: "Live watch status" });

beforeEach(() => {
  useUi.setState({ notifyNewTx: false });
});
afterEach(() => {
  vi.restoreAllMocks();
  clearMocks();
});

describe("Settings › Notifications", () => {
  it("is off until asked for, and no longer offers a rhythm", async () => {
    mockDesk();
    renderCard();
    expect(screen.getByRole("switch", { name: "Notify about new transactions" })).not.toBeChecked();
    expect(statusLine()).toHaveTextContent("Off");
    expect(screen.queryByText("Check while open")).not.toBeInTheDocument();
  });

  it("writes the preference the Rust side starts the watch on, and shows where it stands", async () => {
    const desk = mockDesk({
      ...OFF,
      state: "connected",
      transport: "electrum",
      server: "mempool.space",
      watched_scripts: 42,
      pushed_scripts: 42,
    });
    renderCard();
    const user = userEvent.setup();

    await user.click(screen.getByRole("switch", { name: "Notify about new transactions" }));
    await waitFor(() => expect(desk.alerts).toBe(true));
    await waitFor(() =>
      expect(statusLine()).toHaveTextContent("Connected · Electrum · mempool.space"),
    );
  });

  /** The vault writes the preference and the Rust side starts the watch
      before either answers: meanwhile the line says the watch is on its
      way, not "Off" under a switch that says on. */
  it("says the watch is connecting while it starts", async () => {
    const desk = mockDesk();
    let started: () => void = () => {};
    mockIPC((cmd, args) => {
      const payload = (args ?? {}) as Record<string, unknown>;
      if (cmd === "live_status") {
        return { enabled: desk.alerts, status: desk.status };
      }
      if (cmd === "set_preferences") {
        return new Promise((resolve) => {
          started = () => {
            desk.alerts = alertsOf(payload.change, desk.alerts);
            desk.status = { ...OFF, state: "connected", transport: "electrum", server: "node.example" };
            resolve({ ...PREFERENCES, notify_new_tx: desk.alerts });
          };
        });
      }
      throw new Error(`unexpected command ${cmd}`);
    });
    renderCard();
    await waitFor(() => expect(statusLine()).toHaveTextContent("Off"));
    const user = userEvent.setup();

    await user.click(screen.getByRole("switch", { name: "Notify about new transactions" }));
    expect(statusLine()).toHaveTextContent("Connecting…");
    started();
    await waitFor(() =>
      expect(statusLine()).toHaveTextContent("Connected · Electrum · node.example"),
    );
  });

  /** On, with no wallet on the network in use, the watch has nothing to
      follow: the line says what turns it on, as on Android. A wallet on
      another network does not count, and off is only off. */
  it("says the watch waits for a wallet on this network", async () => {
    const desk = mockDesk();
    desk.wallets = ["mainnet"];
    renderCard({}, "signet");
    const user = userEvent.setup();
    await waitFor(() => expect(statusLine()).toHaveTextContent(/^Off$/));

    await user.click(screen.getByRole("switch", { name: "Notify about new transactions" }));
    await waitFor(() => expect(desk.alerts).toBe(true));
    await waitFor(() => expect(statusLine()).toHaveTextContent("Off until you add a wallet."));
    expect(statusLine()).not.toHaveTextContent("Connecting…");
  });

  it("says a bare Off when the network holds a wallet and the watch is off", async () => {
    useUi.setState({ notifyNewTx: true });
    const desk = mockDesk();
    desk.alerts = true;
    desk.wallets = ["signet"];
    renderCard({}, "signet");
    await waitFor(() => expect(desk.listed).toEqual(["signet"]));
    await waitFor(() => expect(statusLine()).toHaveTextContent(/^Off$/));
  });

  it("says why it is reconnecting, and that an Esplora backend is polled", async () => {
    useUi.setState({ notifyNewTx: true });
    const desk = mockDesk({
      ...OFF,
      state: "reconnecting",
      transport: "electrum",
      server: "node.example",
      detail: "connection refused",
    });
    desk.alerts = true;
    const first = renderCard({ mainnet: { type: "custom_electrum", url: "ssl://node.example:50002" } });
    await waitFor(() =>
      expect(statusLine()).toHaveTextContent("Reconnecting… · Electrum · node.example"),
    );
    expect(screen.getByText("Connection refused.")).toBeInTheDocument();
    first.unmount();

    desk.status = { ...OFF, state: "polling", transport: "esplora_polling", server: "esplora.example" };
    renderCard({ mainnet: { type: "custom_esplora", url: "https://esplora.example/api" } });
    await waitFor(() =>
      expect(statusLine()).toHaveTextContent("Polling every minute · esplora.example"),
    );
  });

  it("says what the open connection tells the server, and where it goes when no server was named", () => {
    mockDesk();
    const automatic = renderCard({}, "mainnet");
    expect(
      screen.getByText(/which learns what a sync already tells it and how long Gerfaut stays connected\./),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/With the Automatic backend, that is an Electrum server of an operator already in the rotation\./),
    ).toBeInTheDocument();
    automatic.unmount();

    renderCard({ mainnet: { type: "custom_electrum", url: "ssl://node.example:50002" } });
    expect(screen.queryByText(/With the Automatic backend/)).not.toBeInTheDocument();
  });

  it("says the server of Automatic through Tor is reached at its .onion address", () => {
    mockDesk();
    renderCard({ mainnet: { type: "public_esplora", tor: true } }, "mainnet");
    expect(
      screen.getByText(
        /With the Automatic backend, that is an Electrum server of an operator already in the rotation, at its \.onion address\./,
      ),
    ).toBeInTheDocument();
  });

  it("names no Electrum server through Tor where no operator publishes one at a .onion", () => {
    mockDesk();
    renderCard({ signet: { type: "public_esplora", tor: true } }, "signet");
    expect(
      screen.getByText(/With the Automatic backend, that is a server already in the rotation, at its \.onion address\./),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Electrum server/)).not.toBeInTheDocument();
  });

  /** Short of room, the watch says what it leaves to the syncs and the
      way out; on the user's own node there is no further way out. */
  it("says what it leaves to the syncs, and offers the own node", async () => {
    useUi.setState({ notifyNewTx: true, settingsSection: "notifications" });
    const short: WatchStatus = {
      ...OFF,
      state: "connected",
      transport: "electrum",
      server: "electrum.example.org",
      watched_scripts: 2_000,
      pushed_scripts: 2_000,
      left_out_scripts: 1_240,
      left_out_wallets: 2,
      wallets: [],
      left_out: {
        reason: "live_limit",
        limits: { per_wallet: 200, total: 2_000 },
        own_node: false,
        remedy: { type: "own_node", limits: { per_wallet: 20_000, total: 20_000 } },
      },
    };
    const desk = mockDesk(short);
    desk.alerts = true;
    const first = renderCard({}, "mainnet");
    expect(
      await screen.findByText(
        // The matcher reads a no-break space as a space.
        "The live watch follows at most 200 addresses per wallet and 2 000 in all. 1 240 addresses of 2 wallets are checked at the next sync instead. Connect your own node and turn on \"This is my node\" in Network to follow up to 20 000.",
      ),
    ).toBeInTheDocument();
    const user = userEvent.setup();
    await user.click(screen.getByRole("button", { name: "Node settings" }));
    expect(useUi.getState().view).toBe("settings");
    expect(useUi.getState().settingsSection).toBe("network");
    first.unmount();

    // At the own node's cap: the cap is all there is to say.
    desk.status = {
      ...short,
      watched_scripts: 20_000,
      pushed_scripts: 20_000,
      left_out_scripts: 1,
      left_out_wallets: 1,
      left_out: {
        reason: "live_limit",
        limits: { per_wallet: 20_000, total: 20_000 },
        own_node: true,
        remedy: null,
      },
    };
    renderCard({
      mainnet: { type: "custom_electrum", url: "ssl://node.example:50002", own_node: true },
    });
    expect(
      await screen.findByText(
        "The live watch follows at most 20 000 addresses, even on your own node. 1 address of 1 wallet is checked at the next sync instead.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Node settings" })).not.toBeInTheDocument();
  });

  /** On the user's own node, addresses the server refused: the note says
      so, and names the setting the core named for the server it runs,
      which no button of the app reaches. */
  it("names the node's own limit when it refuses addresses", async () => {
    useUi.setState({ notifyNewTx: true, settingsSection: "notifications" });
    const desk = mockDesk({
      ...OFF,
      state: "connected",
      transport: "electrum",
      server: "node.example",
      watched_scripts: 4_000,
      pushed_scripts: 3_700,
      left_out_scripts: 300,
      left_out_wallets: 1,
      wallets: [],
      server_software: "Fulcrum 1.12.0",
      left_out: {
        reason: "server_refused",
        limits: { per_wallet: 20_000, total: 20_000 },
        own_node: true,
        remedy: { type: "raise_server_limit", server: "fulcrum", settings: ["max_subs_per_ip"] },
      },
    });
    desk.alerts = true;
    renderCard({
      mainnet: { type: "custom_electrum", url: "ssl://node.example:50002", own_node: true },
    });
    expect(
      await screen.findByText(
        "Your node refuses some of the addresses the live watch asks it to follow. 300 addresses of 1 wallet are checked at the next sync instead. Raise max_subs_per_ip in the Fulcrum configuration to follow them all.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Node settings" })).not.toBeInTheDocument();
  });

  it("says nothing of room while every address is followed, or the watch is off", async () => {
    const desk = mockDesk({
      ...OFF,
      state: "connected",
      transport: "electrum",
      server: "electrum.example.org",
      watched_scripts: 36,
      pushed_scripts: 36,
    });
    useUi.setState({ notifyNewTx: true });
    desk.alerts = true;
    renderCard();
    await waitFor(() => expect(statusLine()).toHaveTextContent("Connected"));
    expect(screen.queryByText(/checked at the next sync/)).not.toBeInTheDocument();
  });

  it("sends a test notification and says what to check, or what the system answered", async () => {
    const desk = mockDesk();
    renderCard();
    const user = userEvent.setup();

    await user.click(screen.getByRole("button", { name: "Send a test notification" }));
    expect(await screen.findByText(/^Sent\. If nothing appeared, allow notifications/)).toBeInTheDocument();
    expect(desk.tests).toBe(1);

    desk.refuseTest = true;
    await user.click(screen.getByRole("button", { name: "Send a test notification" }));
    expect(
      await screen.findByText("The system refused the notification: no notification server"),
    ).toBeInTheDocument();
  });
});
