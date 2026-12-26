import { useQueryClient } from "@tanstack/react-query";
import { Clock } from "lucide-react";
import { useEffect, useId, useState } from "react";
import { Select } from "../../components/Select";
import type {
  AlertPaths,
  Network,
  Settings,
  Threshold,
  TimelockAlerts,
  TimelockAlertsChange,
  WalletMeta,
  WalletTimelockAlerts,
} from "../../lib/ipc";
import { plainMessage } from "../../lib/ipc";
import { sentence } from "../../lib/sentence";
import {
  FOLLOWS_THE_SETTINGS,
  parseThreshold,
  remindersOffered,
  thresholdIn,
  timelockAlertsOf,
} from "../../lib/timelocks";
import { counted } from "../../lib/format";
import { walletGlyph } from "../../lib/walletIcons";
import { keys } from "../../state/queries";
import { useUi } from "../../state/store";
import {
  useSetTimelockSettings,
  useSetWalletTimelockAlerts,
  useWalletsWithTimelocks,
  useWalletsWithoutRecovery,
} from "../../state/timelocks";
import { SaveFailure, SectionCard, Segmented, SettingRow, Toggle } from "./primitives";

/** The rows a refused change is said under. */
type Row = "notify" | "badge" | "on_top" | "threshold" | "paths" | "reminders";

/** The settings card of the timelocks that come near: what near means,
    what Gerfaut does about it, and the wallets that do it their own way.
    All of it off until asked for. */
export function TimelockAlertsCard({
  settings,
  wallets,
}: {
  settings: Pick<Settings, "active_network" | "timelock_alerts">;
  /** The wallets of the network in use, in the order chosen by hand. */
  wallets: WalletMeta[];
}) {
  const alerts = timelockAlertsOf(settings);
  const { notifyTimelocks, setNotifyTimelocks } = useUi();
  const save = useSetTimelockSettings();
  const client = useQueryClient();
  /** What the vault refused, under the row it was for. */
  const [failure, setFailure] = useState<{ row: Row; error: unknown } | null>(null);
  const failureOf = (row: Row) => (failure?.row === row ? failure.error : null);
  const ids = useId();

  /** Answers whether the vault took it. */
  const change = (row: Row, fields: TimelockAlertsChange): Promise<boolean> => {
    setFailure(null);
    return save.mutateAsync(fields).then(
      () => true,
      (error) => {
        setFailure({ row, error });
        return false;
      },
    );
  };

  /** One of the three does something with the paths; with all of them
      off, which ones count decides nothing. */
  const inUse = notifyTimelocks || alerts.badge || alerts.on_top;
  const reminders = remindersOffered(alerts, wallets);

  return (
    <SectionCard icon={<Clock size={20} strokeWidth={1.5} />} title="Timelock alerts">
      <div className="flex flex-col gap-4">
        <div>
          <SettingRow
            title="Notify me"
            hint="When a timelock gets near, at each reminder, and when its path opens, while Gerfaut is open, minimised or locked. Without Live watch, wallets with a timelock also sync every 12 hours."
            hintId={`${ids}-notify`}
          >
            <Toggle
              checked={notifyTimelocks}
              label="Notify me about timelocks"
              describedBy={`${ids}-notify`}
              onChange={(on) => {
                setFailure(null);
                setNotifyTimelocks(on)
                  // The core lists nothing while no one asks for it.
                  .then(() =>
                    client.invalidateQueries({
                      queryKey: keys.timelockAlerts(settings.active_network),
                    }),
                  )
                  .catch((error) => setFailure({ row: "notify", error }));
              }}
            />
          </SettingRow>
          <SaveFailure error={failureOf("notify")} />
        </div>

        <div>
          <SettingRow
            title="Mark in the wallet list"
            hint="The time left, next to the wallet."
            hintId={`${ids}-badge`}
          >
            <Toggle
              checked={alerts.badge}
              label="Mark in the wallet list"
              describedBy={`${ids}-badge`}
              onChange={(badge) => change("badge", { badge })}
            />
          </SettingRow>
          <SaveFailure error={failureOf("badge")} />
        </div>

        <div>
          <SettingRow
            title="Move to the top of the list"
            hint="Only while the alert lasts. Your own order stays as it is."
            hintId={`${ids}-top`}
          >
            <Toggle
              checked={alerts.on_top}
              label="Move to the top of the list"
              describedBy={`${ids}-top`}
              onChange={(on_top) => change("on_top", { on_top })}
            />
          </SettingRow>
          <SaveFailure error={failureOf("on_top")} />
        </div>

        <div>
          <SettingRow
            title="Near means less than"
            hint="Also what the Policy page and the UTXO list show in amber."
            hintId={`${ids}-threshold`}
          >
            <ThresholdField
              threshold={alerts.threshold}
              label="Near means less than"
              describedBy={`${ids}-threshold`}
              onChange={(threshold) => change("threshold", { threshold })}
            />
          </SettingRow>
          <SaveFailure error={failureOf("threshold")} />
        </div>

        <div>
          <SettingRow title="Paths">
            <PathsField
              paths={alerts.paths}
              label="Paths"
              disabled={!inUse}
              onChange={(paths) => change("paths", { paths })}
            />
          </SettingRow>
          <SaveFailure error={failureOf("paths")} />
        </div>

        {reminders.length > 0 && (
          <div>
            <p id={`${ids}-reminders`} className="font-ui text-sm font-medium text-text">
              Remind me again
            </p>
            <div
              role="group"
              aria-labelledby={`${ids}-reminders`}
              className="mt-1 flex flex-wrap gap-x-5"
            >
              {reminders.map((days) => (
                <label
                  key={days}
                  className={
                    notifyTimelocks
                      ? "tabular inline-flex h-10 cursor-pointer items-center gap-2 font-ui text-sm text-text"
                      : "tabular inline-flex h-10 items-center gap-2 font-ui text-sm text-muted"
                  }
                >
                  <input
                    type="checkbox"
                    checked={alerts.reminders.includes(days)}
                    disabled={!notifyTimelocks}
                    onChange={(event) =>
                      change("reminders", {
                        reminders: withReminder(alerts.reminders, days, event.target.checked),
                      })
                    }
                  />
                  {counted(days, "day")}
                </label>
              ))}
            </div>
            <SaveFailure error={failureOf("reminders")} />
          </div>
        )}

        <PerWallet
          network={settings.active_network}
          wallets={wallets}
          alerts={alerts}
          inUse={inUse}
        />
      </div>
    </SectionCard>
  );
}

