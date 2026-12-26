// The timelock alerts in words, and the choices behind them. The core
// decides what is near and what is said of it; this is how the list, the
// Policy page and the settings phrase it.

import { counted, formatDate, timeLeftWords } from "./format";
import type {
  MutedUntil,
  Settings,
  Threshold,
  TimelockAlert,
  TimelockAlerts,
  WalletTimelockAlerts,
} from "./ipc";

/** The alerts of a vault that never chose any: nothing shown, and near
    means thirty days. The core leaves them out of the settings then. */
export const DEFAULT_TIMELOCK_ALERTS: TimelockAlerts = {
  threshold: { unit: "days", value: 30 },
  paths: "all",
  badge: false,
  on_top: false,
  reminders: [],
};

export function timelockAlertsOf(settings: Pick<Settings, "timelock_alerts">): TimelockAlerts {
  return settings.timelock_alerts ?? DEFAULT_TIMELOCK_ALERTS;
}

/** What a wallet does its own way: nothing, until chosen. */
export const FOLLOWS_THE_SETTINGS: WalletTimelockAlerts = { enabled: true };

const BLOCKS_A_DAY = 144;

/** How far a threshold reaches in each unit: two years, the bounds the
    core brings any value back within. */
export const THRESHOLD_MAX: Record<Threshold["unit"], number> = {
  days: 730,
  blocks: 730 * BLOCKS_A_DAY,
};

/** The threshold typed, or null when it is not one the core takes. */
export function parseThreshold(text: string, unit: Threshold["unit"]): Threshold | null {
  const value = Number.parseInt(text, 10);
  return value >= 1 && value <= THRESHOLD_MAX[unit] ? { unit, value } : null;
}

/** The same threshold in the other unit, ten minutes a block. */
export function thresholdIn(threshold: Threshold, unit: Threshold["unit"]): Threshold {
  if (threshold.unit === unit) return threshold;
  return unit === "blocks"
    ? { unit, value: threshold.value * BLOCKS_A_DAY }
    : { unit, value: Math.max(1, Math.round(threshold.value / BLOCKS_A_DAY)) };
}

/** "60 days", "1 008 blocks". */
export function thresholdWords(threshold: Threshold): string {
  return counted(threshold.value, threshold.unit === "days" ? "day" : "block");
}

/** The reminders offered, in days, furthest first. */
const REMINDERS = [90, 30, 14, 7, 3, 1];

/** The reminders to offer: the usual ones and any other already set,
    furthest first. They hold for every wallet, so the furthest threshold
    in use decides, the settings' or the one a wallet has of its own. One
    that none of them reaches would say nothing, and is not offered. */
export function remindersOffered(
  alerts: TimelockAlerts,
  wallets: { timelock_alerts?: WalletTimelockAlerts }[] = [],
): number[] {
  const own = wallets.flatMap(({ timelock_alerts: rules }) =>
    rules?.enabled && rules.threshold ? [rules.threshold] : [],
  );
  const days = Math.max(
    ...[alerts.threshold, ...own].map(({ unit, value }) =>
      unit === "days" ? value : value / BLOCKS_A_DAY,
    ),
  );
  return [...new Set([...REMINDERS, ...alerts.reminders])]
    .filter((reminder) => reminder < days)
    .sort((a, b) => b - a);
}

/** Whether a path has opened or is on its way, in a pill:
    "≈ 12 days", "Open". */
export function markWords(alert: TimelockAlert): string {
  if (alert.standing.kind === "open") return "Open";
  const words = timeLeftWords(alert.standing.until.remaining_seconds ?? 0);
  return words.startsWith("under") ? "Under a minute" : `≈ ${words}`;
}

/** The same without the date, for a line that gives it below. */
export function standingWords(alert: TimelockAlert): string {
  if (alert.standing.kind === "open") return `${alert.path} is open`;
  const words = timeLeftWords(alert.standing.until.remaining_seconds ?? 0);
  return `${alert.path} opens in ${words.startsWith("under") ? words : `about ${words}`}`;
}

/** The day of the sync it was read from, once that is long enough ago to
    matter. */
export function staleWords(alert: TimelockAlert): string | null {
  return alert.stale ? `last synced ${formatDate(alert.as_of)}` : null;
}

/** The mark in full, in the words of the notification: "Recovery opens
    in about 12 days", "Recovery is open". From an old sync, with its
    date: "Recovery is open, last synced Dec 22, 2026". */
export function alertWords(alert: TimelockAlert): string {
  return [standingWords(alert), staleWords(alert)].filter(Boolean).join(", ");
}

/** The note of the Policy page: the same, and how many coins it is true
    of when that is not all of them. */
export function noteWords(alert: TimelockAlert): string {
  const of = alert.coins < alert.of ? ` for ${alert.coins} of ${counted(alert.of, "coin")}` : "";
  return `${[`${standingWords(alert)}${of}`, staleWords(alert)].filter(Boolean).join(", ")}.`;
}

/** What brings a muted alert back. */
export function mutedWords(until: MutedUntil): string {
  switch (until.kind) {
    case "reminder":
      return `Muted until the reminder ${counted(until.days, "day")} before it opens.`;
    case "opening":
      return "Muted until the path opens.";
    case "another_coin":
      return "Muted until another coin gets near.";
  }
}

/** The alerts of its own a wallet comes back with from a backup, where
    nothing on this device chose them. */
export function ownAlertsWords(own: WalletTimelockAlerts): string {
  if (!own.enabled) return "Comes back with its timelock alerts off.";
  const chosen = [
    own.threshold ? `under ${thresholdWords(own.threshold)}` : null,
    own.paths ? (own.paths === "recovery" ? "recovery only" : "all paths") : null,
  ].filter((part) => part !== null);
  return `Comes back with timelock alerts of its own: ${chosen.join(", ")}.`;
}

/** The alerts a backup would put in place, in a line: what near means,
    then what is turned on. */
export function alertsSummary(alerts: TimelockAlerts): string {
  return [
    `under ${thresholdWords(alerts.threshold)}`,
    alerts.paths === "recovery" ? "recovery only" : "all paths",
    alerts.badge ? "marked in the wallet list" : null,
    alerts.on_top ? "moved to the top" : null,
    alerts.reminders.length > 0
      ? alerts.reminders.length === 1
        ? `a reminder at ${counted(alerts.reminders[0], "day")}`
        : `reminders at ${new Intl.ListFormat("en").format(alerts.reminders.map(String))} days`
      : null,
  ]
    .filter((part) => part !== null)
    .join(" · ");
}
