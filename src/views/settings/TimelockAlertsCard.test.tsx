import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type {
  PreferencesChange,
  Settings,
  TimelockAlertsChange,
  WalletMeta,
  WalletTimelockAlerts,
} from "../../lib/ipc";
import { DEFAULT_TIMELOCK_ALERTS, timelockAlertsOf } from "../../lib/timelocks";
import { keys, useSettings, useWallets } from "../../state/queries";
import { useUi } from "../../state/store";
import { coreCase } from "../../test/core";
import { PREFERENCES } from "../../test/fixtures";
import { TimelockAlertsCard } from "./TimelockAlertsCard";

const SETTINGS: Settings = {
  ...coreCase<Settings>("Settings", "fresh"),
  active_network: "signet",
};
const WALLET = coreCase<WalletMeta>("WalletMeta", "own_timelock_alerts");
const meta = (id: string, name: string): WalletMeta => {
  const { timelock_alerts: _own, ...rest } = WALLET;
  return { ...rest, id, name };
};

/** A vault that keeps what it is told, refuses while `refuse` is set,
    and records every write. */
interface Vault {
  settings: Settings;
  wallets: WalletMeta[];
  withTimelocks: string[];
  withoutRecovery: string[];
  refuse: boolean;
  writes: { cmd: string; args: unknown }[];
  reads: string[];
}

function openVault(start: Partial<Vault> = {}): Vault {
  const vault: Vault = {
    settings: SETTINGS,
    wallets: [],
    withTimelocks: [],
    withoutRecovery: [],
    refuse: false,
    writes: [],
    reads: [],
    ...start,
  };
  mockIPC((cmd, args) => {
    const write = () => {
      vault.writes.push({ cmd, args });
      if (vault.refuse) throw { kind: "storage", message: "the disk is full" };
    };
    switch (cmd) {
      case "get_settings":
        return vault.settings;
      case "list_wallets":
        return vault.wallets;
      case "wallets_with_timelocks":
        return vault.withTimelocks;
      case "wallets_without_recovery":
        return vault.withoutRecovery;
      case "wallet_policy":
      case "timelock_alerts":
        vault.reads.push(cmd);
        return [];
      case "set_preferences":
        write();
        return { ...PREFERENCES, ...(args as { change: PreferencesChange }).change };
      case "set_timelock_settings": {
        write();
        const { change } = args as { change: TimelockAlertsChange };
        const timelock_alerts = { ...timelockAlertsOf(vault.settings), ...change };
        vault.settings = { ...vault.settings, timelock_alerts };
        return timelock_alerts;
      }
      case "set_wallet_timelock_alerts": {
        write();
        const { id, alerts } = args as { id: string; alerts: WalletTimelockAlerts };
        vault.wallets = vault.wallets.map((wallet) =>
          wallet.id === id ? { ...wallet, timelock_alerts: alerts } : wallet,
        );
        return undefined;
      }
      default:
        throw new Error(`unexpected command ${cmd}`);
    }
  });
  return vault;
}

/** The card over the cache, as the settings page feeds it. */
function Page() {
  const settings = useSettings();
  const wallets = useWallets("signet");
  if (!settings.data || !wallets.data) return null;
  return <TimelockAlertsCard settings={settings.data} wallets={wallets.data} />;
}

async function renderCard() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <Page />
    </QueryClientProvider>,
  );
  await screen.findByRole("heading", { name: "Timelock alerts" });
  return client;
}

const toggle = (name: string) => screen.getByRole("switch", { name });
const near = (name: string | RegExp = "Near means less than") =>
  screen.getByRole("textbox", { name });

async function choose(user: ReturnType<typeof userEvent.setup>, name: string, label: string) {
  await user.click(screen.getByRole("combobox", { name }));
  const list = await screen.findByRole("listbox", { name });
  await user.click(within(list).getByRole("option", { name: label }));
}

beforeEach(() => useUi.setState({ notifyTimelocks: false, toast: null }));
afterEach(() => clearMocks());

