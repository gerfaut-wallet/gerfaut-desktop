import { clsx } from "clsx";
import {
  ArrowLeftRight,
  Check,
  FileDown,
  ChevronsUpDown,
  Coins,
  Eye,
  EyeOff,
  GripVertical,
  House,
  Lock,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  QrCode,
  Radio,
  RefreshCw,
  Route,
  Settings,
} from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { DropLine, useDragReorder } from "../components/DragReorder";
import { FullNameTooltip } from "../components/FullNameTooltip";
import { SyncGlyph } from "../components/SyncIndicator";
import { TimelockGlyph, TimelockMark } from "../components/TimelockBadge";
import { MASKED, NETWORK_LABEL, UNKNOWN, formatAmount, relativeTime } from "../lib/format";
import type { Network, SyncStamp, TimelockAlert, WalletMeta } from "../lib/ipc";
import { freshnessOf, isFirstSync, leastFresh } from "../lib/syncState";
import type { Freshness } from "../lib/syncState";
import { alertWords, staleWords, standingWords } from "../lib/timelocks";
import { walletGlyph } from "../lib/walletIcons";
import { useNow } from "../state/clock";
import type { CanvasView } from "../state/store";
import { useUi } from "../state/store";
import { useTimelockAlerts } from "../state/timelocks";
import { raisedFirst, useWalletOrder } from "../state/walletOrder";
import { useWalletSyncOf } from "../state/walletSync";
import { useExit } from "../lib/motion";
import { SpinIcon } from "../components/SpinIcon";
import mark from "../assets/gerfaut-mark-accent-dark.svg";
import {
  AllWallets,
  RAIL_GLIDE,
  RAIL_ROW,
  RailFold,
  RailLabel,
  TorRow,
  useFold,
} from "./SidebarStatus";

/** The wallet pages of the sidebar: one word, one icon, every wallet. */
const PAGES: { view: CanvasView; label: string; icon: ReactNode }[] = [
  { view: "home", label: "Overview", icon: <House size={20} strokeWidth={1.5} aria-hidden /> },
  {
    view: "transactions",
    label: "Transactions",
    icon: <ArrowLeftRight size={20} strokeWidth={1.5} aria-hidden />,
  },
  { view: "utxos", label: "UTXOs", icon: <Coins size={20} strokeWidth={1.5} aria-hidden /> },
  { view: "policy", label: "Policy", icon: <Route size={20} strokeWidth={1.5} aria-hidden /> },
  { view: "receive", label: "Receive", icon: <QrCode size={20} strokeWidth={1.5} aria-hidden /> },
  {
    view: "broadcast",
    label: "Broadcast",
    icon: <Radio size={20} strokeWidth={1.5} aria-hidden />,
  },
  {
    view: "export",
    label: "Export",
    icon: <FileDown size={20} strokeWidth={1.5} aria-hidden />,
  },
];

/** The dark sidebar: brand, wallet switcher, pages, global actions.
    It sits directly on the shell base and can collapse to an icon
    rail; the canvas floats beside it. */
