import { Clock, LockOpen } from "lucide-react";
import type { TimelockAlert } from "../lib/ipc";
import { alertWords, markWords, staleWords, standingWords } from "../lib/timelocks";
import { Pill } from "./StatusPill";

/** The glyph of an alert: the clock of the Policy's deadlines while a
    path is on its way, an open lock once it can be spent. Two shapes,
    so the state reads without its words, never by the colour alone.
    `data-glyph` names it for a test, which should not read a class. */
export function TimelockGlyph({ alert, size }: { alert: TimelockAlert; size: number }) {
  const open = alert.standing.kind === "open";
  const Glyph = open ? LockOpen : Clock;
  return (
    <Glyph
      size={size}
      strokeWidth={size > 12 ? 1.75 : 2}
      aria-hidden
      data-glyph={open ? "lock-open" : "clock"}
      className="shrink-0"
    />
  );
}

/** A near timelock under a wallet's balance, in a list: the glyph and
    the sentence, which path and when, with no ground of its own. Amber
    when open too: the Policy page states that a path is open, a list
    asks to go and see. The date of an old sync stands on its own line. */
export function TimelockMark({ alert }: { alert: TimelockAlert }) {
  return (
    <span
      title={alertWords(alert)}
      data-timelock-mark={alert.standing.kind}
      className="tabular flex min-w-0 items-center gap-1 text-[11px] leading-4 text-pending"
    >
      <TimelockGlyph alert={alert} size={12} />
      <span className="flex min-w-0 flex-col">
        <span className="truncate">{standingWords(alert)}</span>
        {alert.stale && <span className="truncate">{staleWords(alert)}</span>}
      </span>
    </span>
  );
}

/** The same as a pill, beside the name in Settings › Wallets, where the
    line is short: the time left, and the whole sentence for the pointer
    and a screen reader. The line under it gives the date of an old sync. */
export function TimelockPill({ alert }: { alert: TimelockAlert }) {
  const words = alertWords(alert);
  return (
    <span
      title={words}
      data-timelock-mark={alert.standing.kind}
      className="relative inline-flex shrink-0"
    >
      <Pill tone="pending" icon={<TimelockGlyph alert={alert} size={12} />}>
        <span aria-hidden>{markWords(alert)}</span>
        <span className="sr-only">{words}</span>
      </Pill>
    </span>
  );
}
