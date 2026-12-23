import { MONTHS, monthOf } from "./format";
import type { TxSummary } from "./ipc";

/** What a day of the history did: received, spent, or both. */
export interface DayMark {
  day: number;
  received: boolean;
  sent: boolean;
}

export interface LedgerMonth {
  label: string;
  /** How many days it has. */
  days: number;
  /** The days a transaction was mined, first to last. */
  marks: DayMark[];
}

/** Whether what a mark stands for is chosen or left out. */
type Kept = "kept" | "left" | null;

/** The dated part of a history on one line: where it starts, where it
    ends, and what moved in between, each at its share of the way. */
export interface HistorySpread {
  start: number;
  end: number;
  marks: { at: number; received: Kept; sent: Kept }[];
}

/** How finely the line is cut: two transactions closer than this share
    a mark, which is kept as soon as one of them is. */
const SPREAD_STEPS = 240;

/** The history spread over its own length, null when it has none: no
    date yet, or a single moment. */
export function spreadOf(
  txs: TxSummary[],
  isKept: (tx: TxSummary) => boolean,
): HistorySpread | null {
  const dated = txs.flatMap((tx) =>
    tx.status.state === "confirmed" && tx.status.timestamp ? [{ tx, at: tx.status.timestamp }] : [],
  );
  const start = dated.reduce((least, { at }) => Math.min(least, at), Infinity);
  const end = dated.reduce((most, { at }) => Math.max(most, at), -Infinity);
  if (dated.length === 0 || start === end) return null;
  const marks = new Map<number, HistorySpread["marks"][number]>();
  for (const { tx, at } of dated) {
    const step = Math.round(((at - start) / (end - start)) * SPREAD_STEPS);
    const mark = marks.get(step) ?? { at: step / SPREAD_STEPS, received: null, sent: null };
    marks.set(step, mark);
    const side = tx.net_sats >= 0 ? "received" : "sent";
    if (mark[side] !== "kept") mark[side] = isKept(tx) ? "kept" : "left";
  }
  return { start, end, marks: [...marks.values()].sort((a, b) => a.at - b.at) };
}

/** A graduation of the calendar, at its share of the way: a day, a
    month, a year begins there. */
export interface CalendarNotch {
  at: number;
  /** The longer ones, and the name they carry. */
  name: string | null;
}

const DAY = 86_400;

/** The calendar over a history, from its first day to its last: the days
    of a few months, then a notch every fifth day, then the months, then
    the quarters, so that no notch touches the next. The longer ones open
    a month while it is read in days, a year past that. In UTC, as the
    exported file dates each transaction. */
export function calendarOf(start: number, end: number): CalendarNotch[] {
  const span = end - start;
  const inDays = span <= 400 * DAY;
  const step = span <= 130 * DAY ? 1 : 5;
  const months = span <= 2_400 * DAY ? 1 : 3;
  const first = new Date(start * 1000);
  const notches: CalendarNotch[] = [];
  for (let month = first.getUTCMonth(); ; month += 1) {
    const opens = new Date(Date.UTC(first.getUTCFullYear(), month, 1));
    if (opens.getTime() / 1000 > end) return notches;
    const add = (at: number, name: string | null) => {
      if (at >= start && at <= end) notches.push({ at: (at - start) / span, name });
    };
    const from = opens.getTime() / 1000;
    const place = opens.getUTCMonth();
    if (inDays) {
      const days = new Date(Date.UTC(opens.getUTCFullYear(), place + 1, 0)).getUTCDate();
      // The last notch of a month leaves the next one its own room.
      for (let day = 1; day <= (step === 1 ? days : 26); day += step) {
        add(from + (day - 1) * DAY, day === 1 ? MONTHS[place] : null);
      }
    } else if (place % months === 0) {
      add(from, place === 0 ? String(opens.getUTCFullYear()) : null);
    }
  }
}

/** Pending first, then the order of the core, and the months the list
    is parted by: each is named over its first row. The core orders by
    block and a block's date can step back an hour or two, so a month
    only ever gives way to an earlier one. A list that holds in one month
    needs no landmark. */
export function ledgerOf(txs: TxSummary[]): { tx: TxSummary; month: LedgerMonth | null }[] {
  // A stable sort keeps the order of the core.
  const ordered = [...txs].sort(
    (a, b) => Number(b.status.state === "pending") - Number(a.status.state === "pending"),
  );
  const months = new Map<number, LedgerMonth>();
  let current = Infinity;
  const rows = ordered.map((tx) => {
    const at = tx.status.state === "confirmed" ? tx.status.timestamp : null;
    if (!at) return { tx, month: null };
    const { ordinal, label, day, days } = monthOf(at);
    const known = months.get(ordinal);
    const month = known ?? { label, days, marks: [] };
    if (!known) months.set(ordinal, month);
    let mark = month.marks.find((other) => other.day === day);
    if (!mark) {
      mark = { day, received: false, sent: false };
      month.marks.push(mark);
    }
    if (tx.net_sats >= 0) mark.received = true;
    else mark.sent = true;
    if (ordinal >= current) return { tx, month: null };
    current = ordinal;
    return { tx, month };
  });
  for (const month of months.values()) month.marks.sort((a, b) => a.day - b.day);
  return rows.filter((row) => row.month).length > 1
    ? rows
    : ordered.map((tx) => ({ tx, month: null }));
}
