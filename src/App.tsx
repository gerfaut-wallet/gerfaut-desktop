import { useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Button } from "./components/Button";
import { CreditLayer, CreditSlot } from "./components/PriceCredit";
import { EmptyState } from "./components/EmptyState";
import { Toast } from "./components/Toast";
import { ShellNotices } from "./components/ShellNotices";
import { UpdateNotice } from "./components/UpdateNotice";
import { Sidebar } from "./shell/Sidebar";
import { useClipboardEvents } from "./state/clipboard";
import { useLiveEvents } from "./state/live";
import { useSyncRefresh } from "./state/syncRefresh";
import { useSyncEvents, useSyncingAny } from "./state/walletSync";
import { useAutoLock } from "./state/autoLock";
import { isLockedError, lockedSettings, useLock, useLockShortcut } from "./state/lock";
import { useUpdateCheck } from "./state/update";
import { FirstLaunch } from "./views/FirstLaunch";
import { LockScreen } from "./views/LockScreen";
import { WelcomeTour } from "./views/WelcomeTour";
import type { Settings } from "./lib/ipc";
import {
  keys,
  useSettings,
  useTourSeen,
  useStartupFailure,
  useSyncAll,
  useWallets,
} from "./state/queries";
import { useFollowSystemTheme, useUi } from "./state/store";
import { AddWalletModal } from "./views/AddWalletModal";
import { BroadcastView } from "./views/BroadcastView";
import { ExportView } from "./views/ExportView";
import { HomeView } from "./views/HomeView";
import { PolicyView } from "./views/PolicyView";
import { ReceiveView } from "./views/ReceiveView";
import { StartupFailure } from "./views/StartupFailure";
import { SettingsView } from "./views/SettingsView";
import { BETA } from "./views/settings/AboutSection";
import { BackendRefusalNotice, CertificateAsk } from "./views/settings/BackendSection";
import { TransactionsView } from "./views/TransactionsView";
import { TxDetailModal } from "./views/TxDetailModal";
import { UtxosView } from "./views/UtxosView";
import { useExit } from "./lib/motion";

/** The queries the lock leaves in the cache: the settings, cut down
    below, the constants of the build, and whether the vault opened at
    startup, which holds nothing of a wallet and, asked again, would put
    "Opening vault…" up before the lock screen. */
const KEPT_BEHIND_THE_LOCK = new Set<unknown>([
  "startup",
  keys.settings[0],
  keys.priceTable[0],
  keys.liveLimits[0],
]);

