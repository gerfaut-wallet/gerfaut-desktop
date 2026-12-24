import { clsx } from "clsx";
import { useSwap } from "../lib/motion";
import {
  Archive,
  ArrowLeftRight,
  ChevronRight,
  Clock,
  Coins,
  Pencil,
  Route,
  Wallet,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { Balance, ListAmount } from "../components/Amount";
import { useCreditFor } from "../components/PriceCredit";
import { BalanceChart } from "../components/BalanceChart";
import { CoverageBadge } from "../components/CoverageBadge";
import { SyncGlyph } from "../components/SyncIndicator";
import { DirectionChip } from "../components/DirectionChip";
import { LoadFailure } from "../components/LoadFailure";
import { PAGE_TITLE_TEXT, PageHeader, PageTitle } from "../components/PageHeader";
import { Strip, StripLink } from "../components/Strip";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  MASKED,
  formatAmountSigned,
  formatCurrency,
  formatTimestamp,
  groupThousands,
  relativeTime,
  truncateMiddle,
  UNKNOWN,
} from "../lib/format";
import { plainMessage } from "../lib/ipc";
import type { PriceRange, SyncStamp, TxSummary, WalletMeta, WalletSnapshot } from "../lib/ipc";
import { policyDigest } from "../lib/policy";
import { balanceSeries } from "../lib/series";
import {
  shownSeries,
  torDown,
  usePriceHistory,
  usePriceTable,
  useRenameWallet,
  useSnapshot,
  useUtxos,
  useWalletPolicy,
} from "../state/queries";
import { coverageOf, useLiveStatus, waitingWords } from "../state/live";
import { useUi } from "../state/store";
import { useNow } from "../state/clock";
import { useWalletSync } from "../state/walletSync";
import { failureOf, freshnessOf, isFirstSync } from "../lib/syncState";
import type { Freshness } from "../lib/syncState";
import { sentence } from "../lib/sentence";

const RANGE_LABEL: Record<PriceRange, string> = {
  day: "1D",
  week: "1W",
  month: "1M",
  year: "1Y",
  max: "Max",
};

/** Overview of one wallet: one fixed, glanceable dashboard. The balance
    first, over the curve that led to it; then the latest activity, the
    bitcoin price and the shortcuts; at the foot, where the watch stands.
    Sized to the window, nothing to arrange. */
export function HomeView({ walletId }: { walletId: string }) {
  const snapshot = useSnapshot(walletId);
  const sync = useWalletSync(walletId);
  // The failure of this wallet's last sync, still said while it syncs
  // again.
  const failure = failureOf(sync);
  // Loading, failed or read: each state fades in where the last stood.
  const arrive = useSwap(
    snapshot.isPending ? "loading" : snapshot.isError || !snapshot.data ? "failed" : "read",
  );

  if (snapshot.isPending) {
    return <p className={`py-4 font-ui text-sm text-muted ${arrive}`}>Loading wallet…</p>;
  }
  if (snapshot.isError || !snapshot.data) {
    return (
      <LoadFailure
        className={arrive}
        what="This wallet"
        error={snapshot.error}
        retrying={snapshot.isFetching}
        onRetry={() => void snapshot.refetch()}
      />
    );
  }
  const { meta } = snapshot.data;
  // Nothing was fetched yet: a zero, a "never" and an empty list are
  // not answers. The cards say they wait instead.
  const firstSync = isFirstSync(sync, meta);

  return (
    // The page measures its canvas, not the window: as tall as it is,
    // the balance panel taking what the others leave. In a short window
    // the balance stands beside its curve instead of over it, and the
    // activity gives up its last row, so the page still fits. Down to
    // the curve, each level takes a share of a flex column: WebKitGTK
    // resolves no percentage of a height that is itself a share.
    <div className={`@container flex min-h-full flex-col gap-4 pb-2 ${arrive}`}>
      {/* No freshness line here: Watch status carries it below. */}
      <div className="-mb-4">
        <PageHeader heading={<WalletTitle key={meta.id} meta={meta} />} />
      </div>
      <BalancePanel
        snapshot={snapshot.data}
        walletId={walletId}
        error={failure}
        firstSync={firstSync}
      />
      {/* One column only under the window's own minimum, where a tiling
          window manager can put it. */}
      <div className="flex shrink-0 gap-4 @max-[640px]:flex-col">
        <ActivityCard snapshot={snapshot.data} firstSync={firstSync} />
        <div className="flex w-[320px] shrink-0 flex-col gap-4 @max-[760px]:w-[272px] @max-[640px]:w-full">
          <PriceCard />
          <ShortcutsCard />
        </div>
      </div>
      <StatusStrip
        snapshot={snapshot.data}
        error={failure}
        syncing={sync.state === "syncing"}
        reading={snapshot.isFetching}
      />
    </div>
  );
}

