import { clsx } from "clsx";
import {
  LoaderCircle,
  type LucideIcon,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
} from "lucide-react";
import { type ReactNode, useId, useRef } from "react";
import { useFiatValue } from "../components/Amount";
import { MASKED, UNKNOWN, formatAmount } from "../lib/format";
import type { Network, TorActivity, TotalBalance } from "../lib/ipc";
import { useExit } from "../lib/motion";
import { torLine } from "../lib/torLine";
import { useTorActivity, useTotalBalance } from "../state/queries";
import { useUi } from "../state/store";

/** A row of the rail, folded or not: its icon stands on the axis of the
    folded rail, so nothing moves sideways when the rail folds. The
    height gives a little in a short window, so every row stays in it. */
export const RAIL_ROW =
  "h-9 shrink-0 gap-2.5 overflow-hidden px-3 tall:h-10 short:h-8 shortest:h-7";

/** The rail folds in two moments: its words fade where they stand, then
    it narrows and what it rearranges glides along with its width.
    `folded` is that second moment. Unfolding is the same way back: the
    width first, the words once they have their room.

    `place` goes on what shows on one side only, or not at the same place
    on both: it fades out with the words and back in once the rail has
    settled. Nothing at launch, when nothing folds. */
export function useFold(collapsed: boolean): { folded: boolean; place: string | undefined } {
  const { mounted, leaving } = useExit(!collapsed, "fast");
  const folded = !mounted;
  const seen = useRef({ folded, open: mounted });
  if (folded) seen.current.folded = true;
  else seen.current.open = true;
  const place = leaving
    ? "opacity-0 transition-opacity duration-fast"
    : folded
      ? seen.current.open && "animate-fold"
      : seen.current.folded && "animate-unfold";
  return { folded, place: place || undefined };
}

/** What glides with the width of the rail. */
export const RAIL_GLIDE = "motion-safe:duration-base";

/** What stands under a row and has no place in the folded rail: it
    closes as the rail narrows, so nothing below it jumps. */
export function RailFold({ folded, children }: { folded: boolean; children: ReactNode }) {
  return (
    <span
      className={clsx(
        "grid w-full motion-safe:transition-[grid-template-rows]",
        RAIL_GLIDE,
        folded ? "grid-rows-[0fr]" : "grid-rows-[1fr]",
      )}
    >
      <span className="block min-h-0 overflow-hidden">{children}</span>
    </span>
  );
}

/** What the folded rail has no room for: the words of a row, the name of
    the app, the wallet on screen. As the rail folds they fade where they
    stand, then go; the row's own name still says them. */
export function RailLabel({
  collapsed,
  className,
  children,
}: {
  collapsed: boolean;
  className?: string;
  children: ReactNode;
}) {
  const { folded, place } = useFold(collapsed);
  if (folded) return null;
  return (
    <span
      aria-hidden={collapsed || undefined}
      className={clsx("min-w-0 truncate", place, className)}
    >
      {children}
    </span>
  );
}

/** The mark before the label, one shape per state as on Android: the
    shield checked while Tor carries the connections, struck through
    when it carries none, bare while it waits for a sync, marked when it
    failed, the turning loader while it connects. Amber, not red, for
    the failure: red is the chain's. */
const TOR_MARKS: Record<
  TorActivity["state"],
  { icon: LucideIcon; tone: string }
> = {
  on: { icon: ShieldCheck, tone: "text-confirmed" },
  off: { icon: ShieldOff, tone: "" },
  standby: { icon: Shield, tone: "" },
  connecting: {
    icon: LoaderCircle,
    tone: "text-pending motion-safe:animate-spin",
  },
  failed: { icon: ShieldAlert, tone: "text-pending" },
};

function TorMark({ activity }: { activity: TorActivity }) {
  const { icon: Icon, tone } = TOR_MARKS[activity.state];
  return (
    <Icon
      size={20}
      strokeWidth={1.5}
      aria-hidden
      data-tor-mark={activity.state}
      className={clsx("shrink-0", tone)}
    />
  );
}