export default function App() {
  const startup = useStartupFailure();
  const settings = useSettings();
  const locked = useLock((state) => state.locked);
  const lockSeen = useLock((state) => state.seen);
  const network = settings.data?.active_network;
  // Nothing of a wallet is asked for before the vault has said whether
  // it is locked, and nothing while it is: the lock screen used to be
  // a curtain over a cache full of descriptors and balances.
  const wallets = useWallets(network, lockSeen && !locked);
  // Every network's: the first screen of an empty vault is not the
  // first screen of a network that only lacks wallets. Asked only when
  // this network has none, the one case it decides.
  const everyWallet = useWallets(undefined, lockSeen && !locked && wallets.data?.length === 0);
  const syncAll = useSyncAll();
  // Any sync in flight, not only this hook's: the one a fresh wallet
  // starts, a single wallet's refresh, or one the live watch runs, must
  // turn the sidebar icon.
  const syncing = useSyncingAny(wallets.data?.map((wallet) => wallet.id) ?? []);
  const {
    view,
    activeWalletId,
    hydratePrefs,
    tour,
    openTour,
    closeTour,
    hideTour,
  } = useUi();
  const hydrated = useRef(false);
  // The shell waits for the whole set of preferences: behind the lock
  // the vault answers the theme alone, and a wallet list that came back
  // before the settings once drew the balances unmasked, "Hide amounts"
  // on, for the length of a round trip.
  const [prefsReady, setPrefsReady] = useState(false);
  // The lock comes at once, so nothing of the app shows through for a
  // frame; once open, it leaves in a fade over the app it opened. The
  // app opens a moment later, once its wallets are read: the cover
  // holds until then, so the fade runs over the app and not over the
  // "Opening vault…" line before it.
  const [unlocking, setUnlocking] = useState(false);
  if (locked && !unlocking) setUnlocking(true);
  if (!locked && unlocking && !wallets.isPending && prefsReady) setUnlocking(false);
  const lockCover = useExit(locked || unlocking, "base");
  const autosynced = useRef(false);
  const wasLocked = useRef(false);
  const client = useQueryClient();
  const syncLock = useLock((state) => state.syncFromSettings);
  const canvas = useRef<HTMLDivElement>(null);
  useLockShortcut();
  useAutoLock();
  useFollowSystemTheme();

  // Both of these read the vault, and both have to land before the
  // browser paints, so they run in layout effects rather than ordinary
  // ones: the theme decides what the very first frame looks like, and
  // the lock decides whether that frame may show a wallet at all. An
  // effect running after the commit drew the sidebar and the wallet
  // names once before the lock screen took their place, which is the
  // one thing a lock exists to prevent. The render below waits on
  // `lockSeen` so the shell is never even built in that frame.
  //
  // The lock goes first, and the order matters: behind it the vault
  // answers the theme and nothing else, so the preferences below are
  // taken as the whole set only once it has said the app is open.
  useLayoutEffect(() => {
    if (settings.data) syncLock(settings.data.app_lock);
  }, [settings.data, syncLock]);

  useLayoutEffect(() => {
    if (!settings.data || hydrated.current) return;
    hydratePrefs(settings.data);
    hydrated.current = !useLock.getState().locked;
    if (hydrated.current) setPrefsReady(true);
  }, [settings.data, hydratePrefs]);

  // Every page opens at its top. The canvas is one scrolling box for all
  // of them, and it used to keep the offset of the page left behind: the
  // Overview came back from a long Settings section scrolled past its
  // first card. Another wallet's page is another page too. Done
  // before the paint, and before any page's own effects, so a section
  // that brings a card into view on arrival still has the last word.
  useLayoutEffect(() => {
    if (canvas.current) canvas.current.scrollTop = 0;
  }, [view, activeWalletId]);

  // What the cache is allowed to hold is decided by the lock, in one
  // place. The curtain falling empties it of everything the vault
  // answered — descriptors, balances, addresses —
  // and cuts the settings entry down to the theme rather than dropping
  // it, which would lose the ramp the lock screen is painted in. The
  // price table and the watch's limits stay: constants of the build,
  // asked once, that the currency and source menus, the ranges of the
  // price card and the words under "This is my node" are drawn from.
  useEffect(() => {
    if (locked) {
      wasLocked.current = true;
      client.removeQueries({ predicate: (query) => !KEPT_BEHIND_THE_LOCK.has(query.queryKey[0]) });
      client.setQueryData<Settings>(keys.settings, (cached) =>
        cached === undefined ? cached : lockedSettings(cached),
      );
    } else if (wasLocked.current) {
      wasLocked.current = false;
      // The settings read again are the whole set: taken here too, for
      // the day they come back identical to the cut copy and the cache
      // keeps the same object, which the effect above would not see.
      void client.invalidateQueries({ queryKey: keys.settings }).then(() => {
        // A refetch that failed keeps the cut copy: not that one.
        if (client.getQueryState(keys.settings)?.status !== "success") return;
        const fresh = client.getQueryData<Settings>(keys.settings);
        if (!fresh || hydrated.current || useLock.getState().locked) return;
        hydratePrefs(fresh);
        hydrated.current = true;
        setPrefsReady(true);
      });
    }
  }, [locked, client, hydratePrefs]);

  // One background refresh at startup; data stays visibly stamped. It
  // waits for the unlock because the vault answers nothing before it,
  // and it is not lost: unlocking runs this effect again with
  // `autosynced` still false.
  useEffect(() => {
    if (locked) return;
    if (wallets.data && wallets.data.length > 0 && !autosynced.current && network) {
      autosynced.current = true;
      syncAll(network);
    }
  }, [wallets.data, network, syncAll, locked]);

  // After that, every ten minutes while the window is in view and
  // unlocked: see `state/syncRefresh`. Called after the startup sync,
  // which it sees started: a start is said running before it is asked
  // for. With the alerts on, the Rust side also holds
  // a connection to the backend, syncs the wallet that moved and posts
  // the notification, window minimised or locked included; this side
  // reads again what it is told has changed.
  useSyncRefresh({
    enabled: lockSeen && !locked,
    network,
    wallets: wallets.data,
    reading: wallets.isFetching,
    syncAll,
  });
  useLiveEvents(lockSeen && !locked);
  useSyncEvents(lockSeen && !locked);
  // A secret the clearing could not take off the clipboard is told of
  // wherever the person is, lock screen included.
  useClipboardEvents();

  // A look at the latest release, at most once a day and never behind
  // the lock: see `state/update`.
  useUpdateCheck(lockSeen && !locked);

  // The tour only ever stands in front of an empty vault: someone with
  // wallets already knows what this is.
  //
  // Empty means answered and empty. A list not read yet is not one:
  // the curtain going up throws the cache away, so every unlock passes
  // through that moment, and a vault that holds wallets but never
  // wrote the flag would greet its owner again each time.
  const emptyVault = wallets.data !== undefined && wallets.data.length === 0;
  const tourSeen = useTourSeen();
  useEffect(() => {
    if (settings.data && emptyVault && !tourSeen && !locked) openTour();
  }, [settings.data, emptyVault, tourSeen, locked, openTour]);
  // The curtain takes the tour down with the shell. One never seen
  // opens again behind the unlock, by the effect above; one replayed
  // from About stays closed.
  useEffect(() => {
    if (locked) hideTour();
  }, [locked, hideTour]);

  // A command refused because the curtain came down is the lock doing
  // its work, not a vault that failed to open: the screen behind it is
  // the lock screen, and it is already on its way.
  // A vault that did not open at startup is the whole screen, before
  // any other answer is read: without it, every one of them fails.
  if (startup.data) return <StartupFailure failure={startup.data} />;
  const shut = isLockedError(settings.error) || isLockedError(wallets.error);
  if (!startup.isPending && !shut && (settings.isError || wallets.isError)) {
    return (
      <div className="shell-rail flex h-full items-center justify-center bg-shell">
        <p className="max-w-sm text-center font-ui text-sm text-muted">
          The vault could not be opened. Restart Gerfaut; if this persists, the
          OS credential store refused access to the vault key.
        </p>
      </div>
    );
  }
  // Still opening — and until the lock has been read the vault is, as
  // far as this screen is concerned, still opening. The splash stays a
  // self-contained dark island: the theme lives in the vault too, so
  // there is nothing to follow yet and a light sheet here would flash
  // white on the way to a dark one.
  if (startup.isPending || settings.isPending || !settings.data || !lockSeen) {
    return (
      <div className="shell-rail flex h-full items-center justify-center bg-shell">
        <p className="font-ui text-sm text-muted">Opening vault…</p>
      </div>
    );
  }

  // Nothing of a wallet is in the tree behind the lock: it replaces
  // the shell rather than covering it. It comes before the wallet list
  // is waited on, which behind the lock is never asked for at all.
  if (locked) return <LockScreen />;

  if (wallets.isPending || !prefsReady) {
    return (
      <div className="shell-rail flex h-full items-center justify-center bg-shell">
        <p className="font-ui text-sm text-muted">Opening vault…</p>
      </div>
    );
  }

  const walletList = wallets.data ?? [];
  // Selection is derived, never reset by effects: a stale list between
  // an add and its refetch must not steal the selection.
  const activeWallet =
    walletList.find((wallet) => wallet.id === activeWalletId) ?? walletList[0] ?? null;

  const addWallet = (
    <Button
      variant="primary"
      icon={Plus}
      onClick={() => useUi.getState().setAddWalletOpen(true)}
    >
      Add a wallet
    </Button>
  );

  return (
    // The shell: everything floats on the invariant dark base — the
    // sidebar sits straight on it, the canvas is a rounded sheet. The
    // page is a credit layer: its slot sits under the canvas, and each
    // modal over it is a layer of its own.
    <CreditLayer>
      {lockCover.leaving && (
        <div
          aria-hidden
          className="pointer-events-none fixed inset-0 z-[200] bg-shell p-2 animate-fade-out"
        >
          <div className="h-full rounded-[var(--radius-canvas)] bg-background shadow-canvas" />
        </div>
      )}
      <div className="flex h-full bg-shell">
        <Sidebar
          wallets={walletList}
          activeWalletId={activeWallet?.id ?? null}
          network={settings.data.active_network}
          syncing={syncing}
          walletsReading={wallets.isFetching}
          onSyncAll={() => syncAll(settings.data.active_network)}
          onLock={settings.data.app_lock ? useLock.getState().lockNow : undefined}
        />

        <main className="min-w-0 flex-1 p-2 pl-0">
          <div className="flex h-full flex-col overflow-hidden rounded-[var(--radius-canvas)] bg-background shadow-canvas">
            {/* In the layout, above the page: it pushes the page down and
                never covers what the page shows. */}
            <UpdateNotice />
            <ShellNotices activeNetwork={settings.data.active_network} />
            {/* Positioned, so what a page places absolutely (a visually
                hidden label) belongs to this scroll box and moves with
                the page, rather than to the window. */}
            <div
              ref={canvas}
              data-canvas-scroll
              className="relative min-h-0 flex-1 overflow-y-auto"
            >
              <div className="mx-auto h-full max-w-[1280px] px-6 py-4">
                {view === "settings" ? (
                  <SettingsView settings={settings.data} wallets={walletList} />
                ) : walletList.length === 0 ? (
                  // Two reads tell an empty vault from an empty network:
                  // neither screen shows before the second has answered.
                  everyWallet.isPending ? null : everyWallet.data?.length === 0 ? (
                    <FirstLaunch action={addWallet} />
                  ) : (
                    <EmptyState
                      title="No wallets watched yet"
                      hint="Add a descriptor, an extended public key, or an address. Gerfaut watches it and never touches a private key."
                      action={addWallet}
                    />
                  )
                ) : activeWallet ? (
                  <>
                    {view === "home" && <HomeView walletId={activeWallet.id} />}
                    {view === "transactions" && (
                      <TransactionsView walletId={activeWallet.id} />
                    )}
                    {view === "utxos" && <UtxosView walletId={activeWallet.id} />}
                    {view === "policy" && <PolicyView walletId={activeWallet.id} />}
                    {/* Keyed: a wallet switch starts the page over, its
                        peek and what it showed, before the first frame. */}
                    {view === "receive" && (
                      <ReceiveView key={activeWallet.id} walletId={activeWallet.id} />
                    )}
                    {view === "broadcast" && (
                      <BroadcastView network={settings.data.active_network} />
                    )}
                    {view === "export" && <ExportView walletId={activeWallet.id} />}
                  </>
                ) : null}
              </div>
            </div>
            {/* Outside the scroll, always in view: the credit the price
                sources on this page ask for, once, or nothing. */}
            <CreditSlot className="mx-auto w-full max-w-[1280px] px-7 pb-2 pt-1.5 text-right" />
          </div>
        </main>

        {view !== "settings" && activeWallet && (
          <TxDetailModal walletId={activeWallet.id} network={activeWallet.network} />
        )}
        <AddWalletModal activeNetwork={settings.data.active_network} />
        {/* A Save backend still asks about its certificate once the user
            left Settings › Network, over whatever page is open. Behind
            the lock it waits, and asks again once the vault is open. */}
        <CertificateAsk />
        {/* And says, over the page in view, a save refused once the user
            had left it. */}
        <BackendRefusalNotice activeNetwork={settings.data.active_network} />
        <WelcomeTour open={tour === "open"} onClose={closeTour} beta={BETA} />
        <Toast />
      </div>
    </CreditLayer>
  );
}
