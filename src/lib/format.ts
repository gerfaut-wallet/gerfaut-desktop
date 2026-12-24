// Display formatting. Mirrors gerfaut-core's rules: 8 decimals in BTC,
// never silently rounded; identifiers truncated in the middle only.

import type { Network } from "./ipc";

const SATS_PER_BTC = 100_000_000;
/** No-break space for digit grouping: in the UI face a narrow space
    collapses and "1 000 000" reads as one blob. */
const GROUP = " ";

/** `123456` -> `"0.00123456"` — always 8 decimals. */
export function formatBtc(sats: number): string {
  const negative = sats < 0;
  const abs = Math.abs(sats);
  const whole = Math.floor(abs / SATS_PER_BTC);
  const frac = String(abs % SATS_PER_BTC).padStart(8, "0");
  return `${negative ? "-" : ""}${groupThousands(String(whole))}.${frac}`;
}

/** Signed variant with an explicit `+` for incoming amounts. */
export function formatBtcSigned(sats: number): string {
  return sats < 0 ? formatBtc(sats) : `+${formatBtc(sats)}`;
}

/** `1234567` -> `"1 234 567"`, grouped with no-break spaces (U+00A0). */
export function groupThousands(digits: string): string {
  return digits.replace(/\B(?=(\d{3})+(?!\d))/g, GROUP);
}

export function formatSats(sats: number): string {
  const sign = sats < 0 ? "-" : "";
  return `${sign}${groupThousands(String(Math.abs(sats)))} sats`;
}

/** Middle truncation, ends preserved: `bc1qxy…k9fz`. One character,
    U+2026, the one CSS draws for `text-overflow: ellipsis`. */