function Card({
  label,
  children,
  className,
  action,
}: {
  label: string;
  children: ReactNode;
  className?: string;
  action?: ReactNode;
}) {
  return (
    <section
      aria-label={label}
      className={clsx(
        "flex flex-col rounded-lg border border-border bg-surface px-5 pb-4 pt-3.5",
        className,
      )}
    >
      {/* One height with or without an action, so the labels of two cards
          side by side share a line. */}
      <div className="mb-2 flex h-7 items-center justify-between gap-2">
        <CardLabel>{label}</CardLabel>
        {action}
      </div>
      <div className="flex min-h-0 flex-1 flex-col">{children}</div>
    </section>
  );
}

function CardLabel({ children }: { children: ReactNode }) {
  return (
    <p className="font-ui text-xs font-medium uppercase tracking-[0.04em] text-muted">
      {children}
    </p>
  );
}

/** A way out of a card, at the end of its header: a text link whose
    target is as tall as any control, over the header's own edges. */
function CardLink({ children, onClick }: { children: ReactNode; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="-mr-2 inline-flex h-10 shrink-0 cursor-pointer items-center rounded-md px-2 font-ui text-xs font-medium text-primary transition-colors hover:bg-sunken"
    >
      {children}
    </button>
  );
}

/** The title's box, the same whether it is read or edited. */
const TITLE_BOX = "-mx-2 rounded-md border border-transparent px-2 py-0.5";

/** The wallet's name, and the place to correct it: the title is a
    button, the button becomes a field. Enter or leaving the field
    saves a changed, non-empty name; Escape keeps the old one. What the
    core refuses is said under the title in the muted voice — a name
    is not a chain event, so never in red. */