export function Sidebar({
  wallets,
  activeWalletId,
  network,
  syncing,
  walletsReading,
  onSyncAll,
  onLock,
}: {
  wallets: WalletMeta[];
  /** Effective selection, derived by the app (fallback included). */
  activeWalletId: string | null;
  network: Network;
  syncing: boolean;
  /** The list of wallets is being read again: its dates may be from
      before the sync that just ended. */
  walletsReading: boolean;
  onSyncAll: () => void;
  /** Locks the app now; absent when no lock is set. */
  onLock?: () => void;
}) {
  const { view, setView, sidebarCollapsed, toggleSidebar, masked, toggleMasked } = useUi();
  const collapsed = sidebarCollapsed;
  const hasWallets = wallets.length > 0;
  const syncOf = useWalletSyncOf();
  const now = useNow();
  const syncLabel = syncing ? "Syncing…" : "Sync all";
  const syncLineId = useId();
  // One line dates every wallet of the network, from any page: the
  // least fresh of them, since it speaks for all. None without a wallet.
  const fresh = hasWallets
    ? freshnessOf(
        {
          stamp: leastFresh(wallets.map((wallet) => wallet.last_sync)),
          phase: syncing
            ? "syncing"
            : wallets.some((wallet) => syncOf(wallet.id).state === "failed")
              ? "failed"
              : "idle",
          settled: !walletsReading,
        },
        now,
      )
    : null;
  const lines = fresh ? syncLineOf(fresh, now) : [];
  const { folded, place } = useFold(collapsed);

  const collapseButton = (
    <button
      type="button"
      onClick={toggleSidebar}
      aria-expanded={!collapsed}
      title={collapsed ? "Expand sidebar" : "Collapse sidebar"}
      aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
      className={clsx(
        "absolute inline-flex size-9 cursor-pointer items-center justify-center rounded-md text-muted transition-colors hover:bg-sunken/60 hover:text-text",
        folded ? "left-3.5 top-[50px] short:top-9" : "right-2.5 top-4 short:top-2",
        place,
      )}
    >
      {folded ? (
        <PanelLeftOpen size={20} strokeWidth={1.5} aria-hidden />
      ) : (
        <PanelLeftClose size={20} strokeWidth={1.5} aria-hidden />
      )}
    </button>
  );

  return (
    <nav
      aria-label="Navigation"
      className={clsx(
        "shell-rail flex h-full shrink-0 flex-col text-text",
        "motion-safe:transition-[width]",
        RAIL_GLIDE,
        folded ? "w-16" : "w-[248px]",
      )}
    >
      {/* The mark stands on the axis the page icons share, and stays
          there as the rail folds: only the button goes under it. */}
      <div
        className={clsx(
          "relative shrink-0 motion-safe:transition-[height]",
          RAIL_GLIDE,
          folded ? "h-[86px] short:h-[72px]" : "h-[68px] short:h-[52px]",
        )}
      >
        <img
          src={mark}
          alt=""
          aria-hidden
          className="absolute left-5 top-[22px] h-6 w-6 short:top-3.5"
        />
        <RailLabel
          collapsed={collapsed}
          className="absolute left-[54px] right-12 top-[22px] font-display text-[15px] font-bold leading-6 tracking-wide text-text short:top-3.5"
        >
          GERFAUT
        </RailLabel>
        {collapseButton}
      </div>

      <WalletSwitcher
        wallets={wallets}
        activeWalletId={activeWalletId}
        network={network}
        collapsed={collapsed}
      />

      {/* The pages take the room between the wallet and the foot, and
          scroll in it if they must: what the foot holds, "Hide amounts"
          first, is never pushed out of the window. */}
      <ul
        className={clsx(
          "flex min-h-0 flex-1 flex-col gap-0.5 overflow-y-auto px-2.5 pb-4 short:gap-0 short:pb-2",
          "motion-safe:transition-[margin]",
          RAIL_GLIDE,
          // The folded header and wallet are taller by the difference, so
          // the pages stay where they are, on the way too.
          folded ? "mt-2.5 short:mt-0" : "mt-4 short:mt-2",
        )}
      >
        {PAGES.map((page) => (
          <li key={page.view}>
            <NavItem
              label={page.label}
              icon={page.icon}
              collapsed={collapsed}
              active={view === page.view}
              // Without a wallet, the overview is the empty page, the
              // way back to adding the first one; the others are shut.
              disabled={!hasWallets && page.view !== "home"}
              onClick={() => setView(page.view)}
            />
          </li>
        ))}
      </ul>

      {!folded && (
        <AllWallets network={network} walletCount={wallets.length} className={place} />
      )}
      {network !== "mainnet" && (
        <div className="flex shrink-0 px-[22px] pb-2">
          <span
            title={collapsed ? NETWORK_LABEL[network] : undefined}
            className={clsx(
              "rounded-full bg-sunken font-ui text-[11px] font-medium text-pending",
              folded ? "px-1.5 py-0.5" : "px-2 py-0.5",
              place,
            )}
          >
            {folded ? NETWORK_LABEL[network].charAt(0) : NETWORK_LABEL[network]}
          </span>
        </div>
      )}
      <div
        aria-hidden
        className="mx-3 h-px shrink-0 bg-gradient-to-r from-transparent via-border to-transparent"
      />

      <div
        className={clsx(
          "flex shrink-0 flex-col gap-0.5 py-2 pb-3 short:gap-0 short:py-1.5",
          "px-2.5",
        )}
      >
        <TorRow collapsed={collapsed} />
        {onLock && (
          <NavItem
            label="Lock"
            icon={<Lock size={20} strokeWidth={1.5} aria-hidden />}
            collapsed={collapsed}
            active={false}
            onClick={onLock}
          />
        )}
        <NavItem
          label="Settings"
          icon={<Settings size={20} strokeWidth={1.5} aria-hidden />}
          collapsed={collapsed}
          active={view === "settings"}
          onClick={() => setView("settings")}
        />
        <div className="flex shrink-0 flex-col">
          <NavItem
            label={syncLabel}
            hint={fresh ? [syncLabel, ...lines].join(" · ") : undefined}
            describedBy={collapsed && lines.length > 0 ? syncLineId : undefined}
            icon={
              <span className="relative inline-flex">
                <SpinIcon icon={RefreshCw} active={syncing} size={20} />
                {/* Folded, the line below is gone: an old or failed sync
                    stays in sight as a mark on the icon, never as its
                    colour alone. */}
                {collapsed && fresh && (fresh.state === "failed" || fresh.state === "stale") && (
                  <span
                    aria-hidden
                    data-mark={fresh.state}
                    className="absolute -bottom-1 -right-1.5 rounded-full bg-shell text-pending"
                  >
                    <SyncGlyph state={fresh.state} />
                  </span>
                )}
              </span>
            }
            collapsed={collapsed}
            active={false}
            disabled={syncing || !hasWallets}
            busy={syncing}
            onClick={onSyncAll}
          />
          {fresh && (
            <SyncLine
              id={syncLineId}
              fresh={fresh}
              lines={lines}
              folded={folded}
              className={place}
            />
          )}
        </div>
        <NavItem
          label={masked ? "Show amounts" : "Hide amounts"}
          icon={
            masked ? (
              <EyeOff size={20} strokeWidth={1.5} aria-hidden className="text-primary" />
            ) : (
              <Eye size={20} strokeWidth={1.5} aria-hidden />
            )
          }
          collapsed={collapsed}
          active={false}
          pressed={masked}
          onClick={toggleMasked}
        />
      </div>
    </nav>
  );
}

