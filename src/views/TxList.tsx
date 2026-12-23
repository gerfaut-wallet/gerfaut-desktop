import { clsx } from "clsx";
import { ChevronRight } from "lucide-react";
import { type CSSProperties, Fragment, type KeyboardEvent, useMemo, useRef, useState } from "react";
import type { TxSummary } from "../lib/ipc";
import {
  MASKED,
  MASKED_SPOKEN,
  UNKNOWN,
  formatAmountSigned,
  formatTimestamp,
  truncateMiddle,
} from "../lib/format";
import { useFiatValue } from "../components/Amount";
import { DirectionChip } from "../components/DirectionChip";
import { DayScale } from "../components/Graduation";
import { EmptyState } from "../components/EmptyState";
import { HEADER_CELL, StateCell } from "../components/StateCell";
import { spokenStatus } from "../components/StatusPill";
import { ledgerOf } from "../lib/ledger";
import { useUi } from "../state/store";

/** The columns the header and every row share: state, direction, label,
    date, amount, fiat, chevron. The state keeps the room of a pill even
    when every row is settled: a transaction that arrives moves nothing. */
const COLS_FIAT = "104px 32px minmax(0,1fr) 168px 152px 112px 24px";
const COLS_NO_FIAT = "104px 32px minmax(0,1fr) 168px 152px 24px";
/** Under 720px of list with the fiat on, the figures draw closer. */
const COLS_FIAT_NARROW = "88px 32px minmax(0,1fr) 128px 120px 80px 24px";
/** Grid of the header and of each row, narrowed by the list's width. */
const GRID =
  "[grid-template-columns:var(--tx-cols)] @max-[720px]:[grid-template-columns:var(--tx-cols-narrow)]";

/** Transactions are list rows, never cards: they scan vertically. One
    line a transaction, in fixed columns the header and every row share;
    the state opens the row in its own column, so its glyph always falls
    on the same vertical whatever the amount or the pill's words. */
export function TxList({ txs }: { txs: TxSummary[] }) {
  const { selectedTxid, selectTx, fiatEnabled, masked } = useUi();
  const [focusIndex, setFocusIndex] = useState(0);
  const buttons = useRef<(HTMLButtonElement | null)[]>([]);
  const ledger = useMemo(() => ledgerOf(txs), [txs]);

  if (txs.length === 0) {
    return (
      <EmptyState
        title="No transactions yet"
        hint="Once this wallet sees activity on the chain, it shows up here."
      />
    );
  }

  const showFiat = fiatEnabled && !masked;
  const cols = showFiat ? COLS_FIAT : COLS_NO_FIAT;
  const narrowCols = showFiat ? COLS_FIAT_NARROW : COLS_NO_FIAT;
  const current = Math.min(focusIndex, ledger.length - 1);

  // Roving tabindex: one row in the tab order, the arrows walk the rest.
  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    const step = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const next = Math.max(0, Math.min(ledger.length - 1, current + step));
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
          "sticky top-0 z-10 grid h-8 items-center gap-x-3 border-b border-border bg-strip px-3",
          GRID,
        )}
      >
        <span className={HEADER_CELL}>Status</span>
        <span />
        <span className={clsx(HEADER_CELL, "truncate")}>Transaction</span>
        <span className={clsx(HEADER_CELL, "text-right")}>Date</span>
        <span className={clsx(HEADER_CELL, "text-right")}>Amount</span>
        {showFiat && <span className={clsx(HEADER_CELL, "text-right")}>Value</span>}
        <span />
      </div>
      <ul aria-label="Transactions" className="flex flex-col" onKeyDown={onKeyDown}>
        {ledger.map(({ tx, month }, i) => (
          <Fragment key={tx.txid}>
            {/* It stays under the header while its rows scroll by. For the
                eye only: every row's name says its own date. */}
            {month && (
              <li
                aria-hidden="true"
                className="sticky top-8 z-[5] flex h-9 items-center justify-between gap-4 border-b border-border/60 bg-surface px-3 font-ui text-[13px] font-semibold text-text"
              >
                <span className="truncate">{month.label}</span>
                <DayScale days={month.days} marks={month.marks} />
              </li>
            )}
            <TxRow
              tx={tx}
              showFiat={showFiat}
              selected={tx.txid === selectedTxid}
              tabbable={i === current}
              onFocus={() => setFocusIndex(i)}
              onOpen={() => selectTx(tx.txid === selectedTxid ? null : tx.txid)}
              buttonRef={(el) => {
                buttons.current[i] = el;
              }}
            />
          </Fragment>
        ))}
      </ul>
    </div>
  );
}

function TxRow({
  tx,
  showFiat,
  selected,
  tabbable,
  onFocus,
  onOpen,
  buttonRef,
}: {
  tx: TxSummary;
  showFiat: boolean;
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
  const shortId = truncateMiddle(tx.txid, 8, 8);
  const amount = masked ? MASKED : formatAmountSigned(tx.net_sats, unit);
  // A hidden amount is never spoken, not even as its mask.
  const name = [word, masked ? MASKED_SPOKEN : amount, spokenStatus(tx.status, tx.confirmations), stamp]
    .filter(Boolean)
    .join(", ");

  return (
    // 43px and the 1px hairline: rows of 44px.
    <li className="border-b border-border/60 last:border-b-0">
      <button
        ref={buttonRef}
        type="button"
        tabIndex={tabbable ? 0 : -1}
        onFocus={onFocus}
        onClick={onOpen}
        aria-haspopup="dialog"
        aria-label={name}
        className={clsx(
          // Clear of the header and the month pinned over it.
          "scroll-mt-[68px]",
          "group grid h-[43px] w-full cursor-pointer items-center gap-x-3 px-3 text-left transition-colors focus-visible:outline-offset-[-2px]",
          GRID,
          selected ? "bg-sunken" : "hover:bg-sunken/60",
        )}
      >
        <StateCell status={tx.status} confirmations={tx.confirmations} />
        <DirectionChip incoming={incoming} pending={pending} />
        <span className="truncate font-ui text-sm text-text">
          {/* The two words are as wide as the longer one, so the names
              after them start on one vertical. */}
          <span className="inline-block min-w-[58px]">{word}</span>
          {/* Its own name, to find it by or to tell it from another. */}
          <span className="ml-3 font-data text-[13px] text-muted @max-[720px]:hidden">
            {shortId}
          </span>
        </span>
        <span className="tabular truncate text-right text-[13px] text-muted">
          {stamp ?? (
            <>
              <span className="@max-[720px]:hidden">{UNKNOWN}</span>
              {/* A narrow list has no room for the name after the word:
                  while a row has no date, it takes that column. */}
              <span className="hidden font-data @max-[720px]:inline">{shortId}</span>
            </>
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
