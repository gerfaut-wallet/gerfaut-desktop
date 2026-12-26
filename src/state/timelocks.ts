// The timelock alerts, read from the core and written to the vault.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  Network,
  Settings,
  TimelockAlert,
  TimelockAlertsChange,
  WalletTimelockAlerts,
} from "../lib/ipc";
import { ipc } from "../lib/ipc";
import { timelockAlertsOf } from "../lib/timelocks";
import { keys } from "./queries";

/** How often the alerts are read again with nothing to ask for it: a
    deadline comes near without a sync. */
const ALERTS_EVERY_MS = 5 * 60_000;

/** The wallets of a network whose timelocks are near, the most pressing
    first. Under the wallets in the cache, so read again whenever they
    are: after a sync, a restore, a wallet added or removed. A read of
    the vault and nothing else, so offline too, and minimised. None
    while the read is on its way or when it fails: the pages of the
    wallet say the same locks. */
export function useTimelockAlerts(network: Network | undefined): TimelockAlert[] {
  const alerts = useQuery({
    queryKey: keys.timelockAlerts(network ?? "none"),
    queryFn: () => ipc.timelockAlerts(network!),
    enabled: network !== undefined,
    networkMode: "always",
    refetchInterval: ALERTS_EVERY_MS,
    refetchIntervalInBackground: true,
  });
  return alerts.data ?? NONE;
}

const NONE: TimelockAlert[] = [];

/** The ids of the wallets of a network that have a timelock at all. */
export function useWalletsWithTimelocks(network: Network) {
  return useQuery({
    queryKey: keys.walletsWithTimelocks(network),
    queryFn: () => ipc.walletsWithTimelocks(network),
    networkMode: "always",
  });
}

/** Those of them with no path named Recovery. */
export function useWalletsWithoutRecovery(network: Network) {
  return useQuery({
    queryKey: keys.walletsWithoutRecovery(network),
    queryFn: () => ipc.walletsWithoutRecovery(network),
    networkMode: "always",
  });
}

const SETTINGS_WRITE = ["timelock-settings"];

/** Changes some of the timelock alerts. The screen shows the change at
    once, and puts back the fields it was about when the vault refuses.
    The threshold also tones the Policy page and the UTXO list, so the
    policies are read again with the settings and the alerts. */
export function useSetTimelockSettings() {
  const client = useQueryClient();
  const show = (change: TimelockAlertsChange) =>
    client.setQueryData<Settings>(keys.settings, (settings) =>
      settings && {
        ...settings,
        timelock_alerts: { ...timelockAlertsOf(settings), ...change },
      },
    );
  return useMutation({
    mutationKey: SETTINGS_WRITE,
    // One write at a time, in the order they were made.
    scope: { id: SETTINGS_WRITE[0] },
    networkMode: "always",
    mutationFn: (change: TimelockAlertsChange) => ipc.setTimelockSettings(change),
    onMutate: async (change) => {
      // A read already on its way would put the old values back.
      await client.cancelQueries({ queryKey: keys.settings });
      const settings = client.getQueryData<Settings>(keys.settings);
      const before = settings && timelockAlertsOf(settings);
      show(change);
      return { before };
    },
    onError: (_error, change, context) => {
      const before = context?.before;
      if (!before) return;
      const fields = Object.keys(change) as (keyof TimelockAlertsChange)[];
      show(Object.fromEntries(fields.map((field) => [field, before[field]])));
    },
    onSettled: () => {
      // The last of several writes reads for all of them.
      if (client.isMutating({ mutationKey: SETTINGS_WRITE }) > 1) return;
      void client.invalidateQueries({ queryKey: keys.settings });
      void client.invalidateQueries({ queryKey: ["wallets"] });
      void client.invalidateQueries({ queryKey: ["policy"] });
    },
  });
}

/** Makes one wallet follow rules of its own. Settled once the list has
    been read back, so the row shows what the vault holds. */
export function useSetWalletTimelockAlerts() {
  const client = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: (args: { id: string; alerts: WalletTimelockAlerts }) =>
      ipc.setWalletTimelockAlerts(args.id, args.alerts),
    onSuccess: (_data, { id }) => {
      void client.invalidateQueries({ queryKey: keys.policy(id) });
      return client.invalidateQueries({ queryKey: ["wallets"] });
    },
  });
}

/** Mutes the alert of a wallet, or brings it back. Settled once the
    alerts have been read again: until when it is muted is the core's to
    say. */
export function useMuteTimelockAlert(network: Network) {
  const client = useQueryClient();
  return useMutation({
    networkMode: "always",
    mutationFn: (args: { id: string; muted: boolean }) =>
      ipc.muteTimelockAlert(args.id, args.muted),
    onSuccess: () => client.invalidateQueries({ queryKey: keys.timelockAlerts(network) }),
  });
}