function WalletTitle({ meta }: { meta: WalletMeta }) {
  const rename = useRenameWallet();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(meta.name);
  const [error, setError] = useState<string | null>(null);
  // The name the core accepted, shown until the snapshot says it too:
  // the refetch trails the write by a frame, and neither the old name
  // nor, when two renames follow each other, the one in between must
  // flash back meanwhile.
  const [accepted, setAccepted] = useState<string | null>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  // Enter, Escape and blur can all fire for one edit: the first counts.
  const settled = useRef(false);
  // Focus goes back to the title when the keyboard ended the edit, and
  // stays where the pointer went when a click did.
  const returnFocus = useRef(false);

  const name = accepted ?? meta.name;

  useEffect(() => {
    if (accepted !== null && meta.name === accepted) setAccepted(null);
  }, [meta.name, accepted]);

  useEffect(() => {
    if (editing) {
      inputRef.current?.focus();
      inputRef.current?.select();
    } else if (returnFocus.current) {
      returnFocus.current = false;
      buttonRef.current?.focus();
    }
  }, [editing]);

  const begin = () => {
    setDraft(name);
    setError(null);
    settled.current = false;
    setEditing(true);
  };

  const close = () => {
    returnFocus.current = document.activeElement === inputRef.current;
    setEditing(false);
  };

  const finish = (save: boolean) => {
    if (settled.current) return;
    settled.current = true;
    const next = draft.trim();
    if (!save || next.length === 0 || next === name) {
      close();
      return;
    }
    rename.mutate(
      { id: meta.id, name: next },
      {
        onSuccess: () => {
          setAccepted(next);
          close();
        },
        onError: (failure) => {
          setError(sentence(plainMessage(failure)));
          close();
        },
      },
    );
  };

  return (
    <div>
      {/* The heading stays whether it is read or edited: the page keeps
          its title in the outline while the field is open. */}
      <PageTitle aria-label={name}>
        {editing ? (
          <input
            ref={inputRef}
            autoComplete="off"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            onKeyDown={(event) => {
              if (event.key !== "Enter" && event.key !== "Escape") return;
              // Closing hands focus to the title button, and the same
              // key's press would then activate it and reopen the field.
              event.preventDefault();
              finish(event.key === "Enter");
            }}
            onBlur={() => finish(true)}
            readOnly={rename.isPending}
            aria-busy={rename.isPending || undefined}
            aria-label="Wallet name"
            className={clsx(
              "field-focus selectable block w-full max-w-md bg-sunken",
              PAGE_TITLE_TEXT,
              TITLE_BOX,
            )}
          />
        ) : (
          <button
            ref={buttonRef}
            type="button"
            onClick={begin}
            aria-label={`Rename ${name}`}
            className={clsx(
              "group inline-flex max-w-full cursor-pointer items-center gap-2 text-left transition-colors",
              "hover:bg-sunken/60 focus-visible:bg-sunken/60",
              TITLE_BOX,
            )}
          >
            <span className="truncate">{name}</span>
            <Pencil
              size={16}
              strokeWidth={1.5}
              aria-hidden
              className="shrink-0 text-muted opacity-0 transition-opacity group-hover:opacity-60 group-focus-visible:opacity-60"
            />
          </button>
        )}
      </PageTitle>
      {error && (
        <p role="status" className="mt-1 font-ui text-xs text-muted">
          {error}
        </p>
      )}
    </div>
  );
}

// --- the balance --------------------------------------------------------

/** The figure alone can lie: a wallet that never reached a backend shows
    zero. The note says where the number comes from, and only then: a
    balance with nothing to explain explains nothing. "All funds
    confirmed" was the normal state announcing itself. */
function balanceNote(meta: WalletMeta, error: string | null, firstSync: boolean): string | null {
  if (error && !meta.last_sync) return "Sync failed: nothing fetched yet.";
  if (error) return "Sync failed: showing the last known balance.";
  if (firstSync) return "Syncing…";
  if (!meta.last_sync) return "Not synced yet.";
  return null;
}

/** What of the total is still moving: the signed sum of the
    transactions not yet in a block, behind a clock. The total above
    already counts it; this line says how much of it the chain has not
    taken yet, and which way it is going. Amber is the colour of
    waiting, and the word and the glyph say it without the colour. */
function PendingLine({ sats }: { sats: number }) {
  const { masked, unit } = useUi();
  const figure = masked ? MASKED : formatAmountSigned(sats, unit);
  return (
    <p className="mt-2 flex items-center gap-1.5 tabular text-[13px] font-medium text-pending">
      <Clock size={14} strokeWidth={1.5} aria-hidden />
      <span>{figure}</span>
      <span className="font-ui">pending</span>
    </p>
  );
}

/** Where the balance goes, while there is none to print: the dash of a
    figure nobody has, at the size of the figure, so the card keeps its
    lines. The note under it says why. */
function BalanceUnknown() {
  return (
    <div
      aria-hidden
      className="tabular text-amount font-semibold leading-[1.1] tracking-[-0.02em] text-muted"
    >
      {UNKNOWN}
    </div>
  );
}

/** The balance and the curve that led to it, one panel for one fact,
    over the counts of what it is made of. */
