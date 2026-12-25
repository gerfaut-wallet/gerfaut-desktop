import {
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Maximize2,
  Plus,
  RotateCcw,
  SkipForward,
} from "lucide-react";
import { groupThousands } from "../lib/format";
import { useSwap } from "../lib/motion";
import { clsx } from "clsx";
import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { renderSVG } from "uqr";
import { AddressChip } from "../components/AddressChip";
import { StackedAmount } from "../components/Amount";
import { Button } from "../components/Button";
import { GroupedAddress } from "../components/GroupedAddress";
import { Modal } from "../components/Modal";
import { Notice } from "../components/Notice";
import { PageHeader } from "../components/PageHeader";
import { ReusedMark } from "../components/ReusedMark";
import type { AddressEntry, AddressReuse, AddressRow } from "../lib/ipc";
import {
  useAddressList,
  useRevealReceiveAddress,
  useReceiveAddresses,
  useSnapshot,
} from "../state/queries";
import { useClipboard } from "../state/clipboard";
import { useUi } from "../state/store";
import { Switch } from "@/components/ui/switch";

/** Rows each keychain shows before "Show all". */
const FOLDED_ROWS = 5;

/** The most addresses the core lists per keychain, the first ones. */
const LISTED_CAP = 200;

/** How many upcoming addresses the core hands out past the next unused
    one, at most. It skips the ones a payment already reached, so the
    200th is often further than 200 indexes away. */
const MAX_LOOKAHEAD = 200;

/** How many unused addresses come right before the one at `position`,
    back to the last used one. The core leaves out an address a payment
    already reached, so a jump between two indexes is a used address,
    and the count starts again after it. Everything before the next
    unused address is used. */
export function unusedBefore(entries: AddressEntry[], position: number): number {
  let start = entries[0].index;
  for (let k = 1; k <= position; k += 1) {
    if (entries[k].index !== entries[k - 1].index + 1) start = entries[k].index;
  }
  return entries[position].index - start;
}

/** Which addresses the cards list. */
type Listed = "all" | "unused" | "reused";

/** Receive page: the next unused address first (QR, the address in
    full, copy, skip), then the audit of every revealed address, one
    card per keychain, folded to a few rows. Single-address wallets
    show their one address and its one row. */
