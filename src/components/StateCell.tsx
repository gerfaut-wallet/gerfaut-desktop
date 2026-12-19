import { Check } from "lucide-react";
import type { TxStatus } from "../lib/ipc";
import { isSettled, StatusPill } from "./StatusPill";

/** A column header of a ledger list: `label` 12px capitals, muted. */
export const HEADER_CELL = "font-ui text-xs font-medium uppercase tracking-[0.04em] text-muted";

/** The standing of a row in a ledger list, in a column of its own. A
    transaction or a coin six blocks deep has nothing left to say: a
    check in the muted colour, its word kept for a screen reader and for
    the pointer. The pill, and its colour, are for what still moves:
    "Pending", then the count of confirmations on the way to six. A
    list of three hundred settled rows was three hundred green pills,
    and the one amber one did not stand out.

    The pill sits on the left edge of the column and draws its 12px
    glyph after a 1px border and 8px of padding, so the glyph's centre
    is 15px from that edge; the 14px check gets 8px of padding to centre
    on the same vertical, whatever the width of the pill's words. */
export function StateCell({ status, confirmations }: { status: TxStatus; confirmations: number }) {
  return (
    <span data-status-cell className="flex min-w-0 items-center justify-start">
      {isSettled(status, confirmations) ? (
        // Positioned, so the hidden word stays in its row: placed from
        // the page instead, the words of the rows below the fold of a
        // list that scrolls in its card made the page scroll too.
        <span title="Confirmed" className="relative flex items-center pl-2 text-muted">
          <Check size={14} strokeWidth={2} aria-hidden data-glyph="check" />
          <span className="sr-only">Confirmed</span>
        </span>
      ) : (
        <StatusPill status={status} confirmations={confirmations} />
      )}
    </span>
  );
}