function BalancePanel({
  snapshot,
  walletId,
  error,
  firstSync,
}: {
  snapshot: WalletSnapshot;
  walletId: string;
  error: string | null;
  firstSync: boolean;
}) {
  const utxos = useUtxos(walletId, true);
  const policy = useWalletPolicy(walletId);
  const { setView, masked } = useUi();
  const { balance, meta } = snapshot;
  const note = balanceNote(meta, error, firstSync);
  // The policy in the grammar of the counts: "1 key", "2 of 3 keys",
  // "Recovery in 142 days". Until it is in, the cell is only its name.
  const digest = policy.data ? policyDigest(policy.data) : { figure: "Policy", label: "" };
  const arrive = useSwap(firstSync);
  return (
    <section
      aria-label="Total balance"
      className="flex shrink-0 grow basis-[264px] flex-col overflow-hidden rounded-lg border border-border bg-surface short:basis-[180px]"
    >
      <div className="flex min-h-0 flex-1 flex-col short:flex-row">
        <div className="px-5 pt-3.5 short:w-[288px] short:shrink-0">
          <div className="flex h-7 items-center">
            <CardLabel>Total balance</CardLabel>
          </div>
          <div key={String(firstSync)} className={arrive}>
            {firstSync && !masked ? <BalanceUnknown /> : <Balance sats={balance.total} />}
          </div>
          {note ? (
            <p
              className={clsx(
                "mt-1.5 flex gap-1.5 font-ui text-xs",
                error ? "font-medium text-pending" : "text-muted",
              )}
            >
              {/* As tall as a line of the text, so it sits on the first. */}
              {error && (
                <span className="flex h-4 items-center">
                  <SyncGlyph state="failed" />
                </span>
              )}
              {note}
            </p>
          ) : (
            balance.pending_net_sats !== null && <PendingLine sats={balance.pending_net_sats} />
          )}
        </div>
        <History snapshot={snapshot} firstSync={firstSync} />
      </div>
      <Strip>
        <StripLink
          icon={<Coins size={16} strokeWidth={1.5} aria-hidden />}
          figure={
            firstSync
              ? UNKNOWN
              : utxos.data
                ? groupThousands(String(utxos.data.length))
                : utxos.isError
                  ? "—"
                  : "…"
          }
          label={`UTXO${!firstSync && utxos.data?.length === 1 ? "" : "s"}`}
          onClick={() => setView("utxos")}
        />
        <StripLink
          icon={<ArrowLeftRight size={16} strokeWidth={1.5} aria-hidden />}
          figure={firstSync ? UNKNOWN : groupThousands(String(meta.cached.tx_count))}
          label={`transaction${!firstSync && meta.cached.tx_count === 1 ? "" : "s"}`}
          onClick={() => setView("transactions")}
        />
        <StripLink
          icon={<Route size={16} strokeWidth={1.5} aria-hidden />}
          figure={digest.figure}
          label={digest.label}
          hint={policy.data ? "policy" : undefined}
          onClick={() => setView("policy")}
        />
      </Strip>
    </section>
  );
}

function History({ snapshot, firstSync }: { snapshot: WalletSnapshot; firstSync: boolean }) {
  const { masked, unit } = useUi();
  const points = balanceSeries(snapshot.txs, snapshot.balance.total);
  return (
    <section aria-label="Balance history" className="flex min-h-0 min-w-0 flex-1 flex-col px-5 pb-3 pt-2 short:pl-0 short:pt-4">
      <h2 className="sr-only">Balance history</h2>
      {masked ? (
        <p className="flex flex-1 items-center justify-center font-ui text-sm text-muted">
          {MASKED} · amounts are hidden
        </p>
      ) : points.length < 2 ? (
        <p className="mx-auto flex max-w-sm flex-1 items-center justify-center text-center font-ui text-sm text-muted">
          {firstSync
            ? "Reading this wallet's history from the chain. The first time takes the longest."
            : "Not enough history to chart yet."}
        </p>
      ) : (
        <BalanceChart points={points} unit={unit} />
      )}
    </section>
  );
}

// --- under it -----------------------------------------------------------

/** One line that leads to a setting: an icon, its name, a chevron. */
function LinkRow({
  icon,
  label,
  hint,
  onClick,
}: {
  icon: ReactNode;
  label: string;
  /** Where the row leads, for a reader who cannot see the icon. */
  hint?: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="group flex h-11 w-full cursor-pointer items-center gap-2 rounded-md px-2 text-left transition-colors hover:bg-sunken/60"
    >
      <span className="text-muted">{icon}</span>
      <span className="font-ui text-[13px] font-medium text-text">
        {label}
        {hint && <span className="sr-only">, {hint}</span>}
      </span>
      <ChevronRight
        size={14}
        strokeWidth={1.5}
        aria-hidden
        className="ml-auto text-muted opacity-60 transition-opacity group-hover:opacity-100"
      />
    </button>
  );
}

