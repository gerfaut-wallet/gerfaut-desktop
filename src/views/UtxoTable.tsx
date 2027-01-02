import { clsx } from "clsx";
import { ArrowDown, ArrowUp, ArrowUpDown, Check, Clock, Copy } from "lucide-react";
import { memo, useMemo, useState, type FocusEvent, type ReactNode } from "react";
import type { UtxoInfo } from "../lib/ipc";
import { MASKED, MASKED_SPOKEN, formatAmount, formatBlocks, truncateMiddle } from "../lib/format";
import {
  capitalize,
  coinDelays,
  coinWords,
  compareDelays,
  type CoinDelay as Delay,
  type NamedBranch,
} from "../lib/policy";
import { useWindowed } from "../lib/windowed";
import { useFiatValues } from "../components/Amount";
import { EmptyState } from "../components/EmptyState";
import { ReusedMark } from "../components/ReusedMark";
import { HEADER_CELL, StateCell } from "../components/StateCell";
import { TIMELOCK_INK } from "../components/TimelockBadge";
import { useClipboard } from "../state/clipboard";
import { useUi } from "../state/store";

type SortKey = "amount" | "age" | "delay";
type Direction = "ascending" | "descending";
type Sort = { key: SortKey; dir: Direction } | null;

/** Where a first click starts: the biggest amount, the oldest coin, and
    the coin nearest to opening, each what the column is read for. */
const FIRST: Record<SortKey, Direction> = {
  amount: "descending",
  age: "descending",
  delay: "ascending",
};

/** 39px and the 1px hairline: a header of 40px, the floor of a desktop
    target, since Amount, Age and the delay are buttons that sort the
    table. */
const TH = clsx(
  "h-[39px] border-b border-border bg-strip px-3 py-0 text-left align-middle",
  HEADER_CELL,
);

/** Which columns give their room up as the table narrows, so that the
    address, and its mark when it has one, are never covered. The others
    take 384px, the fiat value 112 and the delay 168; an address and its
    mark want 226. First the outpoint, whose coin the address still
    names, then the fiat value, then the age, which the delay counts too. */
function hiddenUnder({
  marked,
  fiat,
  timed,
}: {
  marked: boolean;
  fiat: boolean;
  timed: boolean;
}): Record<"outpoint" | "fiat" | "age", string> {
  const outpoint = !marked
    ? timed
      ? "@max-[928px]:hidden"
      : "@max-[760px]:hidden"
    : timed
      ? fiat
        ? "@max-[1116px]:hidden"
        : "@max-[1004px]:hidden"
      : fiat
        ? "@max-[948px]:hidden"
        : "@max-[836px]:hidden";
  return {
    outpoint,
    fiat: timed ? "@max-[890px]:hidden" : marked ? "@max-[722px]:hidden" : "",
    age: timed ? "@max-[778px]:hidden" : "",
  };
}

/** Age as a coin tells it, with no hour made up: in the mempool, then
    its depth in blocks. Under six, the state column already counts the
    same blocks as confirmations. */
function age(confirmations: number): string {
  return confirmations === 0 ? "In mempool" : formatBlocks(confirmations);
}

/** The latest coin first, and those of one block by their outpoint:
    an order that owes nothing to what they are worth. */
function latestFirst(a: UtxoInfo, b: UtxoInfo): number {
  return (
    a.confirmations - b.confirmations ||
    (a.txid < b.txid ? -1 : a.txid > b.txid ? 1 : a.vout - b.vout)
  );
}

const ROW_HEIGHT = 40;
/** The header without its hairline, which a scaled screen thins. */
const HEADER_HEIGHT = 39;
const keyOf = (utxo: UtxoInfo) => `${utxo.txid}:${utxo.vout}`;
const heightOf = (_: UtxoInfo, rowHeight: number) => rowHeight;

/** The coins in the order a header asks for, those it cannot tell apart
    left as they came. A coin the branch does not list shows no delay:
    it stays last both ways. */