export function truncateMiddle(value: string, head = 6, tail = 4): string {
  if (value.length <= head + tail + 1) return value;
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

/** Preview text for an OP_RETURN payload: the recognized protocol name
    when there is one, then decoded text, then a short hex excerpt. */
export function opReturnPreview(data: {
  hex: string;
  text: string | null;
  label: string | null;
}): string {
  if (data.label) return data.label;
  if (data.text) return truncateMiddle(data.text, 22, 6);
  return truncateMiddle(data.hex, 12, 6);
}

/** Relative freshness for sync stamps: "just now", "2 min ago", ... */
export function relativeTime(unixSeconds: number, nowMs = Date.now()): string {
  const seconds = Math.max(0, Math.floor(nowMs / 1000) - unixSeconds);
  if (seconds < 45) return "just now";
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${Math.max(1, minutes)} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} h ago`;
  const days = Math.floor(hours / 24);
  return `${days} d ago`;
}

/** The one locale the app prints in. Gerfaut exists in English only,
    and asking the host for its locale put a French date under an
    English label on a French machine. Pinned here so no call site can
    drift back to the system's — every `Intl` and `toLocale*` in the app
    passes this. */
export const LOCALE = "en-US";

/** Month names spelled out rather than asked of the platform: the
    mobile app carries the same table, and a block's date has to read
    the same on both. The chart axis borrows it for the same reason. */
export const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

/** Block timestamp -> local date/time, unambiguous and compact. The
    clock is 24-hour: reading when a block landed has no use for AM and
    PM, and the mobile app states it the same way. */
export function formatTimestamp(unixSeconds: number): string {
  const local = new Date(unixSeconds * 1000);
  const day = String(local.getDate()).padStart(2, "0");
  const hour = String(local.getHours()).padStart(2, "0");
  const minute = String(local.getMinutes()).padStart(2, "0");
  return `${MONTHS[local.getMonth()]} ${day}, ${local.getFullYear()}, ${hour}:${minute}`;
}

const FULL_MONTHS = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];

/** The calendar month a moment falls in, local time: an ordinal that
    compares, the words a list is parted by, "March 2030", the day of
    the moment in it and how many days it has. */
export function monthOf(unixSeconds: number): {
  ordinal: number;
  label: string;
  day: number;
  days: number;
} {
  const local = new Date(unixSeconds * 1000);
  return {
    ordinal: local.getFullYear() * 12 + local.getMonth(),
    label: `${FULL_MONTHS[local.getMonth()]} ${local.getFullYear()}`,
    day: local.getDate(),
    // The day before the first of the next month.
    days: new Date(local.getFullYear(), local.getMonth() + 1, 0).getDate(),
  };
}

/** A day alone, local time, in the same voice as `formatTimestamp`:
    "Mar 17, 2030". For a lock that names a date rather than a moment. */
export function formatDate(unixSeconds: number): string {
  const local = new Date(unixSeconds * 1000);
  const day = String(local.getDate()).padStart(2, "0");
  return `${MONTHS[local.getMonth()]} ${day}, ${local.getFullYear()}`;
}

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MONTH = 30 * DAY;
const YEAR = 365 * DAY;

/** `3` + `"block"` -> "3 blocks", `1` -> "1 block". */
export function counted(count: number, unit: string): string {
  return `${groupThousands(String(count))} ${unit}${count === 1 ? "" : "s"}`;
}

/** A duration in plain words, never finer than the reader needs: days
    up to a year, then years and months, two units at most. Days and
    hours round, minutes floor, and under a minute it says so. Every
    figure here rests on ten minutes a block or on a clock the chain
    trails, so `formatDuration` puts the "about" in front; the bare
    words serve where a "≈" or an "in" already carries the doubt. */
export function durationWords(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  if (total < MINUTE) return "under a minute";
  if (total < HOUR) return counted(Math.floor(total / MINUTE), "minute");
  if (total < DAY) {
    const hours = Math.round(total / HOUR);
    return hours === 24 ? "1 day" : counted(hours, "hour");
  }
  if (total < YEAR) {
    const days = Math.round(total / DAY);
    return days === 365 ? "1 year" : counted(days, "day");
  }
  let years = Math.floor(total / YEAR);
  let months = Math.round((total - years * YEAR) / MONTH);
  if (months === 12) {
    years += 1;
    months = 0;
  }
  const head = counted(years, "year");
  return months === 0 ? head : `${head} ${counted(months, "month")}`;
}

/** What is left before a timelock opens, in the words of the core's
    notifications: as `durationWords`, but counted in days however many
    there are, so the list, the Policy note and the notification of one
    alert give the same number. */
export function timeLeftWords(seconds: number): string {
  if (seconds < DAY) return durationWords(seconds);
  return counted(Math.round(seconds / DAY), "day");
}

/** "about 10 days", "about 1 year 2 months": an estimate, said as one.
    "Under a minute" already is one. */
export function formatDuration(seconds: number): string {
  const words = durationWords(seconds);
  return words.startsWith("under") ? words : `about ${words}`;
}

/** A count of blocks: "1 432 blocks", "1 block". */
export function formatBlocks(blocks: number): string {
  return counted(blocks, "block");
}

/** The total one side of a transaction carries. A single value nobody
    knows poisons the sum: better no figure than a wrong one. */
export function sumSats(values: (number | null)[]): number | null {
  let total = 0;
  for (const value of values) {
    if (value === null) return null;
    total += value;
  }
  return total;
}

/** Block heights and unix times share the locktime field: at or above
    this value it is a time, below it a height (BIP-65). */
export const LOCKTIME_THRESHOLD = 500_000_000;

/** True when a locktime names a moment rather than a block. */
export function locktimeIsTime(locktime: number): boolean {
  return locktime >= LOCKTIME_THRESHOLD;
}

/** A locktime in the terms it was written in. Printed raw, a time-based
    lock reads as a block height a thousand centuries out of reach. */
export function formatLocktime(locktime: number): string {
  if (locktime <= 0) return "none";
  if (locktimeIsTime(locktime)) return formatTimestamp(locktime);
  return `block ${groupThousands(String(locktime))}`;
}

/** Network names as the interface says them, in one place: the sidebar
    badge and the transaction facts must not spell them two ways. */
export const NETWORK_LABEL: Record<Network, string> = {
  mainnet: "Mainnet",
  signet: "Signet",
  testnet4: "Testnet 4",
  regtest: "Regtest",
};

/** Masked replacement for any amount. */
export const MASKED = "•••••";

/** What a screen reader hears in place of a masked amount, the same
    words as the Android app. */
export const MASKED_SPOKEN = "Hidden amount";

/** What a node answers a transaction with, its figures hidden: a refusal
    quotes the fee it was offered and the one it wants. The reason stays,
    and so do the names that hold a digit, and the figures of a server
    that never answered: a delay, an HTTP status, an error code. What
    comes before the node's words is ours, and names the server. */
export function maskFigures(refusal: string): string {
  const said = "refused the transaction: ";
  const found = refusal.indexOf(said);
  const at = found < 0 ? 0 : found + said.length;
  const words = refusal.slice(at);
  return (
    refusal.slice(0, at) +
    words.replace(
      /(\bwithin \d+ s(?:econds)?\b|\bHTTP \d{3}\b|\bos error \d+\b)|(^|[^\w.:-])\d+(?:\.\d+)?(?!\w|[.:-]\w)/g,
      (_, fault?: string, before?: string) => fault ?? `${before}${MASKED}`,
    )
  );
}

/** In the place of a figure nobody has yet: a wallet that never synced. */
export const UNKNOWN = "—";

export type Unit = "btc" | "sats";

/** Primary amount in the chosen display unit. */
export function formatAmount(sats: number, unit: Unit): string {
  return unit === "btc" ? `${formatBtc(sats)} BTC` : formatSats(sats);
}

/** Signed primary amount in the chosen display unit. */
export function formatAmountSigned(sats: number, unit: Unit): string {
  if (unit === "btc") return `${formatBtcSigned(sats)} BTC`;
  return sats < 0 ? formatSats(sats) : `+${formatSats(sats)}`;
}

/** A sum in a currency: its symbol and its precision from the currency
    formatter, in the app's one language, and its thousands grouped like
    every other number on screen, with no-break spaces. The formatter's
    commas put "€74,074" beside "1 297 812 sats". */
export function formatCurrency(
  value: number,
  currency: string,
  options: Pick<Intl.NumberFormatOptions, "maximumFractionDigits"> = {},
): string {
  return new Intl.NumberFormat(LOCALE, {
    style: "currency",
    currency: currency.toUpperCase(),
    ...options,
  })
    .formatToParts(value)
    .map((part) => (part.type === "group" ? GROUP : part.value))
    .join("");
}

/** Fiat value of a wallet's amount at a given BTC rate. The rate is what
    mainnet bitcoin fetches; the coins of a test network fetch nothing,
    so on signet, testnet4 or regtest the value is zero, in the same
    currency and format as any other. */
export function formatFiat(
  sats: number,
  rate: number,
  currency: string,
  network: Network,
): string {
  // A plain zero, not the amount times zero: a payment out would read
  // "-€0.00".
  const value = network === "mainnet" ? (sats / 100_000_000) * rate : 0;
  // Each currency sets its own precision: yen, won and dong carry no
  // decimals, and forcing two on them reads as an error. Under one unit
  // the ceiling is raised to four so a small amount does not collapse
  // to zero, whatever the currency.
  return formatCurrency(value, currency, Math.abs(value) < 1 ? { maximumFractionDigits: 4 } : {});
}