export function ReceiveView({ walletId }: { walletId: string }) {
  const snapshot = useSnapshot(walletId);
  // Skipping looks further down the derivation path. Each address the
  // page shows is kept revealed: shown, it counts as handed out, a sync
  // watches it, and "New address" never offers it again.
  const [offset, setOffset] = useState(0);
  // "New address": idle, looking through the upcoming addresses for one
  // never shown, or found none within reach.
  const [seek, setSeek] = useState<"idle" | "seeking" | "none">("idle");
  const { mutate: keepRevealed } = useRevealReceiveAddress();
  // Asked of the core once per wallet and index; a failure is asked
  // again the next time the address shows.
  const revealAsked = useRef(new Set<string>());
  // The address on screen, by wallet and index, and whether it was
  // shown before it got there: revealed by an earlier visit or a sync,
  // or seen earlier in this visit. Read once, on arrival: the page
  // reveals the address it shows, and that must not count. `shown`
  // holds every address of this visit: "New address" passes them over
  // before the core has kept them revealed, and even if it failed to.
  const [visit, setVisit] = useState<{
    shown: ReadonlySet<string>;
    onScreen: string | null;
    shownBefore: boolean;
  }>({ shown: new Set(), onScreen: null, shownBefore: false });
  // When the page found none within reach: the wallet as it read then.
  // A sync that moved the chain since may have freed new ones.
  const noneSince = useRef(0);
  // One more than the one shown, so the page knows whether there is a
  // next one before "Next address" is pressed; as far as the core goes
  // while it looks for an address never shown.
  const addresses = useReceiveAddresses(
    walletId,
    seek === "seeking" ? MAX_LOOKAHEAD : Math.min(offset + 1, MAX_LOOKAHEAD),
  );
  const list = useAddressList(walletId);
  const { copy: copyText, copied } = useClipboard();
  const copySwap = useSwap(copied);
  const [qrOpen, setQrOpen] = useState(false);

  const entries = addresses.data ?? [];
  // The list the core answered, not the one kept on screen while it
  // was asked: only that one says where the upcoming addresses end.
  const settled = addresses.data !== undefined && !addresses.isPlaceholderData;
  const position = Math.min(offset, entries.length - 1);
  const entry = entries[position];
  const hasNext = settled ? entries.length > offset + 1 : offset < MAX_LOOKAHEAD;

  // A sync that found a payment shortens the list under the page: the
  // peek comes back to the last address still offered.
  useEffect(() => {
    if (settled && entries.length > 0 && offset > entries.length - 1) {
      setOffset(entries.length - 1);
    }
  }, [settled, entries.length, offset]);

  // An address arrives on screen: whether it was shown before is read
  // now, from the list that brought it, before the page reveals it.
  const onScreen = entry ? `${walletId}:${entry.index}` : null;
  if (entry && onScreen !== visit.onScreen) {
    setVisit({
      shown: new Set(visit.shown).add(onScreen!),
      onScreen,
      shownBefore: entry.revealed || visit.shown.has(onScreen!),
    });
  }

  // On screen: kept revealed. A single address has nothing to reveal
  // and says it was always given.
  useEffect(() => {
    if (!entry) return;
    const key = `${walletId}:${entry.index}`;
    if (entry.revealed || revealAsked.current.has(key)) return;
    revealAsked.current.add(key);
    keepRevealed(
      { id: walletId, index: entry.index },
      { onError: () => revealAsked.current.delete(key) },
    );
  }, [entry, walletId, keepRevealed]);

  // The long list is in, the one asked after the press and not one
  // cached before it: the first address past this one never shown.
  // None within reach: the page stays, and says so.
  const current = settled && !addresses.isFetching;
  const chainRead = snapshot.dataUpdatedAt;
  useEffect(() => {
    if (seek !== "seeking" || !current) return;
    const fresh = entries.findIndex(
      (candidate, at) =>
        at > position &&
        !candidate.revealed &&
        !visit.shown.has(`${walletId}:${candidate.index}`),
    );
    if (fresh < 0) {
      noneSince.current = chainRead;
      setSeek("none");
      return;
    }
    setSeek("idle");
    setOffset(fresh);
  }, [seek, current, entries, position, walletId, chainRead, visit.shown]);

  // A sync read the wallet again since none was found: a payment may
  // have freed addresses within reach, so "New address" comes back.
  useEffect(() => {
    if (seek === "none" && chainRead !== noneSince.current) setSeek("idle");
  }, [seek, chainRead]);

  const moveTo = (next: number) => {
    setSeek("idle");
    setOffset(next);
  };
  const singleAddress = snapshot.data?.meta.kind.type === "single_address";
  const unusedOnly = useUi((state) => state.receiveUnusedOnly);
  const setUnusedOnly = useUi((state) => state.setReceiveUnusedOnly);
  // The reused addresses alone, for this visit: a look, not a setting.
  // Nothing left to show, after a sync, and the list is back for good.
  const [askedReused, setAskedReused] = useState(false);
  const reuse = list.data?.reuse;
  const reused = reuse?.kind === "addresses" && reuse.count > 0 ? reuse : null;
  const showReused = askedReused && reused !== null;
  if (askedReused && list.data && !reused) setAskedReused(false);
  // Not before the wallet is read: a watched address is never filtered.
  const listed: Listed = showReused
    ? "reused"
    : unusedOnly && snapshot.data !== undefined && !singleAddress
      ? "unused"
      : "all";
  // A watched address, or a descriptor with no wildcard, has one address
  // to give, always the one shown before: nothing to warn about.
  const oneAddress = singleAddress || (settled && entries.length === 1);
  const shownBefore = !oneAddress && visit.onScreen === onScreen && visit.shownBefore;
  // Nothing was read from the chain yet: an address the wallet has only
  // derived is not one it knows to be unused.
  const neverSynced = snapshot.data !== undefined && snapshot.data.meta.last_sync === null;
  const gapLimit = snapshot.data?.meta.gap_limit ?? 20;
  const gap = entry ? unusedBefore(entries, position) : 0;
  // The address and the audit list each fade in where their loading
  // line stood.
  const arriveEntry = useSwap(entry ? "read" : addresses.isError ? "failed" : "loading");
  const arriveList = useSwap(list.data ? "read" : list.isError ? "failed" : "loading");

  const copy = async () => {
    if (entry) await copyText(entry.address);
  };

  return (
    <div className="pb-8">
      <PageHeader
        title="Receive"
        aside={
          // A watched address has one row: nothing to filter. Waits for
          // the wallet, so the switch never shows only to go.
          snapshot.data &&
          !singleAddress && (
            // Off while the reused ones are shown: the two never list
            // together, and turning it on leaves them.
            <UnusedOnlySwitch
              checked={unusedOnly && !showReused}
              onChange={(on) => {
                setAskedReused(false);
                setUnusedOnly(on);
              }}
            />
          )
        }
      />

      {addresses.isPending && (
        <p className="font-ui text-sm text-muted">Deriving address…</p>
      )}
      {addresses.isError && (
        <p className={`font-ui text-sm text-muted ${arriveEntry}`}>
          The receive address could not be derived.
        </p>
      )}

      <div className="flex flex-col gap-4">
        {entry && (
          <>
            <div className={`rounded-lg border border-border bg-surface p-6 ${arriveEntry}`}>
              <div className="flex flex-col items-center gap-5 sm:flex-row sm:items-stretch sm:gap-6">
                {/* A QR code stays dark-on-light in every theme: scanners
                    expect it, and inverting hurts contrast for cameras.
                    Small here, full size on click. */}
                <button
                  type="button"
                  onClick={() => setQrOpen(true)}
                  aria-label="Enlarge the address QR code"
                  className="group relative shrink-0 cursor-zoom-in self-center rounded-lg border border-border bg-white p-2.5 transition-shadow hover:shadow-[0_0_0_2px_var(--color-primary)] focus-visible:outline-none focus-visible:shadow-[0_0_0_2px_var(--color-primary)]"
                >
                  <div
                    aria-hidden
                    className="w-[132px] [&_svg]:block [&_svg]:h-full [&_svg]:w-full"
                    dangerouslySetInnerHTML={{
                      __html: renderSVG(entry.address, { border: 0, blackColor: "#0d1317" }),
                    }}
                  />
                  <span
                    aria-hidden
                    className="absolute bottom-1.5 right-1.5 inline-flex size-6 items-center justify-center rounded-md bg-white/90 text-[#0d1317] opacity-0 shadow-[0_1px_2px_rgba(13,19,23,0.25)] transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
                  >
                    <Maximize2 size={14} strokeWidth={1.75} />
                  </span>
                </button>

                <div className="flex min-w-0 flex-1 flex-col justify-center gap-3">
                  <div>
                    <p className="mb-1.5 font-ui text-xs font-medium uppercase tracking-[0.04em] text-muted">
                      {singleAddress
                        ? "Watched address"
                        : neverSynced
                          ? `Address · index ${entry.index}`
                          : position === 0
                          ? `Next unused address · index ${entry.index}`
                          : `Unused address · index ${entry.index}`}
                    </p>
                    <p className="selectable text-balance rounded-sm bg-sunken p-3.5 font-data text-[15px] leading-relaxed text-text">
                      <GroupedAddress address={entry.address} />
                    </p>
                    {entry.derivation && (
                      <p className="mt-1.5 flex items-baseline gap-2 px-0.5">
                        <span className="font-ui text-[11px] font-medium uppercase tracking-[0.04em] text-muted">
                          Derivation path
                        </span>
                        <span className="selectable font-data text-[12px] text-text">
                          {entry.derivation}
                        </span>
                      </p>
                    )}
                  </div>

                  {/* Still the first address nobody paid, so still the one
                      offered: whoever was shown it may have kept it. Shown
                      here, or revealed by a sync because an address after
                      it was paid, in which case another wallet likely
                      showed it: "may". The choice is the user's, so
                      amber, and no block. */}
                  {neverSynced && !singleAddress ? (
                    <Notice tone="info">
                      This wallet has not synced yet, so this address may already have been
                      used. Sync before you share it.
                    </Notice>
                  ) : shownBefore && (
                    <Notice tone="info">
                      This address may have been shown before. Make sure it was not already
                      used or given to someone.
                    </Notice>
                  )}

                  {/* A convention other software follows, not a risk to
                      funds or privacy: amber, and the info glyph. */}
                  {!singleAddress && gap >= gapLimit && (
                    <Notice tone="info">
                      {gap} unused addresses come before this one, beyond the gap
                      limit of {gapLimit}: other wallet software may not detect funds
                      received here.
                    </Notice>
                  )}

                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="primary" onClick={() => void copy()}>
                      {copied ? (
                        <Check size={16} strokeWidth={1.5} aria-hidden className={copySwap} />
                      ) : (
                        <Copy size={16} strokeWidth={1.5} aria-hidden className={copySwap} />
                      )}
                      <span key={String(copied)} className={copySwap}>
                        {copied ? "Copied" : "Copy address"}
                      </span>
                    </Button>
                    {!singleAddress && (
                      <>
                        <Button
                          variant="secondary"
                          disabled={!hasNext}
                          onClick={() => moveTo(position + 1)}
                          icon={SkipForward}
                        >
                          Next address
                        </Button>
                        {/* With the note: the way to an address nobody
                            was shown, for whoever would rather not use
                            this one. Not where the page can go no
                            further. */}
                        {shownBefore && hasNext && seek !== "none" && (
                          <Button
                            variant="secondary"
                            busy={seek === "seeking"}
                            onClick={() => setSeek("seeking")}
                            icon={Plus}
                          >
                            New address
                          </Button>
                        )}
                        {offset > 0 && (
                          <Button variant="secondary" onClick={() => moveTo(0)} icon={RotateCcw}>
                            First unused
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                  {seek === "none" && (
                    <p role="status" className="font-ui text-xs text-muted">
                      Every address within {MAX_LOOKAHEAD} of the first unused one was shown
                      before. Use one of them, or wait for a payment to free the next ones.
                    </p>
                  )}
                  {/* Why "Next address" stopped: a hint, since nothing is
                      at stake. */}
                  {!singleAddress && settled && !hasNext && (
                    <p className="font-ui text-xs text-muted">
                      {entries.length === 1
                        ? "This descriptor has one address and no other to skip to."
                        : `Gerfaut looks ${MAX_LOOKAHEAD} unused addresses ahead and no further.`}
                    </p>
                  )}
                </div>
              </div>
            </div>

            <Notice tone="alert">
              <span className="font-medium">
                Verify this address on your signing device before sharing it.
              </span>
              <span className="mt-0.5 block text-xs text-muted">
                Gerfaut only watches: it never holds the private keys behind it.
              </span>
            </Notice>

            <Modal open={qrOpen} onClose={() => setQrOpen(false)} title="Address QR code" centered>
              <div className="flex flex-col items-center gap-4">
                <div
                  role="img"
                  aria-label="Address QR code"
                  // Four modules of white or more around the code of any
                  // address: what a scanner needs to find its edges.
                  className="w-[360px] max-w-full rounded-lg border border-border bg-white p-12 [&_svg]:block [&_svg]:h-full [&_svg]:w-full"
                  dangerouslySetInnerHTML={{
                    __html: renderSVG(entry.address, { border: 0, blackColor: "#0d1317" }),
                  }}
                />
                <p className="selectable text-center font-data text-[13px] text-text">
                  <GroupedAddress address={entry.address} />
                </p>
              </div>
            </Modal>
          </>
        )}

        {/* The audit of what was revealed so far, per keychain. */}
        {list.isPending && (
          <p className="font-ui text-sm text-muted">Loading addresses…</p>
        )}
        {list.isError && (
          <p className={`font-ui text-sm text-muted ${arriveList}`}>The addresses could not be loaded.</p>
        )}
        {list.data && (
          <>
            {reused && (
              <ReusedNote
                className={arriveList}
                count={reused.count}
                shown={showReused}
                onShow={setAskedReused}
              />
            )}
            <AddressCard
              className={arriveList}
              title={singleAddress ? "Watched address" : "External"}
              hint={singleAddress ? undefined : "Receive addresses, in derivation order."}
              rows={showReused ? reused.external : list.data.external}
              listed={listed}
              capped={list.data.truncated && list.data.external.length >= LISTED_CAP}
            />
            {!singleAddress && (
              <AddressCard
                className={arriveList}
                title="Change"
                hint="Internal addresses used by outgoing transactions."
                rows={showReused ? reused.internal : list.data.internal}
                listed={listed}
                capped={list.data.truncated && list.data.internal.length >= LISTED_CAP}
                empty="No change addresses revealed yet."
              />
            )}
            {(showReused ? reused.truncated : list.data.truncated) && (
              <p className="font-ui text-xs text-muted">
                {showReused
                  ? `Only the first ${LISTED_CAP} reused addresses of each keychain are listed.`
                  : `Long keychains are capped: only the first ${LISTED_CAP} addresses of each are listed.`}
              </p>
            )}
            {reuse?.kind === "one_address" && reuse.payments > 1 && (
              <p className="font-ui text-xs text-muted">{oneAddressWords(reuse)}</p>
            )}
          </>
        )}
      </div>
    </div>
  );
}

/** The one line a wallet with a single address gets: it is used for
    every payment by nature, so nothing is marked. The count stops at the
    history loaded, and says so. */
function oneAddressWords({
  payments,
  partial,
}: Extract<AddressReuse, { kind: "one_address" }>): string {
  const paid = groupThousands(String(payments));
  return partial
    ? `Of the transactions loaded so far, ${paid} paid this address, and anyone who knows it can link them together.`
    : `${paid} transactions paid this address, and anyone who knows it can link them together.`;
}

/** The addresses more than one transaction paid: how many there are,
    what it changes, what to do, and the way to list them alone. Grey: it
    already happened, and no coin is at risk. */
function ReusedNote({
  count,
  shown,
  onShow,
  className,
}: {
  count: number;
  shown: boolean;
  onShow: (shown: boolean) => void;
  className?: string;
}) {
  return (
    <Notice
      tone="neutral"
      className={className}
      action={
        <Button variant="secondary" size="sm" onTint onClick={() => onShow(!shown)}>
          {shown ? "Back to the list" : count === 1 ? "Show it" : "Show them"}
        </Button>
      }
    >
      <span className="tabular font-medium text-text">
        {count === 1
          ? "1 address was used for more than one payment."
          : `${groupThousands(String(count))} addresses were used for more than one payment.`}
      </span>
      <span className="mt-0.5 block text-pretty">
        Anyone who knows such an address can link its payments together. Your bitcoin is not at
        risk, and anyone can pay an old address without asking you. Give a new address each time
        to keep the next payments apart.
      </span>
    </Notice>
  );
}

/** One keychain: its rows folded to a handful, with a count and a
    control to see them all. Its own card, never merged with the other
    keychain's. */
function AddressCard({
  title,
  hint,
  rows,
  empty,
  className,
  listed: filter,
  capped = false,
}: {
  title: string;
  hint?: string;
  rows: AddressRow[];
  empty?: string;
  className?: string;
  /** `unused` lists only the rows never seen on chain; the count
      beside the title still tells all of them, so what is left out
      shows. `reused` says `rows` are the reused ones already. */
  listed: Listed;
  /** Only the first addresses of the keychain came: one used up to
      the cap says nothing of those past it. */
  capped?: boolean;
}) {
  const [expanded, setExpanded] = useState(false);
  const listed = filter === "unused" ? rows.filter((row) => !row.used) : rows;
  const shown = expanded ? listed : listed.slice(0, FOLDED_ROWS);
  const hidden = listed.length - shown.length;
  const used = rows.filter((row) => row.used).length;

  return (
    <section
      aria-label={title}
      className={`overflow-clip rounded-lg border border-border bg-surface ${className ?? ""}`}
    >
      <div className="flex items-baseline justify-between gap-3 px-3 pb-1 pt-3">
        <h2 className="flex items-baseline gap-2 font-ui text-sm font-semibold text-text">
          {title}
          {rows.length > 0 && (
            <span className="tabular rounded-full bg-sunken px-2 py-0.5 font-ui text-[11px] font-medium text-muted">
              {rows.length}
              {filter === "reused" ? " reused" : used > 0 && ` · ${used} used`}
            </span>
          )}
        </h2>
        {hint && <p className="font-ui text-xs text-muted">{hint}</p>}
      </div>
      {listed.length === 0 ? (
        <p className="px-3 pb-4 pt-1 font-ui text-sm text-muted">
          {rows.length === 0
            ? filter === "reused"
              ? "No address in this list was reused."
              : (empty ?? "Nothing here yet.")
            : capped
              ? `The first ${LISTED_CAP} addresses have all been used.`
              : "Every address in this list has been used."}
        </p>
      ) : (
        <>
          {/* Fixed columns: the address takes what the three others
              leave, and its chip cuts itself to that room. */}
          <table className="w-full table-fixed border-separate border-spacing-0">
            <thead>
              <tr className="text-left [&>th]:border-y [&>th]:border-border/60 [&>th]:bg-strip">
                <Th className="w-16">Index</Th>
                <Th>Address</Th>
                <Th className="w-24">Status</Th>
                <Th className="w-52 text-right">Balance</Th>
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => (
                <tr
                  key={row.index}
                  className={clsx(
                    "transition-colors hover:bg-sunken/60 [&>td]:border-b [&>td]:border-border/60",
                    // The last row's rule parts it from the control under
                    // it; with none, the card's own edge is enough.
                    listed.length <= FOLDED_ROWS && "last:[&>td]:border-b-0",
                  )}
                >
                  <td className="tabular px-3 py-2 text-[13px] text-muted">{row.index}</td>
                  <td className="px-3 py-2">
                    <span className="flex items-center gap-2">
                      <span className="flex min-w-0">
                        <AddressChip value={row.address} tail={10} fit />
                      </span>
                      {row.reused && <ReusedMark />}
                    </span>
                  </td>
                  <td className="px-3 py-2">
                    <StatusChip used={row.used} />
                  </td>
                  <td className="px-3 py-2 text-right">
                    {row.balance_sats > 0 ? (
                      <StackedAmount sats={row.balance_sats} />
                    ) : (
                      <span className="font-ui text-[13px] text-muted">—</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {listed.length > FOLDED_ROWS && (
            <button
              type="button"
              onClick={() => setExpanded(!expanded)}
              aria-expanded={expanded}
              className="flex w-full cursor-pointer items-center justify-center gap-1.5 px-4 py-2.5 font-ui text-xs font-medium text-muted transition-colors hover:bg-sunken/60 hover:text-text"
            >
              {expanded ? (
                <>
                  <ChevronUp size={14} strokeWidth={1.75} aria-hidden />
                  Show less
                </>
              ) : (
                <>
                  <ChevronDown size={14} strokeWidth={1.75} aria-hidden />
                  Show all {listed.length}
                  <span className="font-normal">({hidden} more)</span>
                </>
              )}
            </button>
          )}
        </>
      )}
    </section>
  );
}

/** "Unused addresses only", beside the page's title: a switch, since
    it takes effect at once, named by its label, which takes the click
    too. Kept for every wallet and every launch. */
function UnusedOnlySwitch({
  checked,
  onChange,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="flex shrink-0 items-center gap-2.5 pb-1.5">
      <label htmlFor={id} className="cursor-pointer font-ui text-sm font-medium text-text">
        Unused addresses only
      </label>
      <Switch id={id} checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

/** Whether an address has ever appeared on chain. Both states are read
    side by side down one column, so both are pills: Alerte for an
    address that must not be handed out again, Glacier for one still
    untouched. */
function StatusChip({ used }: { used: boolean }) {
  return (
    <span
      className={`inline-flex rounded-full border px-2 py-0.5 font-ui text-[11px] font-medium ${
        used
          ? "border-alert/25 bg-alert-surface text-alert dark:bg-alert/10"
          : "border-primary/25 bg-primary/10 text-primary dark:bg-primary/10"
      }`}
    >
      {used ? "Used" : "Fresh"}
    </span>
  );
}

function Th({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <th
      className={`px-3 py-2 font-ui text-xs font-medium uppercase tracking-[0.04em] text-muted ${className ?? ""}`}
    >
      {children}
    </th>
  );
}