function sorted(utxos: UtxoInfo[], { key, dir }: NonNullable<Sort>, timed: NamedBranch | null) {
  const sign = dir === "ascending" ? 1 : -1;
  if (key !== "delay") {
    const figure = (utxo: UtxoInfo) => (key === "amount" ? utxo.value_sats : utxo.confirmations);
    return [...utxos].sort((a, b) => sign * (figure(a) - figure(b)));
  }
  const delays = timed ? coinDelays(timed.branch) : new Map<string, Delay>();
  const delayOf = (utxo: UtxoInfo) => delays.get(keyOf(utxo));
  return [...utxos].sort((a, b) => {
    const [left, right] = [delayOf(a), delayOf(b)];
    if (left && right) return sign * compareDelays(left, right);
    return left ? -1 : right ? 1 : 0;
  });
}

/** Dense UTXO table at 40px a row: amount and fiat in columns of their
    own on one line, identifiers as bare mono text whose copy icon shows
    on row hover and on focus, Amount, Age and the delay sortable, the
    state first with the same check rule as the transactions. With
    `timed`, the branch the Overview's policy row names, a last column
    says where each coin stands on it, in that row's words. A
    long table mounts the rows around the view and no others. */
export function UtxoTable({
  utxos,
  timed = null,
}: {
  utxos: UtxoInfo[];
  timed?: NamedBranch | null;
}) {
  const masked = useUi((state) => state.masked);
  const showFiat = useUi((state) => state.fiatEnabled && !state.masked);
  const fiatOf = useFiatValues();
  const [sort, setSort] = useState<Sort>(null);
  // Hidden amounts do not sort: the order alone would tell the biggest
  // coin from the smallest. The core's own goes by amount too, so the
  // latest coin comes first instead, and between coins that wait the
  // same. A delay whose column has gone sorts nothing either.
  const unsortable = (masked && sort?.key === "amount") || (!timed && sort?.key === "delay");
  const order = unsortable ? null : sort;
  const rows = useMemo(() => {
    const listed = masked ? [...utxos].sort(latestFirst) : utxos;
    return order ? sorted(listed, order, timed) : listed;
  }, [utxos, masked, order, timed]);
  const { list, mounted, height } = useWindowed<HTMLTableSectionElement, UtxoInfo>({
    items: rows,
    order: `${masked} ${order?.key} ${order?.dir}`,
    keyOf,
    heightOf,
    rowHeight: ROW_HEIGHT,
    rowSelector: "[aria-rowindex]",
  });
  // The same object until a column changes its mind, or every row would
  // be drawn again at each step of a scroll.
  const hidden = useMemo(
    () =>
      hiddenUnder({
        marked: utxos.some((utxo) => utxo.reused),
        fiat: showFiat,
        timed: timed !== null,
      }),
    [utxos, showFiat, timed],
  );
  // The coin whose button had the focus last.
  const [focused, setFocused] = useState("");

  if (utxos.length === 0) {
    return (
      <EmptyState
        title="No unspent outputs"
        hint="UTXOs appear here as soon as the wallet holds coins."
      />
    );
  }

  // None, then the column's first way, then the other, then back to the
  // core's order.
  const cycle = (key: SortKey) =>
    setSort((s) =>
      s?.key !== key
        ? { key, dir: FIRST[key] }
        : s.dir === FIRST[key]
          ? { key, dir: s.dir === "ascending" ? "descending" : "ascending" }
          : null,
    );

  const sortHeader = (key: SortKey, label: string, width: string) => {
    if (key === "amount" && masked) {
      return (
        <th scope="col" className={clsx(TH, width, "text-right")}>
          {label}
        </th>
      );
    }
    // The arrow goes on the inner side: the label keeps the edge its
    // column is set on.
    const left = key === "delay";
    const dir = order?.key === key ? order.dir : undefined;
    const Arrow = dir === "ascending" ? ArrowUp : dir === "descending" ? ArrowDown : ArrowUpDown;
    return (
      <th scope="col" aria-sort={dir ?? "none"} className={clsx(TH, width, !left && "text-right")}>
        <button
          type="button"
          onClick={() => cycle(key)}
          className={clsx(
            "inline-flex h-[39px] cursor-pointer items-center gap-1 uppercase hover:text-text focus-visible:outline-offset-[-2px]",
            !left && "flex-row-reverse",
          )}
        >
          {label}
          <Arrow
            size={12}
            strokeWidth={2}
            aria-hidden
            className={dir ? "opacity-100" : "opacity-60"}
          />
        </button>
      </th>
    );
  };

  const last = rows.length - 1;
  const held = focused ? rows.findIndex((utxo) => keyOf(utxo) === focused) : -1;
  const onFocus = (event: FocusEvent) => {
    const index = event.target.closest("tr")?.getAttribute("aria-rowindex");
    if (index) setFocused(keyOf(rows[Number(index) - 2]));
  };
  // Tab finds its way from every row: the first and the last are where
  // it comes in, and a row that has the focus keeps its neighbours.
  const always = held < 0 ? [0, last] : [0, held - 1, held, held + 1, last];

  // The widths ride on the header cells, which a fixed table reads:
  // a column hidden by the table's width then takes its width away.
  return (
    <div className="@container" style={{ minHeight: height && HEADER_HEIGHT + height }}>
      <table
        aria-rowcount={rows.length + 1}
        className="w-full table-fixed border-separate border-spacing-0"
      >
        {/* Pinned while long lists scroll under it, on an opaque paint. */}
        <thead className="sticky top-0 z-10">
          <tr aria-rowindex={1}>
            <th scope="col" className={clsx(TH, "w-[112px]")}>
              Status
            </th>
            {sortHeader("amount", "Amount", "w-[152px]")}
            {showFiat && (
              <th scope="col" className={clsx(TH, "w-[112px] text-right", hidden.fiat)}>
                Value
              </th>
            )}
            <th scope="col" className={TH}>
              Address
            </th>
            <th scope="col" className={clsx(TH, hidden.outpoint)}>
              Outpoint
            </th>
            {sortHeader("age", "Age", clsx("w-[120px]", hidden.age))}
            {timed && sortHeader("delay", timed.name, "w-[168px]")}
          </tr>
        </thead>
        <tbody ref={list} onFocus={onFocus}>
          {mounted(always).map((entry) =>
            entry.kind === "gap" ? (
              <tr key={`gap ${entry.top}`} aria-hidden="true">
                <td className="p-0" style={{ height: entry.size }} />
              </tr>
            ) : (
              <UtxoRow
                key={keyOf(rows[entry.index])}
                utxo={rows[entry.index]}
                place={entry.index}
                last={entry.index === last}
                showFiat={showFiat}
                fiat={fiatOf(rows[entry.index].value_sats)}
                timed={timed}
                hidden={hidden}
              />
            ),
          )}
        </tbody>
      </table>
    </div>
  );
}