/** The reminders with one more or one less, furthest first. Those the
    threshold does not reach stay set: raising it brings them back. */
function withReminder(reminders: number[], days: number, on: boolean): number[] {
  const others = reminders.filter((held) => held !== days);
  return on ? [...others, days].sort((a, b) => b - a) : others;
}

/** A number and its unit. The number commits on blur or Enter; one out of
    bounds goes back to the one held, as does one the vault refused. The
    unit commits at once and keeps what is meant: 30 days become as many
    blocks as that takes. */
function ThresholdField({
  threshold,
  label,
  describedBy,
  onChange,
}: {
  threshold: Threshold;
  label: string;
  describedBy?: string;
  /** Answers whether the vault took it. */
  onChange: (threshold: Threshold) => Promise<boolean>;
}) {
  const { unit, value } = threshold;
  const [draft, setDraft] = useState(String(value));

  // Follow the value held, when it changes from elsewhere.
  useEffect(() => setDraft(String(value)), [value, unit]);

  const commit = () => {
    const typed = parseThreshold(draft, unit);
    setDraft(String(typed?.value ?? value));
    if (!typed || typed.value === value) return;
    void onChange(typed).then((kept) => {
      if (!kept) setDraft(String(value));
    });
  };

  return (
    <div className="flex items-center gap-2">
      <input
        value={draft}
        onChange={(event) => setDraft(event.target.value.replace(/\D/g, ""))}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") commit();
        }}
        inputMode="numeric"
        aria-label={label}
        aria-describedby={describedBy}
        className="field-focus selectable tabular h-9 w-24 rounded-sm border border-transparent bg-sunken px-3 text-right font-ui text-sm font-medium text-text"
      />
      <Select
        size="sm"
        value={unit}
        label={`${label}, unit`}
        className="w-28"
        options={[
          { value: "days", label: "days" },
          { value: "blocks", label: "blocks" },
        ]}
        onChange={(next) => {
          if (next === unit) return;
          void onChange(thresholdIn(parseThreshold(draft, unit) ?? threshold, next));
        }}
      />
    </div>
  );
}

function PathsField({
  paths,
  label,
  disabled,
  onChange,
}: {
  paths: AlertPaths;
  label: string;
  disabled: boolean;
  onChange: (paths: AlertPaths) => void;
}) {
  return (
    <Segmented
      label={label}
      value={paths}
      onChange={onChange}
      options={[
        { value: "all", label: "All", disabled },
        { value: "recovery", label: "Recovery only", disabled },
      ]}
    />
  );
}

/** What a wallet may do of its own, read off what it holds. */
type Mode = "same" | "own" | "off";