function PriceCard() {
  const { fiatEnabled, fiatSource, fiatCurrency, priceRange, setPriceRange } = useUi();
  // The ranges the source serves, as the core's table lists them. The
  // compact widget offers no "max": a lifetime of price says nothing at
  // a glance.
  const table = usePriceTable().data;
  const served = table?.sources.find((entry) => entry.source === fiatSource)?.ranges ?? [];
  const ranges: PriceRange[] = served.filter((range) => range !== "max");
  const range = ranges.includes(priceRange) ? priceRange : (ranges[0] ?? "month");
  // Fiat off means silent: the card used to ask CoinGecko for a year of
  // price at every launch whatever the setting said, which tells a
  // third party this machine opened a bitcoin wallet just now.
  // Asked once the ranges are known, so the range asked for is one the
  // source serves, and the series is asked once.
  const history = usePriceHistory(range, fiatEnabled && table !== undefined);
  const now = useNow();
  // A refresh that failed keeps the series before it on screen, dated,
  // while it is younger than what the core keeps a quote; older, its
  // last point would read as today's price.
  const shown = shownSeries(
    history,
    { currency: fiatCurrency, source: fiatSource },
    table?.keep_secs,
    now,
  );
  const answer = shown?.series;
  const points = answer?.points ?? [];
  const first = points[0];
  const last = points[points.length - 1];
  const arrive = useSwap(last === undefined);
  // The price on screen is the source's: the screen credits it.
  useCreditFor(fiatEnabled && last ? answer?.source : null);
  const change = first && last ? ((last.rate - first.rate) / first.rate) * 100 : null;

  if (!fiatEnabled) {
    // No range to pick over a price nobody fetched: an empty card says
    // what it would hold and what turns it on, and asks for nothing.
    return (
      <Card label="Bitcoin price" className="flex-1">
        <p className="font-ui text-sm text-muted">
          Turn on fiat value in Settings to see the price.
        </p>
      </Card>
    );
  }

  return (
    <Card
      label="Bitcoin price"
      className="flex-1"
      action={
        <RadioGroup
          aria-label="Price range"
          value={range}
          onValueChange={(next) => setPriceRange(next as PriceRange)}
        >
          {ranges.map((option) => (
            <RadioGroupItem key={option} value={option} tone="quiet">
              {RANGE_LABEL[option]}
            </RadioGroupItem>
          ))}
        </RadioGroup>
      }
    >
      {last ? (
        <div className={`flex flex-1 flex-wrap content-end items-center gap-2.5 ${arrive}`}>
          <span className="tabular text-[22px] font-semibold leading-tight text-text">
            {formatCurrency(last.rate, fiatCurrency, { maximumFractionDigits: 0 })}
          </span>
          {change !== null && (
            <span
              className={clsx(
                "tabular inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-medium",
                change >= 0
                  ? "border-confirmed/25 bg-confirmed-surface text-confirmed"
                  : "border-alert/25 bg-alert-surface text-alert",
              )}
            >
              {change >= 0 ? "+" : "−"}
              {Math.abs(change).toFixed(1)}%
            </span>
          )}
          {shown?.kept && (
            <p className="tabular basis-full font-ui text-xs text-muted">
              Updated {relativeTime(shown.series.at, now)}
            </p>
          )}
        </div>
      ) : (
        <p className="font-ui text-sm text-muted">
          {!history.isError && !answer
            ? "Loading…"
            : torDown(history.error)
              ? "Tor is not available, so no price was asked."
              : "The price source did not answer."}
        </p>
      )}
    </Card>
  );
}

/** The two settings a watcher reaches for from the overview, as rows
    that lead there: the backup, and the wallet list. Structure, not
    amounts — visible in masked mode like the count rows above. */
