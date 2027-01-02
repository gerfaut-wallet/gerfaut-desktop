import { clsx } from "clsx";
import { ChevronRight } from "lucide-react";
import {
  type CSSProperties,
  type KeyboardEvent,
  type RefObject,
  memo,
  useCallback,
  useMemo,
  useRef,
  useState,
} from "react";
import { flushSync } from "react-dom";
import type { TxSummary } from "../lib/ipc";
import {
  MASKED,
  MASKED_SPOKEN,
  UNKNOWN,
  formatAmountSigned,
  formatTimestamp,
  truncateMiddle,
} from "../lib/format";
import { useFiatValues } from "../components/Amount";
import { DirectionChip } from "../components/DirectionChip";
import { DayScale } from "../components/Graduation";
import { EmptyState } from "../components/EmptyState";
import { HEADER_CELL, StateCell } from "../components/StateCell";
import { spokenStatus } from "../components/StatusPill";
import { type LedgerMonth, ledgerOf } from "../lib/ledger";
import { useWindowed } from "../lib/windowed";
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

/** 43px and the 1px hairline, which the last row goes without. */
const ROW_HEIGHT = 44;
const LAST_ROW_HEIGHT = 43;
/** The band of a month, its hairline inside. */
const MONTH_HEIGHT = 36;

type Item =
  | { kind: "month"; key: string; month: LedgerMonth }
  | { kind: "row"; key: string; tx: TxSummary; place: number; last: boolean };

const keyOf = (item: Item) => item.key;
const heightOf = (item: Item, rowHeight: number) =>
  item.kind === "month" ? MONTH_HEIGHT : item.last ? LAST_ROW_HEIGHT : rowHeight;

/** The history as it is laid out: a month is an item over its first row. */
function layOut(txs: TxSummary[]) {
  const items: Item[] = [];
  /** Where each row stands among the items. */
  const rows: number[] = [];
  /** The month each item comes under, or -1. */
  const months: number[] = [];
  let under = -1;
  const add = (item: Item) => {
    if (item.kind === "month") under = items.length;
    else rows.push(items.length);
    months.push(under);
    items.push(item);
  };
  ledgerOf(txs).forEach(({ tx, month }, place) => {
    if (month) add({ kind: "month", key: month.label, month });
    add({ kind: "row", key: tx.txid, tx, place, last: place === txs.length - 1 });
  });
  return { items, rows, months };
}

/** Transactions are list rows, never cards: they scan vertically. One
    line a transaction, in fixed columns the header and every row share;
    the state opens the row in its own column, so its glyph always falls
    on the same vertical whatever the amount or the pill's words. A
    long history mounts the rows around the view and no others. */