/** What the sync line says, a line each. While a sync runs, the row
    says "Syncing…" and the line adds the date before it, if any. */
function syncLineOf(fresh: Freshness, now: number): string[] {
  const ago = (stamp: SyncStamp) => relativeTime(stamp.at, now);
  switch (fresh.state) {
    case "syncing":
      return fresh.stamp ? [`last sync ${ago(fresh.stamp)}`] : [];
    case "failed":
      return fresh.stamp ? ["Sync failed", `last sync ${ago(fresh.stamp)}`] : ["Sync failed"];
    case "stale":
    case "fresh":
      return [`Synced ${ago(fresh.stamp)}`];
    case "never":
      return ["Never synced"];
  }
}

/** The date of the wallets' last sync, under the row that syncs them:
    text, not a second button. Not announced: the page's own line says
    it when the page dates the data, and two would say it twice. Folded,
    the rail has no room for it: it closes with the width, stays the
    row's description for a screen reader, and the row's tooltip carries
    it. The reason of a failure stays on the Overview. */
function SyncLine({
  id,
  fresh,
  lines,
  folded,
  className,
}: {
  id: string;
  fresh: Freshness;
  lines: string[];
  folded: boolean;
  className?: string;
}) {
  const warned = fresh.state === "failed" || fresh.state === "stale" ? fresh.state : null;
  return (
    <RailFold folded={folded}>
      <span
        id={id}
        data-sync-line={fresh.state}
        className={clsx(
          // Under the row's label, on its axis. A line tall even when a
          // first sync leaves it nothing to say, so the rows below stay put.
          "flex min-h-[1.375rem] gap-1.5 whitespace-nowrap pb-1.5 pl-[42px] pr-3 pt-0.5 short:pt-0",
          "font-ui text-xs font-medium tracking-wide",
          warned ? "text-pending" : "text-muted",
          className,
        )}
      >
        {warned && (
          // As tall as a line of text, so the glyph sits on the first.
          <span className="flex h-4 items-center">
            <SyncGlyph state={warned} />
          </span>
        )}
        <span className="flex min-w-0 flex-col">
          {lines.map((line) => (
            // A line of its own here, the end of a sentence in the
            // tooltip: the capital is this line's.
            <span key={line} className="block first-letter:uppercase">
              {line}
            </span>
          ))}
        </span>
      </span>
    </RailFold>
  );
}