/** Whether the connections go through Tor right now, read from the
    core's transport, never from the settings. Opens the Tor card, in
    Settings › Network. Nothing until the first answer: a guess would
    be the one thing this row must never show. */
export function TorRow({ collapsed }: { collapsed: boolean }) {
  const activity = useTorActivity().data;
  const openSettings = useUi((state) => state.openSettings);
  const detailId = useId();
  if (!activity) return null;
  const { label, detail } = torLine(activity);
  return (
    <>
      <button
        type="button"
        data-tor={activity.state}
        onClick={() => openSettings("network")}
        title={collapsed ? `${label}. ${detail}` : detail}
        aria-label={collapsed ? label : undefined}
        aria-describedby={detailId}
        className={clsx(
          "flex w-full cursor-pointer items-center rounded-md text-left font-ui text-sm font-medium",
          "transition-colors hover:bg-sunken/60 hover:text-text",
          activity.state === "failed" ? "text-pending" : "text-muted",
          RAIL_ROW,
        )}
      >
        {/* As wide as the icons of the rows below, so the labels line up. */}
        <span className="inline-flex size-5 shrink-0 items-center justify-center">
          <TorMark activity={activity} />
        </span>
        <RailLabel collapsed={collapsed}>{label}</RailLabel>
      </button>
      {/* Beside the button, not in it: in it, the sentence would join
        the button's name. */}
      <span id={detailId} className="sr-only">
        {detail}
      </span>
    </>
  );
}

/** What every wallet of the network holds together, each coin once,
    above the actions of the rail. Unfolded only: folded, the rail has
    no room for a figure, and the Overview keeps the wallet's own. */
export function AllWallets({
  network,
  walletCount,
  className,
}: {
  network: Network;
  walletCount: number;
  className?: string;
}) {
  const query = useTotalBalance(network, walletCount > 0);
  const total = query.data;
  const { masked, fiatEnabled } = useUi();
  // No wallet, or a total the core could not give: nothing, as on
  // Android, rather than a sum it does not vouch for.
  if (walletCount === 0 || (query.isError && total === undefined)) return null;
  // Nothing read yet, or no wallet synced: the zero of the vault is no
  // answer, and the line shows the dash instead; a hidden amount stays
  // hidden either way.
  const known = total !== undefined && total.unsynced < total.wallets;
  return (
    <div
      data-all-wallets
      className={clsx(
        "selectable flex shrink-0 flex-col whitespace-nowrap px-[22px] pb-3 short:pb-2",
        className,
      )}
    >
      <span className="font-ui text-xs text-muted">All wallets</span>
      {known ? (
        <AllWalletsFigure total={total} />
      ) : (
        <>
          <Figure text={masked ? MASKED : UNKNOWN} />
          {/* The room of the fiat line, so the rail does not move when
            the figure lands. */}
          {fiatEnabled && !masked && (
            <span aria-hidden className="invisible text-xs">
              &nbsp;
            </span>
          )}
        </>
      )}
    </div>
  );
}

function AllWalletsFigure({ total }: { total: TotalBalance }) {
  const { masked, unit } = useUi();
  // Asked only once a figure is on screen: a fiat value marks its
  // source for the credit of the page.
  const fiat = useFiatValue(total.total_sats);
  const behind = total.unsynced;
  return (
    <>
      <Figure text={masked ? MASKED : formatAmount(total.total_sats, unit)} />
      {fiat && <span className="tabular text-xs text-muted">{fiat}</span>}
      {behind > 0 && (
        <span className="font-ui text-xs text-muted">
          {behind === 1
            ? "1 wallet not synced yet"
            : `${behind} wallets not synced yet`}
        </span>
      )}
    </>
  );
}

function Figure({ text }: { text: string }) {
  return (
    <span className="tabular truncate text-[13px] font-medium text-text">
      {text}
    </span>
  );
}
