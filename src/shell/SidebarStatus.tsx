import { clsx } from "clsx";
import {
  LoaderCircle,
  type LucideIcon,
  Shield,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
} from "lucide-react";
import { useId } from "react";
import { useFiatValue } from "../components/Amount";
import { MASKED, UNKNOWN, formatAmount } from "../lib/format";
import type { Network, TorActivity, TotalBalance } from "../lib/ipc";
import { torLine } from "../lib/torLine";
import { useTorActivity, useTotalBalance } from "../state/queries";
import { useUi } from "../state/store";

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
          collapsed ? "h-10 justify-center" : "gap-2.5 px-3 py-2",
        )}
      >
        {/* As wide as the icons of the rows below, so the labels line up. */}
        <span className="inline-flex size-5 shrink-0 items-center justify-center">
          <TorMark activity={activity} />
        </span>
        {!collapsed && <span className="truncate">{label}</span>}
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
}: {
  network: Network;
  walletCount: number;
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
    <div data-all-wallets className="selectable flex flex-col px-6 pb-3">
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