function NavItem({
  label,
  hint,
  describedBy,
  icon,
  collapsed,
  active,
  disabled = false,
  busy = false,
  pressed,
  onClick,
}: {
  label: string;
  /** Folded, the tooltip: the label and what the row has to say beside
      it. The name stays the label: what it says beside it is read from
      `describedBy`, once. */
  hint?: string;
  /** Folded, the element that says what the row has to say beside its
      label. */
  describedBy?: string;
  icon: ReactNode;
  collapsed: boolean;
  active: boolean;
  disabled?: boolean;
  /** Working right now: not clickable, but not dimmed either. Dimmed
      reads as unavailable, and a turning icon at 40 % looks broken. */
  busy?: boolean;
  /** For toggle rows (hide amounts): state without the page accent. */
  pressed?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-busy={busy || undefined}
      aria-current={active ? "page" : undefined}
      aria-pressed={pressed}
      title={collapsed ? (hint ?? label) : undefined}
      aria-label={collapsed ? label : undefined}
      aria-describedby={describedBy}
      className={clsx(
        "group relative flex w-full cursor-pointer items-center rounded-md text-left font-ui text-sm font-medium",
        "transition-colors disabled:cursor-default",
        !busy && "disabled:opacity-40",
        RAIL_ROW,
        active
          ? "bg-sunken text-text"
          : "text-muted enabled:hover:bg-sunken/60 enabled:hover:text-text",
      )}
    >
      {active && (
        <span
          aria-hidden
          className="absolute left-0 top-1/2 h-5 w-0.5 -translate-y-1/2 rounded-full bg-primary"
        />
      )}
      {/* A flex box, so an icon wrapped in another box keeps no line
          under it and sits on the label's axis. */}
      <span className={clsx("flex shrink-0", active && "text-primary")}>{icon}</span>
      <RailLabel collapsed={collapsed}>{label}</RailLabel>
    </button>
  );
}

/** Said of the closed selector when the marked wallet is not the one on
    screen: the way to it is the list. */
const ANOTHER_ALERT = "Another wallet has a timelock alert";

/** Under the wallet on screen, a near timelock, in the sentence of the
    phone and of the notification. The most pressing one of another
    wallet stands under that wallet's name, so it is never taken for this
    one's. It belongs to the button that opens the list, where that wallet
    is; the button's description says it to a screen reader. Read from an
    old sync, its date has a line of its own: beside the rest, it would be
    cut. */
function AlertLine({
  alert,
  of,
  className,
}: {
  alert: TimelockAlert;
  /** The other wallet it is about; absent for the one on screen. */
  of?: string;
  className?: string;
}) {
  const words = alertWords(alert);
  return (
    <span
      title={of === undefined ? words : `${of}: ${words}`}
      data-timelock-line={of === undefined ? "own" : "other"}
      className={clsx(
        "flex w-full items-center overflow-hidden border-t border-border/60 py-1.5 pl-[15px] pr-3 text-[11px] leading-4",
        className,
      )}
    >
      <span className="text-pending">
        <TimelockGlyph alert={alert} size={14} />
      </span>
      <span className="ml-[17px] flex min-w-0 flex-1 flex-col text-left">
        {of !== undefined && <span className="truncate text-text">{of}</span>}
        <span className="tabular truncate text-pending">{standingWords(alert)}</span>
        {alert.stale && (
          <span className="tabular truncate text-pending">{staleWords(alert)}</span>
        )}
      </span>
    </span>
  );
}