function ShortcutsCard() {
  const { openSettings } = useUi();
  return (
    <Card label="Shortcuts">
      <div className="-mx-2 -mb-2">
        <LinkRow
          icon={<Archive size={16} strokeWidth={1.5} aria-hidden />}
          label="Backup & sync"
          onClick={() => openSettings("backup")}
        />
        <LinkRow
          icon={<Wallet size={16} strokeWidth={1.5} aria-hidden />}
          label="Manage wallets"
          hint="rename, reorder, remove"
          onClick={() => openSettings("wallets")}
        />
      </div>
    </Card>
  );
}

/** The value of the "Last sync" row. A first sync that runs has no
    date yet, and "never" would be read as an answer. A failure leaves
    the figures of the last good sync on screen: the row dates them
    before it says the failure, so the age reads as the last sync's,
    not the failure's. Every value is the same box, glyph or not: the
    words carry the baseline, so a state that gains a glyph does not
    move the rows under it. */
function lastSyncValue(fresh: Freshness, now: number): ReactNode {
  const ago = (stamp: SyncStamp, after = "") => (
    <span className="tabular self-baseline">{`${relativeTime(stamp.at, now)}${after}`}</span>
  );
  switch (fresh.state) {
    case "failed":
      return (
        <span className="inline-flex items-center gap-1">
          {fresh.stamp && ago(fresh.stamp, " · ")}
          <span className="flex text-pending">
            <SyncGlyph state="failed" />
          </span>
          <span className="self-baseline text-pending">Sync failed</span>
        </span>
      );
    case "stale":
      return (
        <span className="inline-flex items-center gap-1 text-pending">
          <SyncGlyph state="stale" />
          {ago(fresh.stamp)}
        </span>
      );
    case "syncing":
    case "fresh":
      return (
        <span className="inline-flex items-center gap-1">
          {fresh.stamp ? ago(fresh.stamp) : <span className="self-baseline">Syncing…</span>}
        </span>
      );
    case "never":
      return (
        <span className="inline-flex items-center gap-1">
          <span className="self-baseline">never</span>
        </span>
      );
  }
}

/** Where the watch stands: when it last reached a backend, which one,
    and how far the chain had got, on one line at the foot of the page.
    A failure has the width of the page to say why. The action leads to
    the node settings, where the backend is chosen. */
function StatusStrip({
  snapshot,
  error,
  syncing,
  reading,
}: {
  snapshot: WalletSnapshot;
  /** The last failure, still said while a sync runs again. */
  error: string | null;
  syncing: boolean;
  /** The snapshot is being read again. */
  reading: boolean;
}) {
  const { openSettings } = useUi();
  const now = useNow();
  const syncingAll = useUi((state) => state.syncingAll !== null);
  const { meta, tip_height } = snapshot;
  // Said only while the live watch is short of room: with room for
  // every address, every wallet is live and the row would say nothing.
  const live = useLiveStatus();
  const coverage = coverageOf(live.data?.status, meta.id);
  // A failure is said while the next sync runs too, as under the
  // balance: here it goes before the sync, not after it.
  const fresh = freshnessOf(
    {
      stamp: meta.last_sync,
      phase: error !== null ? "failed" : syncing ? "syncing" : "idle",
      // See `SyncIndicator`: not old while the figures are read again.
      settled: !reading && !syncingAll,
    },
    now,
  );
  const rows: { label: string; value: ReactNode; detail?: string }[] = [
    {
      label: "Last sync",
      value: lastSyncValue(fresh, now),
      // Why, under the row rather than behind a hover: the core states
      // it in a sentence, and a sentence is read where it lands.
      detail: error ?? undefined,
    },
    {
      label: "Backend",
      value: meta.last_sync ? (
        <span className="font-data text-[12px]">{meta.last_sync.backend}</span>
      ) : (
        "—"
      ),
    },
    {
      label: "Block",
      value:
        tip_height > 0 ? (
          <span className="tabular">{groupThousands(String(tip_height))}</span>
        ) : (
          "—"
        ),
    },
    ...(coverage
      ? [
          {
            label: "Live watch",
            value: <CoverageBadge coverage={coverage} said={coverage.coverage !== "live"} />,
            detail: coverage.coverage === "live" ? undefined : waitingWords(coverage),
          },
        ]
      : []),
  ];
  const details = rows.filter((row) => row.detail);
  return (
    <section
      aria-label="Watch status"
      className="shrink-0 rounded-lg border border-border bg-surface"
    >
      {/* Each fact carries its own name: the title is for the outline. */}
      <h2 className="sr-only">Watch status</h2>
      <div className="flex h-11 items-center px-5">
        <dl className="flex min-w-0 flex-1 items-center divide-x divide-border/60">
          {rows.map((row) => (
            <div
              key={row.label}
              className="flex min-w-0 items-baseline gap-2 px-5 first:pl-0 last:pr-0"
            >
              <dt className="shrink-0 font-ui text-xs text-muted">{row.label}</dt>
              <dd className="min-w-0 truncate font-ui text-[13px] text-text">{row.value}</dd>
            </div>
          ))}
        </dl>
        <CardLink onClick={() => openSettings("network")}>Node settings →</CardLink>
      </div>
      {details.map((row) => (
        <p
          key={row.label}
          className="line-clamp-2 border-t border-border/60 px-5 py-2.5 font-ui text-xs text-muted"
          title={row.detail}
        >
          {row.detail}
        </p>
      ))}
    </section>
  );
}