export function TxList({ txs }: { txs: TxSummary[] }) {
  const selectedTxid = useUi((state) => state.selectedTxid);
  const showFiat = useUi((state) => state.fiatEnabled && !state.masked);
  const fiatOf = useFiatValues();
  // The row in the tab order. Named, it stays the one that has the focus
  // when a transaction arrives above it.
  const [focused, setFocused] = useState({ txid: "", place: 0 });
  const buttons = useRef(new Map<string, HTMLButtonElement>());
  const { items, rows, months } = useMemo(() => layOut(txs), [txs]);
  const { list, mounted, height } = useWindowed<HTMLUListElement, Item>({
    items,
    keyOf,
    heightOf,
    rowHeight: ROW_HEIGHT,
    rowSelector: "[aria-posinset]",
    landmarks: months,
  });
  // The same ones at every render, or every row would be drawn again at
  // each step of a scroll.
  const onFocus = useCallback((txid: string, place: number) => setFocused({ txid, place }), []);
  const onOpen = useCallback((txid: string) => {
    const { selectedTxid, selectTx } = useUi.getState();
    selectTx(txid === selectedTxid ? null : txid);
  }, []);

  if (txs.length === 0) {
    return (
      <EmptyState
        title="No transactions yet"
        hint="Once this wallet sees activity on the chain, it shows up here."
      />
    );
  }

  const cols = showFiat ? COLS_FIAT : COLS_NO_FIAT;
  const narrowCols = showFiat ? COLS_FIAT_NARROW : COLS_NO_FIAT;
  const last = rows.length - 1;
  const known = items[rows[focused.place]]?.key === focused.txid;
  const moved = known || !focused.txid ? -1 : rows.findIndex((i) => items[i].key === focused.txid);
  const current = moved < 0 ? Math.min(focused.place, last) : moved;

  // Roving tabindex: one row in the tab order, the arrows walk the rest.
  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    const step = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity }[event.key];
    if (step === undefined) return;
    event.preventDefault();
    const place = Math.max(0, Math.min(last, current + step));
    const txid = items[rows[place]].key;
    // Mounted before it takes the focus: Home and End go past the view.
    flushSync(() => setFocused({ txid, place }));
    buttons.current.get(txid)?.focus();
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
      <ul
        ref={list}
        aria-label="Transactions"
        className="flex flex-col"
        style={{ minHeight: height }}
        onKeyDown={onKeyDown}
      >
        {/* The row in the tab order never leaves, nor the two beside it:
            the focus, and what gives it back, always find it. */}
        {mounted([rows[current - 1], rows[current], rows[current + 1]]).map((entry) => {
          if (entry.kind === "gap") {
            return <li key={`gap ${entry.top}`} aria-hidden="true" style={{ height: entry.size }} />;
          }
          const item = items[entry.index];
          if (item.kind === "month") {
            return (
              // It stays under the header while its rows scroll by. For the
              // eye only: every row's name says its own date.
              <li
                key={item.key}
                aria-hidden="true"
                className="sticky top-8 z-[5] flex h-9 items-center justify-between gap-4 border-b border-border/60 bg-surface px-3 font-ui text-[13px] font-semibold text-text"
              >
                <span className="truncate">{item.month.label}</span>
                <DayScale days={item.month.days} marks={item.month.marks} />
              </li>
            );
          }
          const { tx, place } = item;
          return (
            <TxRow
              key={item.key}
              tx={tx}
              place={place}
              count={rows.length}
              showFiat={showFiat}
              fiat={fiatOf(tx.net_sats)}
              selected={tx.txid === selectedTxid}
              tabbable={place === current}
              onFocus={onFocus}
              onOpen={onOpen}
              buttons={buttons}
            />
          );
        })}
      </ul>
    </div>
  );
}

const TxRow = memo(function TxRow({
  tx,
  place,
  count,
  showFiat,
  fiat,
  selected,
  tabbable,
  onFocus,
  onOpen,
  buttons,
}: {
  tx: TxSummary;
  /** Its place among the rows, mounted or not, and how many they are. */
  place: number;
  count: number;
  showFiat: boolean;
  fiat: string | null;
  selected: boolean;
  tabbable: boolean;
  onFocus: (txid: string, place: number) => void;
  onOpen: (txid: string) => void;
  buttons: RefObject<Map<string, HTMLButtonElement>>;
}) {
  const masked = useUi((state) => state.masked);
  const unit = useUi((state) => state.unit);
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
    <li
      aria-posinset={place + 1}
      aria-setsize={count}
      className={place === count - 1 ? undefined : "border-b border-border/60"}
    >
      <button
        ref={(el) => {
          if (el) buttons.current.set(tx.txid, el);
          else buttons.current.delete(tx.txid);
        }}
        type="button"
        tabIndex={tabbable ? 0 : -1}
        onFocus={() => onFocus(tx.txid, place)}
        onClick={() => onOpen(tx.txid)}
        aria-haspopup="dialog"
        aria-label={name}
        className={clsx(
          // Clear of the header and the month pinned over it.
          "scroll-mt-[68px]",
          // Painted on its own: the rows already there are not painted
          // again when a scroll brings others.
          "isolate",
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
});