/** The wallet selector at the top of the sidebar: each wallet under
    its own icon; the dropdown switches the whole app to another wallet,
    and its rows can be dragged into the order the vault then keeps. A
    wallet whose timelock comes near is marked, and shown first, when the
    settings ask for it. */
function WalletSwitcher({
  wallets,
  activeWalletId,
  network,
  collapsed,
}: {
  wallets: WalletMeta[];
  activeWalletId: string | null;
  network: Network;
  collapsed: boolean;
}) {
  const { openWallet, setAddWalletOpen, masked, unit } = useUi();
  const syncOf = useWalletSyncOf();
  // Under a name, its balance: hidden when amounts are, and a dash
  // until the wallet's first sync has answered.
  const balanceOf = (wallet: WalletMeta) =>
    masked
      ? MASKED
      : isFirstSync(syncOf(wallet.id), wallet)
        ? UNKNOWN
        : formatAmount(wallet.cached.balance.total, unit);
  const { folded, place } = useFold(collapsed);
  const [open, setOpen] = useState(false);
  // The menu fades out like every anchored panel; while it leaves it is
  // out of reach of the keyboard and of assistive technologies.
  const menu = useExit(open, "fast");
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const active = wallets.find((wallet) => wallet.id === activeWalletId) ?? null;
  const ActiveGlyph = walletGlyph(active?.icon ?? "wallet");
  // Moved from here or from the settings, the new order shows at once.
  const { shown, reorder } = useWalletOrder(wallets);
  const alerts = useTimelockAlerts(network);
  const { raised, rest } = raisedFirst(shown, alerts);
  // Only the wallets in their own place move, among themselves: the drag
  // counts those rows alone, and the vault is told those alone.
  const drag = useDragReorder(rest, (wallet) => wallet.id, reorder);
  const movable = rest.length > 1;
  const marks = alerts.filter((alert) => alert.badge);
  const markOf = (id: string) => marks.find((alert) => alert.wallet_id === id);
  const activeMark = active ? markOf(active.id) : undefined;
  /** The most pressing one that is not the wallet on screen. */
  const otherMark = marks.find(
    (alert) =>
      alert.wallet_id !== active?.id && wallets.some((wallet) => wallet.id === alert.wallet_id),
  );
  const alertLines = [
    ...(activeMark ? [alertWords(activeMark)] : []),
    ...(otherMark ? [ANOTHER_ALERT] : []),
  ];
  const alertsId = useId();

  // Click outside and Escape both close; focus returns to the trigger.
  useEffect(() => {
    if (!open) return;
    const onDown = (event: MouseEvent) => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.stopPropagation();
        setOpen(false);
        buttonRef.current?.focus();
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const items = [
          ...(menuRef.current?.querySelectorAll<HTMLElement>("[role^='menuitem']") ?? []),
        ];
        if (items.length === 0) return;
        const index = items.indexOf(document.activeElement as HTMLElement);
        const next =
          event.key === "ArrowDown"
            ? items[(index + 1) % items.length]
            : items[(index - 1 + items.length) % items.length];
        next.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey, true);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey, true);
    };
  }, [open]);

  useEffect(() => {
    if (open) {
      menuRef.current?.querySelector<HTMLElement>("[aria-checked='true']")?.focus();
    }
  }, [open]);

  if (wallets.length === 0) {
    return (
      <div className="px-2.5">
        <button
          type="button"
          onClick={() => setAddWalletOpen(true)}
          title={collapsed ? "Add a wallet" : undefined}
          aria-label="Add a wallet"
          className={clsx(
            // The sign stands on the axis of the icons below, folded or not.
            "flex h-10 w-full cursor-pointer items-center gap-2.5 overflow-hidden rounded-md border border-dashed border-border px-[13px]",
            "font-ui text-sm text-muted transition-colors hover:bg-sunken/60 hover:text-text",
          )}
        >
          <Plus size={16} strokeWidth={1.5} aria-hidden className="shrink-0" />
          <RailLabel collapsed={collapsed}>Add a wallet</RailLabel>
        </button>
      </div>
    );
  }

  const switcher = (
    <button
      ref={buttonRef}
      type="button"
      onClick={() => setOpen(!open)}
      aria-haspopup="menu"
      aria-expanded={open}
      title={
        collapsed ? [active ? active.name : "Switch wallet", ...alertLines].join(" · ") : undefined
      }
      aria-label={active ? `Wallet: ${active.name}` : "Switch wallet"}
      // The name covers what is written inside: the alerts are told beside.
      aria-describedby={alertLines.length > 0 ? alertsId : undefined}
      className={clsx(
        "flex w-full cursor-pointer flex-col rounded-md bg-sunken/70",
        "transition-colors hover:bg-sunken",
      )}
    >
      {/* The glyph stands on the axis of the icons below, folded or not. */}
      <span
        className={clsx(
          "flex w-full items-center gap-2.5 pl-2 motion-safe:transition-[height]",
          RAIL_GLIDE,
          folded ? "h-10 pr-2" : "h-[52px] pr-3",
        )}
      >
        <span
          aria-hidden
          className="relative inline-flex size-7 shrink-0 items-center justify-center rounded-lg bg-surface text-primary"
        >
          {/* `data-icon` names the glyph for a test, which should not read
              a class. */}
          <ActiveGlyph size={16} strokeWidth={1.5} data-icon={active?.icon ?? "wallet"} />
          {/* Folded, the words have no room and the glyph stays, at the
              corner, like the mark of an old sync. */}
          {folded && (activeMark ?? otherMark) && (
            <span
              data-timelock-corner
              className={clsx(
                "absolute -bottom-1 -right-1.5 rounded-full bg-shell text-pending",
                place,
              )}
            >
              <TimelockGlyph alert={(activeMark ?? otherMark)!} size={14} />
            </span>
          )}
        </span>
        <RailLabel collapsed={collapsed} className="flex flex-1 flex-col text-left">
          <span data-full-name className="truncate font-ui text-sm font-medium text-text">
            {active?.name ?? "Select a wallet"}
          </span>
          {active && (
            <span className="tabular truncate text-[11px] text-muted">{balanceOf(active)}</span>
          )}
        </RailLabel>
        <RailLabel collapsed={collapsed} className="shrink-0 text-muted">
          <ChevronsUpDown size={14} strokeWidth={1.5} aria-hidden />
        </RailLabel>
      </span>
      <RailFold folded={folded}>
        {activeMark && <AlertLine alert={activeMark} className={place} />}
        {otherMark && (
          <AlertLine
            alert={otherMark}
            of={wallets.find((wallet) => wallet.id === otherMark.wallet_id)?.name ?? ""}
            className={place}
          />
        )}
      </RailFold>
    </button>
  );

  return (
    <div
      ref={rootRef}
      className="relative px-2.5"
    >
      {/* Folded, there is no name to cut and it opens nothing: the
          button's title names the wallet. */}
      {active ? (
        <FullNameTooltip name={active.name}>{switcher}</FullNameTooltip>
      ) : (
        switcher
      )}
      {alertLines.length > 0 && (
        <span id={alertsId} className="sr-only">
          {alertLines.join(". ")}
        </span>
      )}

      {menu.mounted && (
        <div
          ref={open ? menuRef : undefined}
          role="menu"
          aria-label="Wallets"
          aria-hidden={menu.leaving || undefined}
          inert={menu.leaving}
          className={clsx(
            "absolute z-40 flex max-h-[60vh] flex-col rounded-md bg-surface p-1.5 shadow-overlay",
            menu.leaving ? "pointer-events-none animate-menu-out" : "animate-menu-in",
            // Wider than the rail it opens from: names are what is being
            // chosen, and a grip and a check stand beside them.
            collapsed ? "left-full top-0 ml-2 w-72" : "left-2.5 top-full mt-1.5 w-72",
          )}
        >
          {/* Only the wallets scroll: "Add a wallet" stays in sight under
              them, however many there are. The list takes the menu's
              padding inside it, so a row's focus ring is not cut. */}
          <div
            ref={drag.listRef}
            role="none"
            className="relative -m-1.5 min-h-0 overflow-y-auto p-1.5"
          >
          {[...raised, ...rest].map((wallet, position) => {
            const current = wallet.id === activeWalletId;
            const alert = markOf(wallet.id);
            const Glyph = walletGlyph(wallet.icon);
            // Its place among the rows that move; a raised one has none.
            const index = position - raised.length;
            const held = index < 0;
            const dragging = !held && drag.dragging === index;
            return (
              // The grip sits beside the item, not in it: a button holds
              // no second control, and a drag must not switch wallets. The
              // wrapper is nothing to the menu: its items are the buttons.
              <div
                key={wallet.id}
                role="none"
                data-raised={held || undefined}
                {...(held ? {} : drag.rowProps(index))}
                className={clsx(
                  "group relative",
                  dragging && "z-10 rounded-md bg-surface opacity-80",
                )}
              >
                <FullNameTooltip name={wallet.name}>
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={current}
                    tabIndex={-1}
                    onClick={() => {
                      setOpen(false);
                      openWallet(wallet.id);
                    }}
                    className={clsx(
                      "flex w-full cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-left",
                      "transition-colors group-hover:bg-sunken/70",
                      current ? "bg-sunken/50" : undefined,
                    )}
                  >
                    <Glyph
                      size={16}
                      strokeWidth={1.5}
                      aria-hidden
                      data-icon={wallet.icon}
                      className="shrink-0 text-muted"
                    />
                    {/* Two lines: the name gets the full width, the balance
                        reads below it — names are the thing being chosen. */}
                    <span
                      className={clsx(
                        "flex min-w-0 flex-1 flex-col",
                        // A long name makes room for the grip under the
                        // pointer; at the check there is room already.
                        movable && !held && !current && "group-hover:pr-6",
                      )}
                    >
                      <span data-full-name className="truncate font-ui text-sm font-medium text-text">
                        {wallet.name}
                      </span>
                      <span className="tabular truncate text-[11px] text-muted">
                        {balanceOf(wallet)}
                      </span>
                      {alert && <TimelockMark alert={alert} />}
                    </span>
                    {current && (
                      // The grip takes its place under the pointer: the
                      // row keeps the ground of the one on screen.
                      <Check
                        size={14}
                        strokeWidth={2}
                        aria-hidden
                        className={clsx(
                          "shrink-0 text-primary",
                          movable && !held && "transition-opacity group-hover:opacity-0",
                        )}
                      />
                    )}
                  </button>
                </FullNameTooltip>
                {movable && !held && (
                  // A 40px hand for a 14px glyph: the desktop minimum target.
                  <span
                    aria-hidden
                    title="Drag to reorder"
                    {...drag.handleProps(index)}
                    className={clsx(
                      "absolute -right-[3px] top-1/2 inline-flex size-10 -translate-y-1/2 items-center justify-center rounded-sm text-muted",
                      "transition-opacity group-hover:opacity-100",
                      dragging ? "cursor-grabbing opacity-100" : "cursor-grab opacity-0",
                    )}
                  >
                    <GripVertical size={14} strokeWidth={1.5} />
                  </span>
                )}
              </div>
            );
          })}
          <DropLine y={drag.lineY} />
          </div>
          <div aria-hidden className="mx-1 my-1 h-px shrink-0 bg-border/60" />
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            onClick={() => {
              setOpen(false);
              setAddWalletOpen(true);
            }}
            className="flex w-full shrink-0 cursor-pointer items-center gap-2.5 rounded-md px-2.5 py-2 text-left font-ui text-sm text-muted transition-colors hover:bg-sunken/70 hover:text-text"
          >
            <Plus size={16} strokeWidth={1.5} aria-hidden className="shrink-0" />
            Add a wallet
          </button>
        </div>
      )}
    </div>
  );
}