function ActivityCard({ snapshot, firstSync }: { snapshot: WalletSnapshot; firstSync: boolean }) {
  const { selectTx, setView } = useUi();
  const txs = snapshot.txs.slice(0, 5);
  return (
    <Card
      label="Latest activity"
      className="min-w-0 flex-1"
      action={
        txs.length > 0 ? (
          <CardLink onClick={() => setView("transactions")}>All transactions →</CardLink>
        ) : undefined
      }
    >
      {txs.length === 0 ? (
        <p className="font-ui text-sm text-muted">
          {firstSync
            ? "Syncing…"
            : "No transactions yet. Once this wallet sees activity on the chain, it shows up here."}
        </p>
      ) : (
        <ul className="-mx-2 -mb-2">
          {txs.map((tx) => (
            <ActivityRow key={tx.txid} tx={tx} onOpen={() => selectTx(tx.txid)} />
          ))}
        </ul>
      )}
    </Card>
  );
}

function ActivityRow({ tx, onOpen }: { tx: TxSummary; onOpen: () => void }) {
  const incoming = tx.net_sats >= 0;
  const pending = tx.status.state === "pending";
  return (
    <li className="relative after:absolute after:inset-x-2 after:bottom-0 after:h-px after:bg-border/60 last:after:hidden shortest:nth-4:after:hidden shortest:nth-5:hidden">
      <button
        type="button"
        onClick={onOpen}
        className="group flex h-11 w-full cursor-pointer items-center gap-2.5 rounded-md px-2 text-left transition-colors hover:bg-sunken/60"
      >
        <DirectionChip incoming={incoming} pending={pending} size="sm" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="truncate font-ui text-[13px] text-text">
            {incoming ? "Received" : "Sent"}
          </span>
          <span className="truncate text-[11px] text-muted">
            {tx.status.state === "confirmed" && tx.status.timestamp ? (
              <span className="tabular">{formatTimestamp(tx.status.timestamp)}</span>
            ) : (
              <>
                <span aria-hidden className="font-ui font-medium text-pending">
                  Pending
                </span>
                {/* No date to tell it from another by: its own name does,
                    for whoever cannot take in the list at a glance. */}
                <span className="sr-only">{truncateMiddle(tx.txid, 8, 8)}</span>
              </>
            )}
          </span>
        </span>
        <ListAmount sats={tx.net_sats} pending={pending} />
        <ChevronRight
          size={14}
          strokeWidth={1.5}
          aria-hidden
          className="shrink-0 text-muted opacity-60 transition-opacity group-hover:opacity-100"
        />
      </button>
    </li>
  );
}