const UtxoRow = memo(function UtxoRow({
  utxo,
  place,
  last,
  showFiat,
  fiat,
  timed,
  hidden,
}: {
  utxo: UtxoInfo;
  /** Its place among the rows, mounted or not. */
  place: number;
  last: boolean;
  showFiat: boolean;
  fiat: string | null;
  timed: NamedBranch | null;
  hidden: ReturnType<typeof hiddenUnder>;
}) {
  const masked = useUi((state) => state.masked);
  const unit = useUi((state) => state.unit);
  return (
    <tr
      aria-rowindex={place + 2}
      className={clsx(
        // Painted on its own: the rows already there are not painted
        // again when a scroll brings others.
        "isolate",
        "group/row h-10 transition-colors hover:bg-sunken/60 [&>td]:h-10 [&>td]:py-0",
        !last &&
          "[&>td]:shadow-[inset_0_-1px_0_color-mix(in_srgb,var(--color-border)_60%,transparent)]",
      )}
    >
      <td className="px-3">
        <StateCell status={utxo.status} confirmations={utxo.confirmations} />
      </td>
      <td className="truncate px-3 text-right tabular text-[13px] font-medium text-text">
        {masked ? (
          // A hidden amount is never spoken, not even as its mask.
          <>
            <span aria-hidden>{MASKED}</span>
            <span className="sr-only">{MASKED_SPOKEN}</span>
          </>
        ) : (
          <span className="selectable">{formatAmount(utxo.value_sats, unit)}</span>
        )}
      </td>
      {showFiat && (
        <td className={clsx("truncate px-3 text-right tabular text-[13px] text-muted", hidden.fiat)}>
          {fiat ?? ""}
        </td>
      )}
      <td className="px-3">
        {utxo.address ? (
          <CopyText
            value={utxo.address}
            what={utxo.reused ? "reused address" : "address"}
            head={8}
            mark={utxo.reused && <ReusedMark />}
          />
        ) : (
          <span className="font-ui text-[13px] text-muted">No address</span>
        )}
      </td>
      <td className={clsx("px-3", hidden.outpoint)}>
        <CopyText value={`${utxo.txid}:${utxo.vout}`} what="outpoint" head={8} />
      </td>
      <td className={clsx("truncate px-3 text-right tabular text-[13px] text-muted", hidden.age)}>
        {age(utxo.confirmations)}
      </td>
      {timed && (
        <td className="px-3">
          <CoinDelay timed={timed} outpoint={`${utxo.txid}:${utxo.vout}`} />
        </td>
      )}
    </tr>
  );
});