function modeOf(own: WalletTimelockAlerts): Mode {
  if (!own.enabled) return "off";
  return own.threshold || own.paths ? "own" : "same";
}

/** The wallets of the network that have a timelock, each with the way
    out of the settings above. */
function PerWallet({
  network,
  wallets,
  alerts,
  inUse,
}: {
  network: Network;
  wallets: WalletMeta[];
  alerts: TimelockAlerts;
  inUse: boolean;
}) {
  const withTimelocks = useWalletsWithTimelocks(network);
  const withoutRecovery = useWalletsWithoutRecovery(network).data;
  const ids = withTimelocks.data;
  const listed = wallets.filter((wallet) => ids?.includes(wallet.id));
  return (
    <div className="border-t border-border pt-4">
      <p className="font-ui text-sm font-medium text-text">Per wallet</p>
      {withTimelocks.isError && !ids ? (
        <p className="mt-1 font-ui text-xs text-muted">
          {sentence(plainMessage(withTimelocks.error))}
        </p>
      ) : // The last thing of the card: nothing under it moves when it comes.
      !ids ? null : listed.length === 0 ? (
        <p className="mt-1 font-ui text-sm text-muted">
          No wallet on this network has a timelock.
        </p>
      ) : (
        <ul className="mt-2 flex flex-col divide-y divide-border">
          {listed.map((wallet) => (
            <WalletRow
              key={wallet.id}
              wallet={wallet}
              alerts={alerts}
              inUse={inUse}
              recovers={!withoutRecovery?.includes(wallet.id)}
            />
          ))}
        </ul>
      )}
    </div>
  );
}

function WalletRow({
  wallet,
  alerts,
  inUse,
  recovers,
}: {
  wallet: WalletMeta;
  alerts: TimelockAlerts;
  inUse: boolean;
  /** One of its paths is named Recovery. */
  recovers: boolean;
}) {
  const save = useSetWalletTimelockAlerts();
  // Shown as asked until the vault has answered, then as it holds it.
  const own = save.isPending
    ? save.variables.alerts
    : (wallet.timelock_alerts ?? FOLLOWS_THE_SETTINGS);
  const mode = modeOf(own);
  const threshold = own.threshold ?? alerts.threshold;
  const paths = own.paths ?? alerts.paths;
  const Glyph = walletGlyph(wallet.icon);
  /** Answers whether the vault took it; the row says why when not. */
  const change = (next: WalletTimelockAlerts): Promise<boolean> =>
    save.mutateAsync({ id: wallet.id, alerts: next }).then(
      () => true,
      () => false,
    );

  /** What each choice writes. Its own settings start from the ones
      above, and no longer follow them. */
  const chosen: Record<Mode, WalletTimelockAlerts> = {
    same: FOLLOWS_THE_SETTINGS,
    own: { enabled: true, threshold: alerts.threshold, paths: alerts.paths },
    off: { enabled: false },
  };

  return (
    <li className="py-2">
      <div className="flex min-h-11 items-center justify-between gap-3">
        <span className="flex min-w-0 items-center gap-2.5">
          <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-md bg-sunken text-text">
            <Glyph size={16} strokeWidth={1.5} aria-hidden />
          </span>
          <span title={wallet.name} className="truncate font-ui text-sm text-text">
            {wallet.name}
          </span>
        </span>
        <Select
          size="sm"
          value={mode}
          label={`Timelock alerts of ${wallet.name}`}
          className="w-44 shrink-0"
          options={[
            { value: "same", label: "Same as above" },
            { value: "own", label: "Its own settings" },
            { value: "off", label: "Off" },
          ]}
          onChange={(next) => {
            if (next !== mode) void change(chosen[next]);
          }}
        />
      </div>
      {mode === "own" && (
        <div className="mt-2 flex flex-col gap-2 pb-1 pl-[42px]">
          <SettingRow title="Near means less than">
            <ThresholdField
              threshold={threshold}
              label={`Near means less than, for ${wallet.name}`}
              onChange={(next) => change({ enabled: true, threshold: next, paths })}
            />
          </SettingRow>
          <SettingRow title="Paths">
            <PathsField
              paths={paths}
              label={`Paths, for ${wallet.name}`}
              disabled={!inUse}
              onChange={(next) => change({ enabled: true, threshold, paths: next })}
            />
          </SettingRow>
        </div>
      )}
      {inUse && mode !== "off" && paths === "recovery" && !recovers && (
        <p className="pb-1 pl-[42px] font-ui text-xs text-muted">
          No path of this wallet is named Recovery, so it gets no alert.
        </p>
      )}
      <SaveFailure error={save.error} />
    </li>
  );
}
