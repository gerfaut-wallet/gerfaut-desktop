import { clsx } from "clsx";
import { ChevronRight } from "lucide-react";
import { type CSSProperties, type KeyboardEvent, useRef, useState } from "react";
import type { TxSummary } from "../lib/ipc";
import { MASKED, MASKED_SPOKEN, formatAmountSigned, formatTimestamp, truncateMiddle } from "../lib/format";
import { useFiatValue } from "../components/Amount";
import { DirectionChip } from "../components/DirectionChip";
import { EmptyState } from "../components/EmptyState";
import { HEADER_CELL, StateCell } from "../components/StateCell";
import { spokenStatus } from "../components/StatusPill";
import { useUi } from "../state/store";

/** The columns the header and every row share: state, direction,
    label, date, amount, fiat, chevron. */
const COLS_FIAT = "104px 32px minmax(0,1fr) 168px 152px 112px 24px";
const COLS_NO_FIAT = "104px 32px minmax(0,1fr) 168px 152px 24px";
/** Under 760px of list with the fiat on, the label gives its room to
    the figures: the chip and the sign still say the direction, and the
    row's name keeps the word. */
const COLS_FIAT_NARROW = "104px 32px minmax(0,1fr) 136px 104px 24px";
/** Grid of the header and of each row, narrowed by the list's width. */
const GRID =
  "[grid-template-columns:var(--tx-cols)] @max-[760px]:[grid-template-columns:var(--tx-cols-narrow)]";

/** Transactions are list rows, never cards: they scan vertically. One
    line a transaction, in fixed columns the header and every row share;
    the state opens the row in its own column, so its glyph always falls
    on the same vertical whatever the amount or the pill's words. */
export function TxList({ txs }: { txs: TxSummary[] }) {
  const { selectedTxid, selectTx, fiatEnabled, masked } = useUi();
  const [focusIndex, setFocusIndex] = useState(0);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);

  if (txs.length === 0) {
    return (
      <EmptyState
        title="No transactions yet"
        hint="Once this wallet sees activity on the chain, it shows up here."
      />
    );
  }

  // Pending first, then the order of the core (a stable sort keeps it).
  const ordered = [...txs].sort(
    (a, b) => Number(b.status.state === "pending") - Number(a.status.state === "pending"),
  );
  const showFiat = fiatEnabled && !masked;
  const cols = showFiat ? COLS_FIAT : COLS_NO_FIAT;
  const narrowCols = showFiat ? COLS_FIAT_NARROW : COLS_NO_FIAT;
  const label = clsx(showFiat && "@max-[760px]:hidden");
  const current = Math.min(focusIndex, ordered.length - 1);

  // Roving tabindex: one row in the tab order, the arrows walk the rest.
  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    const step = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const next = Math.max(0, Math.min(ordered.length - 1, current + step));
    setFocusIndex(next);
    buttons.current[next]?.focus();
  };

  return (
    <div
      className="@container"
      style={{ "--tx-cols": cols, "--tx-cols-narrow": narrowCols } as CSSProperties}
    >
      {/* Pinned while the rows scroll under it, on an opaque paint.
          Hidden from a screen reader: each row carries its full name. */}
      <div
        aria-hidden="true"
        className={clsx(
          "sticky top-0 z-10 grid h-8 items-center gap-x-3 border-b border-border bg-surface px-3",
          GRID,
        )}
      >
        <span className={HEADER_CELL}>Status</span>
        <span />
        <span className={clsx(HEADER_CELL, label)}>Transaction</span>
        <span className={clsx(HEADER_CELL, "text-right")}>Date</span>
        <span className={clsx(HEADER_CELL, "text-right")}>Amount</span>
        {showFiat && <span className={clsx(HEADER_CELL, "text-right")}>Value</span>}
        <span />
      </div>
      <ul aria-label="Transactions" className="flex flex-col" onKeyDown={onKeyDown}>
        {ordered.map((tx, i) => (
          <TxRow
            key={tx.txid}
            tx={tx}
            showFiat={showFiat}
            labelClass={label}
            selected={tx.txid === selectedTxid}
            tabbable={i === current}
            onFocus={() => setFocusIndex(i)}
            onOpen={() => selectTx(tx.txid === selectedTxid ? null : tx.txid)}
            buttonRef={(el) => {
              buttons.current[i] = el;
            }}
          />
        ))}
      </ul>
    </div>
  );
}

function TxRow({
  tx,
  showFiat,
  labelClass,
  selected,
  tabbable,
  onFocus,
  onOpen,
  buttonRef,
}: {
  tx: TxSummary;
  showFiat: boolean;
  labelClass: string;
  selected: boolean;
  tabbable: boolean;
  onFocus: () => void;
  onOpen: () => void;
  buttonRef: (el: HTMLButtonElement | null) => void;
}) {
  const { masked, unit } = useUi();
  const fiat = useFiatValue(tx.net_sats);
  const incoming = tx.net_sats >= 0;
  const pending = tx.status.state === "pending";
  const word = incoming ? "Received" : "Sent";
  const stamp =
    tx.status.state === "confirmed" && tx.status.timestamp
      ? formatTimestamp(tx.status.timestamp)
      : null;
  const amount = masked ? MASKED : formatAmountSigned(tx.net_sats, unit);
  // A hidden amount is never spoken, not even as its mask.
  const name = [word, masked ? MASKED_SPOKEN : amount, spokenStatus(tx.status, tx.confirmations), stamp]
    .filter(Boolean)
    .join(", ");

  return (
    // 43px and the 1px hairline: rows of 44px.
    <li className="border-b border-border last:border-b-0">
      <button
        ref={buttonRef}
        type="button"
        tabIndex={tabbable ? 0 : -1}
        onFocus={onFocus}
        onClick={onOpen}
        aria-haspopup="dialog"
        aria-label={name}
        className={clsx(
          "group grid h-[43px] w-full cursor-pointer items-center gap-x-3 px-3 text-left transition-colors focus-visible:outline-offset-[-2px]",
          GRID,
          selected ? "bg-sunken" : "hover:bg-sunken/60",
        )}
      >
        <StateCell status={tx.status} confirmations={tx.confirmations} />
        <DirectionChip incoming={incoming} pending={pending} />
        <span className={clsx("truncate font-ui text-sm text-text", labelClass)}>{word}</span>
        <span className="truncate text-right text-[13px] text-muted">
          {stamp ? (
            <span className="tabular">{stamp}</span>
          ) : (
            // No date while it waits: the transaction's own name instead.
            <span className="font-data">{truncateMiddle(tx.txid, 8, 8)}</span>
          )}
        </span>
        <span
          className={clsx(
            "tabular truncate text-right text-[13px] font-medium",
            tx.net_sats > 0 && !pending ? "text-confirmed" : "text-text",
          )}
        >
          {amount}
        </span>
        {showFiat && (
          <span className="tabular truncate text-right text-[13px] text-muted">{fiat ?? ""}</span>
        )}
        {/* Visible at rest: a row must read as openable without a pointer. */}
        <ChevronRight
          size={16}
          strokeWidth={1.5}
          aria-hidden
          className={clsx(
            "justify-self-end text-muted transition-opacity",
            selected ? "opacity-100" : "opacity-60 group-hover:opacity-100",
          )}
        />
      </button>
    </li>
  );
}