describe("Settings › Notifications, the timelock alerts", () => {
  it("does nothing until asked: every switch off, thirty days", async () => {
    openVault();
    await renderCard();
    for (const name of [
      "Notify me about timelocks",
      "Mark in the wallet list",
      "Move to the top of the list",
    ]) {
      expect(toggle(name)).not.toBeChecked();
    }
    expect(near()).toHaveValue("30");
    // The Policy page follows the threshold whatever the switches say;
    // the paths and the reminders wait for one that uses them.
    expect(near()).toBeEnabled();
    for (const radio of screen.getAllByRole("radio")) expect(radio).toBeDisabled();
    for (const box of screen.getAllByRole("checkbox")) expect(box).toBeDisabled();
  });

  it("writes each switch on its own, and the paths follow any of them", async () => {
    const vault = openVault();
    await renderCard();
    const user = userEvent.setup();

    await user.click(toggle("Mark in the wallet list"));
    await waitFor(() => expect(toggle("Mark in the wallet list")).toBeChecked());
    await waitFor(() => expect(screen.getByRole("radio", { name: "Recovery only" })).toBeEnabled());
    await user.click(screen.getByRole("radio", { name: "Recovery only" }));
    await waitFor(() => expect(screen.getByRole("radio", { name: "Recovery only" })).toBeChecked());
    await user.click(toggle("Move to the top of the list"));
    await waitFor(() => expect(toggle("Move to the top of the list")).toBeChecked());
    await waitFor(() =>
      expect(vault.writes).toEqual([
        { cmd: "set_timelock_settings", args: { change: { badge: true } } },
        { cmd: "set_timelock_settings", args: { change: { paths: "recovery" } } },
        { cmd: "set_timelock_settings", args: { change: { on_top: true } } },
      ]),
    );
  });

  it("keeps the notifications as a preference of this device, and reads the alerts again", async () => {
    const vault = openVault();
    const client = await renderCard();
    // Shown elsewhere in the app: the core lists nothing while no one asks.
    client.setQueryData(keys.timelockAlerts("signet"), []);
    const user = userEvent.setup();
    await user.click(toggle("Notify me about timelocks"));
    await waitFor(() =>
      expect(vault.writes).toEqual([
        { cmd: "set_preferences", args: { change: { notify_timelocks: true } } },
      ]),
    );
    await waitFor(() =>
      expect(client.getQueryState(keys.timelockAlerts("signet"))?.isInvalidated).toBe(true),
    );
    expect(screen.getByRole("checkbox", { name: "7 days" })).toBeEnabled();
  });

  it("puts a switch the vault refused back, and says why under it", async () => {
    openVault({ refuse: true });
    await renderCard();
    const user = userEvent.setup();
    for (const name of ["Mark in the wallet list", "Notify me about timelocks"]) {
      await user.click(toggle(name));
      expect(await screen.findByRole("alert")).toHaveTextContent("Not saved: the disk is full");
      await waitFor(() => expect(toggle(name)).not.toBeChecked());
    }
  });

  it("takes a threshold on Enter or on leaving, and reads the policies again", async () => {
    const vault = openVault();
    const client = await renderCard();
    client.setQueryData(keys.policy("w-1"), {});
    const user = userEvent.setup();
    await user.clear(near());
    await user.type(near(), "60{Enter}");
    await waitFor(() =>
      expect(vault.writes).toEqual([
        {
          cmd: "set_timelock_settings",
          args: { change: { threshold: { unit: "days", value: 60 } } },
        },
      ]),
    );
    await waitFor(() =>
      expect(client.getQueryState(keys.policy("w-1"))?.isInvalidated).toBe(true),
    );
    expect(near()).toHaveValue("60");
  });

  it("puts back a threshold out of bounds, and one the vault refused", async () => {
    const vault = openVault();
    await renderCard();
    const user = userEvent.setup();
    for (const typed of ["0", "731"]) {
      await user.clear(near());
      await user.type(near(), typed);
      await user.tab();
      expect(near()).toHaveValue("30");
    }
    expect(vault.writes).toEqual([]);

    vault.refuse = true;
    await user.clear(near());
    await user.type(near(), "45{Enter}");
    expect(await screen.findByRole("alert")).toHaveTextContent("Not saved: the disk is full");
    await waitFor(() => expect(near()).toHaveValue("30"));
  });

  it("changes the unit without changing what is meant", async () => {
    const vault = openVault();
    await renderCard();
    const user = userEvent.setup();
    await choose(user, "Near means less than, unit", "blocks");
    await waitFor(() => expect(near()).toHaveValue("4320"));
    expect(vault.writes).toEqual([
      {
        cmd: "set_timelock_settings",
        args: { change: { threshold: { unit: "blocks", value: 4_320 } } },
      },
    ]);
  });

  it("offers the reminders under the threshold only, and keeps the others set", async () => {
    useUi.setState({ notifyTimelocks: true });
    const vault = openVault({
      settings: {
        ...SETTINGS,
        timelock_alerts: { ...DEFAULT_TIMELOCK_ALERTS, reminders: [90, 10] },
      },
    });
    await renderCard();
    const user = userEvent.setup();
    const names = () =>
      screen.getAllByRole("checkbox").map((box) => (box as HTMLInputElement).labels![0].textContent);
    expect(names()).toEqual(["14 days", "10 days", "7 days", "3 days", "1 day"]);
    expect(screen.getByRole("checkbox", { name: "10 days" })).toBeChecked();

    await user.click(screen.getByRole("checkbox", { name: "14 days" }));
    await waitFor(() => expect(screen.getByRole("checkbox", { name: "14 days" })).toBeChecked());
    await user.click(screen.getByRole("checkbox", { name: "10 days" }));
    await waitFor(() =>
      expect(vault.writes.map((write) => write.args)).toEqual([
        { change: { reminders: [90, 14, 10] } },
        { change: { reminders: [90, 14] } },
      ]),
    );
  });

  it("has no reminder to offer under a day", async () => {
    openVault({
      settings: {
        ...SETTINGS,
        timelock_alerts: { ...DEFAULT_TIMELOCK_ALERTS, threshold: { unit: "days", value: 1 } },
      },
    });
    await renderCard();
    expect(screen.queryByText("Remind me again")).not.toBeInTheDocument();
  });

  it("says so when no wallet has a timelock", async () => {
    openVault({ wallets: [meta("w-1", "Hot")] });
    await renderCard();
    expect(
      await screen.findByText("No wallet on this network has a timelock."),
    ).toBeInTheDocument();
    expect(screen.queryByText("Hot")).not.toBeInTheDocument();
  });

  it("gives a wallet its own rules, turns it off, and brings it back", async () => {
    const vault = openVault({
      wallets: [meta("w-1", "Hot"), meta("w-2", "Vault")],
      withTimelocks: ["w-2"],
    });
    await renderCard();
    const user = userEvent.setup();
    const select = "Timelock alerts of Vault";
    expect(await screen.findByRole("combobox", { name: select })).toHaveTextContent("Same as above");
    expect(screen.queryByText("Hot")).not.toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: /for Vault/ })).not.toBeInTheDocument();

    await choose(user, select, "Its own settings");
    const own = await screen.findByRole("textbox", { name: "Near means less than, for Vault" });
    expect(own).toHaveValue("30");
    await user.clear(own);
    await user.type(own, "90{Enter}");
    await waitFor(() => expect(own).toHaveValue("90"));
    // The settings above are not touched.
    expect(near()).toHaveValue("30");

    await choose(user, select, "Off");
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: select })).toHaveTextContent("Off"),
    );
    await choose(user, select, "Same as above");
    await waitFor(() =>
      expect(vault.writes.map((write) => (write.args as { alerts: unknown }).alerts)).toEqual([
        { enabled: true, threshold: { unit: "days", value: 30 }, paths: "all" },
        { enabled: true, threshold: { unit: "days", value: 90 }, paths: "all" },
        { enabled: false },
        { enabled: true },
      ]),
    );
    expect(screen.queryByRole("textbox", { name: /for Vault/ })).not.toBeInTheDocument();
  });

  it("says which wallets have no path named Recovery, while they follow it", async () => {
    const recovery = { ...timelockAlertsOf(SETTINGS), paths: "recovery", badge: true } as const;
    openVault({
      settings: { ...SETTINGS, timelock_alerts: recovery },
      wallets: [meta("w-1", "Plan"), meta("w-2", "Vault")],
      withTimelocks: ["w-1", "w-2"],
      withoutRecovery: ["w-2"],
    });
    await renderCard();
    const user = userEvent.setup();
    const words = "No path of this wallet is named Recovery, so it gets no alert.";
    const said = await screen.findByText(words);
    expect(said.closest("li")).toHaveTextContent("Vault");

    // Turned off, or on every path, there is nothing to say of it.
    await choose(user, "Timelock alerts of Vault", "Off");
    await waitFor(() => expect(screen.queryByText(words)).not.toBeInTheDocument());
    await choose(user, "Timelock alerts of Vault", "Same as above");
    expect(await screen.findByText(words)).toBeInTheDocument();
    await user.click(screen.getByRole("radio", { name: "All" }));
    await waitFor(() => expect(screen.queryByText(words)).not.toBeInTheDocument());
  });

  it("offers the reminders of a wallet whose own threshold is further", async () => {
    openVault({
      wallets: [
        {
          ...meta("w-1", "Plan"),
          timelock_alerts: { enabled: true, threshold: { unit: "days", value: 60 } },
        },
      ],
      withTimelocks: ["w-1"],
    });
    await renderCard();
    expect(near()).toHaveValue("30");
    expect(screen.getByRole("checkbox", { name: "30 days" })).toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: "90 days" })).not.toBeInTheDocument();
  });

  it("puts a wallet's refused choice back, and says why", async () => {
    const vault = openVault({ wallets: [meta("w-2", "Vault")], withTimelocks: ["w-2"] });
    await renderCard();
    const user = userEvent.setup();
    await screen.findByRole("combobox", { name: "Timelock alerts of Vault" });
    vault.refuse = true;
    await choose(user, "Timelock alerts of Vault", "Off");
    expect(await screen.findByRole("alert")).toHaveTextContent("Not saved: the disk is full");
    expect(screen.getByRole("combobox", { name: "Timelock alerts of Vault" })).toHaveTextContent(
      "Same as above",
    );
  });
});