/** Where a coin stands on the timed branch: a glyph and the words of
    the Overview's policy row, in the core's tone, so the colour never
    says it alone. Empty for a coin the policy has not counted yet, the
    two lists being read apart. */
function CoinDelay({ timed, outpoint }: { timed: NamedBranch; outpoint: string }) {
  const words = coinWords(timed.branch, outpoint);
  if (!words) return null;
  const Glyph = words.glyph === "check" ? Check : Clock;
  const text = capitalize(words.text);
  return (
    <span
      data-coin-delay
      title={`${timed.name} ${words.text}`}
      className={clsx("flex min-w-0 items-center gap-1.5 font-ui text-[13px]", TIMELOCK_INK[words.tone])}
    >
      <Glyph size={14} strokeWidth={1.5} aria-hidden className="shrink-0" />
      <span className="truncate">{text}</span>
    </span>
  );
}

/** An identifier as bare mono text, cut in the middle; the whole cell
    height is its copy target, the icon shows on row hover and on focus.
    `mark` follows the text; the label hides it, so `what` says it too. */
function CopyText({
  value,
  what,
  head,
  mark,
}: {
  value: string;
  what: string;
  head: number;
  mark?: ReactNode;
}) {
  const clipboard = useClipboard();
  return (
    <button
      type="button"
      onClick={() => void clipboard.copy(value)}
      title={value}
      aria-label={`Copy ${what}`}
      className="group/copy flex h-10 w-full min-w-0 cursor-pointer items-center gap-1.5 font-data text-[13px] text-muted hover:text-text focus-visible:outline-offset-[-2px]"
    >
      {/* A fixed cut, one ellipsis and no gap: a head cut to the room
          there is left the part of a glyph cell the ellipsis missed. */}
      <span className="min-w-0 whitespace-nowrap">{truncateMiddle(value, head, 6)}</span>
      {mark}
      {clipboard.copied ? (
        <Check size={14} strokeWidth={1.5} aria-hidden className="shrink-0 text-confirmed" />
      ) : (
        <Copy
          size={14}
          strokeWidth={1.5}
          aria-hidden
          // Hidden and not see-through: an icon at no opacity is painted.
          className="invisible shrink-0 group-hover/row:visible group-focus-visible/copy:visible"
        />
      )}
    </button>
  );
}
