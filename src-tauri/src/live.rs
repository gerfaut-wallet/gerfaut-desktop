//! Live alerts on the desktop.
//!
//! The core keeps one connection open to the configured backend and
//! says when a wallet moved. This module is what listens to it: one
//! task reads the events for as long as the process runs, posts the
//! system notifications itself, and tells the window to read again what
//! a sync changed.
//!
//! All of it lives on the Rust side on purpose. A minimised window has
//! its timers throttled and may be unloaded; a task of the process does
//! not care. For the same reason the watch keeps running behind the
//! lock screen: the lock is a curtain over the window, and what is
//! posted over it names no wallet and no amount. The core composes what
//! a notification says, the same words as on Android, and holds the
//! budget of twenty a minute (see [`gerfaut_core::live::notice`]); this
//! module reads the context, and posts.
//!
//! The watch runs while "New transactions" is on in Settings ›
//! Notifications, and only then: holding a connection open tells the
//! server how long the app stays up, which is for the person to agree
//! to.
//!
//! A transaction is announced once. The core keeps the record in the
//! vault, and every path that announces goes through it: the events
//! here, and the reports of a sync asked for by hand.
//!
//! The timelocks that come near are said from here too, under a switch
//! of their own. They need no watch: they are read again after every
//! sync and every hour, and the wallets that have some are kept synced
//! when nothing else syncs them ([`keep_timelocks`]).

use std::collections::HashMap;
#[cfg(target_os = "linux")]
use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use gerfaut_core::live::notice::{Context, Held, Notice, NoticeKind};
use gerfaut_core::live::{LiveEvent, LiveEvents};
use gerfaut_core::wallet::meta::WalletMeta;
use gerfaut_core::wallet::snapshot::SyncReport;
use gerfaut_core::watch::{WatchLimitsChoice, WatchState, WatchStatus};
use gerfaut_core::{ErrorCode, WalletManager};
use serde::Serialize;
use tauri::{Emitter, Manager};
#[cfg(not(any(target_os = "linux", windows)))]
use tauri_plugin_notification::NotificationExt;

#[cfg(target_os = "linux")]
use gerfaut_core::live::notice::NoticeId;

use crate::{AppState, CommandError, CommandResult};

/// A wallet was synced by the watch: the window reads it again.
const EVENT_WALLET_SYNCED: &str = "live://wallet-synced";
/// The sync a change asked for failed.
const EVENT_SYNC_FAILED: &str = "live://sync-failed";
/// The status of the watch moved. No payload: the window asks for it,
/// through a command the lock guards.
const EVENT_STATUS: &str = "live://status";

/// Wallets with transactions held for their sync to end. Far above any
/// vault; past it everything held is dropped rather than grown.
const MAX_HELD_WALLETS: usize = 512;

/// How often the wall clock is looked at, and the jump that reads as
/// "the machine slept": Tauri has no resume or network signal, so the
/// clock is what tells.
const CLOCK_EVERY: Duration = Duration::from_secs(30);
const CLOCK_JUMP: Duration = Duration::from_secs(90);

/// How often the timelocks are read again with no sync to ask for it:
/// a deadline comes near without anything moving on the chain.
const TIMELOCKS_EVERY: Duration = Duration::from_secs(3_600);
/// How old the last sync of a wallet with a timelock gets before the app
/// syncs it itself, the watch not running. Well under the two days past
/// which the core announces nothing of a wallet.
const TIMELOCKS_STALE: Duration = Duration::from_secs(12 * 3_600);

/// What the task owes the window after an event.
#[derive(Debug, Clone, PartialEq, Eq)]
pub(crate) enum Signal {
    WalletSynced {
        wallet_id: String,
    },
    SyncFailed {
        wallet_id: String,
        message: String,
        kind: ErrorCode,
    },
    Status,
}

/// What one event amounts to.
#[derive(Debug, Default, PartialEq, Eq)]
pub(crate) struct Outcome {
    /// A wallet's sync ended with these to announce.
    pub announce: Option<(String, Held)>,
    pub signal: Option<Signal>,
}

/// Holds the transactions of a sync until the sync is over, so that
/// "three, then a count" is said per sync and not per transaction. The
/// core sends a wallet's transactions first and its `WalletSynced`
/// last, from one task.
#[derive(Debug, Default)]
pub(crate) struct Announcer {
    held: HashMap<String, Held>,
}

impl Announcer {
    /// Drops what is held for a wallet that was removed: it has nothing
    /// left to announce, and what is held names its transactions.
    pub(crate) fn forget_wallet(&mut self, wallet_id: &str) {
        self.held.remove(wallet_id);
    }

    pub(crate) fn on_event(&mut self, event: LiveEvent) -> Outcome {
        match event {
            LiveEvent::Transaction(tx) => {
                if self.held.len() >= MAX_HELD_WALLETS && !self.held.contains_key(&tx.wallet_id) {
                    self.held.clear();
                }
                self.held.entry(tx.wallet_id.clone()).or_default().push(tx);
                Outcome::default()
            }
            LiveEvent::WalletSynced { report } => {
                let announce = self
                    .held
                    .remove(&report.wallet_id)
                    .filter(|held| !held.is_empty())
                    .map(|held| (report.wallet_id.clone(), held));
                Outcome {
                    announce,
                    signal: Some(Signal::WalletSynced {
                        wallet_id: report.wallet_id,
                    }),
                }
            }
            LiveEvent::SyncFailed {
                wallet_id,
                message,
                kind,
            } => {
                self.held.remove(&wallet_id);
                Outcome {
                    announce: None,
                    signal: Some(Signal::SyncFailed {
                        wallet_id,
                        message,
                        kind,
                    }),
                }
            }
            LiveEvent::NewBlock { .. } => Outcome::default(),
            LiveEvent::Status(_) => Outcome {
                announce: None,
                signal: Some(Signal::Status),
            },
        }
    }
}

/// The running watch, as the app holds it.
pub(crate) struct LiveAlerts {
    /// The task reading the events; present while the watch runs.
    task: tokio::sync::Mutex<Option<tauri::async_runtime::JoinHandle<()>>>,
    /// What the task holds until a wallet's sync is over. Here rather
    /// than in the task, so that removing a wallet can reach it.
    announcer: std::sync::Mutex<Announcer>,
    /// Held while the timelocks due are asked for and posted: what the
    /// core returns is never returned again, so one asks at a time.
    timelocks: tokio::sync::Mutex<()>,
    /// The window hides the amounts, whether or not the vault could
    /// write it down.
    hidden: AtomicBool,
    #[cfg(target_os = "linux")]
    shown: std::sync::Mutex<Shown>,
    /// The tags this run posts its toasts under.
    #[cfg(windows)]
    pub(crate) tags: crate::toast::Tags,
}

impl Default for LiveAlerts {
    fn default() -> Self {
        LiveAlerts {
            task: tokio::sync::Mutex::new(None),
            announcer: std::sync::Mutex::new(Announcer::default()),
            timelocks: tokio::sync::Mutex::new(()),
            hidden: AtomicBool::new(false),
            #[cfg(target_os = "linux")]
            shown: std::sync::Mutex::new(Shown::default()),
            #[cfg(windows)]
            tags: crate::toast::Tags::default(),
        }
    }
}

impl LiveAlerts {
    fn announcer(&self) -> std::sync::MutexGuard<'_, Announcer> {
        self.announcer
            .lock()
            .unwrap_or_else(|poisoned| poisoned.into_inner())
    }

    /// Forgets everything the app keeps in memory about a wallet that
    /// was removed: the transactions held for its sync, and on Linux
    /// the notices it posted, which are closed on the notification
    /// server. On Windows and macOS nothing posted can be taken back,
    /// and the notices already in the system's list stay there.
    pub(crate) fn forget_wallet(&self, wallet_id: &str) {
        self.announcer().forget_wallet(wallet_id);
        #[cfg(target_os = "linux")]
        {
            let closing = self
                .shown
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner())
                .forget_wallet(wallet_id);
            close(closing);
        }
    }
}

impl LiveAlerts {
    /// Follows what the window does with the amounts: hidden, no notice
    /// tells one from now on, and those that did leave the screen.
    pub(crate) fn hide_amounts(&self, hidden: bool) {
        // First, so that a notice being posted meanwhile sees it, or is
        // seen by the closing.
        self.hidden.store(hidden, Ordering::SeqCst);
        if hidden {
            self.withdraw_amounts();
        }
    }

    fn amounts_hidden(&self) -> bool {
        self.hidden.load(Ordering::SeqCst)
    }

    /// Whether a notice written before the amounts were hidden would
    /// still tell one. Asked at the moment it is shown.
    pub(crate) fn withholds(&self, body: &str) -> bool {
        self.amounts_hidden() && tells_amount(body)
    }

    /// Closes the notices that tell an amount on the notification server,
    /// posted before amounts were hidden. The others stay. On Windows and
    /// macOS what is in the system's list stays there, as for a removed
    /// wallet.
    fn withdraw_amounts(&self) {
        #[cfg(target_os = "linux")]
        {
            let closing = self
                .shown
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner())
                .take_amounts();
            close(closing);
        }
    }
}

/// Closes notices on the notification server, which is waited for on a
/// thread of its own.
#[cfg(target_os = "linux")]
fn close(notices: Vec<notify_rust::NotificationHandle>) {
    if notices.is_empty() {
        return;
    }
    tauri::async_runtime::spawn_blocking(move || {
        for handle in notices {
            handle.close();
        }
    });
}

/// Payments whose notice the notification server may still show, and
/// the handle of that notice: its id, which the next notice of the same
/// payment asks the server to replace, and the means to close it. Far
/// above what a wallet has pending at once; past it everything is
/// forgotten, which only costs a notice shown beside the one it would
/// have replaced, or one that stays when its wallet is removed.
#[cfg(target_os = "linux")]
const MAX_SHOWN: usize = 256;

/// What a notice shown on the server is known by.
#[cfg(target_os = "linux")]
pub(crate) trait ServerId {
    fn server_id(&self) -> u32;
}

#[cfg(target_os = "linux")]
impl ServerId for notify_rust::NotificationHandle {
    fn server_id(&self) -> u32 {
        self.id()
    }
}

/// The notices of this run still on the server: one per payment and a
/// few per wallet about its timelocks, by how many press more, each
/// replaced by a later one filed the same; and the lines that count the
/// rest of a sync, each with the wallet it is about.
#[cfg(target_os = "linux")]
#[derive(Debug)]
pub(crate) struct Shown<H = notify_rust::NotificationHandle> {
    payments: HashMap<NoticeId, H>,
    /// The payments whose notice tells an amount.
    amounts: HashSet<NoticeId>,
    /// By wallet id, and how many of its notices press more.
    timelocks: HashMap<(String, u8), H>,
    lines: Vec<(String, H)>,
}

#[cfg(target_os = "linux")]
impl<H> Default for Shown<H> {
    fn default() -> Self {
        Shown {
            payments: HashMap::new(),
            amounts: HashSet::new(),
            timelocks: HashMap::new(),
            lines: Vec::new(),
        }
    }
}

#[cfg(target_os = "linux")]
impl<H: ServerId> Shown<H> {
    fn server_id(&self, id: &NoticeId) -> Option<u32> {
        self.payments.get(id).map(ServerId::server_id)
    }

    /// The notice on the server that this one takes the place of: the
    /// last one of its payment, or of its wallet's timelocks. Never one
    /// for the other.
    fn replaced_by(&self, notice: &Notice) -> Option<u32> {
        match notice.kind {
            NoticeKind::Timelock => self
                .timelocks
                .get(&(notice.wallet_id.clone()?, notice.behind))
                .map(ServerId::server_id),
            NoticeKind::Transaction | NoticeKind::Dropped => self.server_id(notice.id.as_ref()?),
        }
    }

    /// Files what was just shown, for the next notice to replace and the
    /// removal of its wallet to close.
    fn keep(&mut self, notice: Notice, handle: H) {
        match (notice.kind, notice.wallet_id) {
            (NoticeKind::Timelock, Some(wallet_id)) => {
                let place = (wallet_id, notice.behind);
                if self.timelocks.len() >= MAX_SHOWN && !self.timelocks.contains_key(&place) {
                    self.timelocks.clear();
                }
                self.timelocks.insert(place, handle);
            }
            (_, wallet_id) => {
                let told = notice.id.clone().filter(|_| tells_amount(&notice.body));
                self.remember(notice.id, wallet_id.as_deref(), handle);
                self.amounts.extend(told);
            }
        }
    }

    /// Takes the notices that tell an amount out, for the caller to
    /// close.
    fn take_amounts(&mut self) -> Vec<H> {
        std::mem::take(&mut self.amounts)
            .iter()
            .filter_map(|id| self.payments.remove(id))
            .collect()
    }

    /// Takes the notices of a wallet out, for the caller to close.
    fn forget_wallet(&mut self, wallet_id: &str) -> Vec<H> {
        let mut closing = Vec::new();
        let (gone, kept): (HashMap<_, _>, HashMap<_, _>) = std::mem::take(&mut self.payments)
            .into_iter()
            .partition(|(id, _)| id.wallet_id == wallet_id);
        self.payments = kept;
        self.amounts.retain(|id| id.wallet_id != wallet_id);
        closing.extend(gone.into_values());
        let (gone, kept): (HashMap<_, _>, HashMap<_, _>) = std::mem::take(&mut self.timelocks)
            .into_iter()
            .partition(|((wallet, _), _)| wallet == wallet_id);
        self.timelocks = kept;
        closing.extend(gone.into_values());
        let (gone, kept): (Vec<_>, Vec<_>) = std::mem::take(&mut self.lines)
            .into_iter()
            .partition(|(wallet, _)| wallet == wallet_id);
        self.lines = kept;
        closing.extend(gone.into_iter().map(|(_, handle)| handle));
        closing
    }

    /// Keeps what was just shown for `notice`: a payment's under its id,
    /// a line that names a wallet under that wallet, and nothing for the
    /// line that names none.
    fn remember(&mut self, id: Option<NoticeId>, wallet_id: Option<&str>, handle: H) {
        match (id, wallet_id) {
            (Some(id), _) => {
                if self.payments.len() >= MAX_SHOWN && !self.payments.contains_key(&id) {
                    self.payments.clear();
                    self.amounts.clear();
                }
                self.amounts.remove(&id);
                self.payments.insert(id, handle);
            }
            (None, Some(wallet_id)) => {
                if self.lines.len() >= MAX_SHOWN {
                    self.lines.clear();
                }
                self.lines.push((wallet_id.to_owned(), handle));
            }
            (None, None) => {}
        }
    }
}

/// Whether the person asked to be told: the preference that turns the
/// alerts, and with them the watch, on.
pub(crate) async fn enabled(manager: &WalletManager) -> bool {
    manager.preferences().await.notify_new_tx
}

/// Whether the person asked to be told when a timelock gets near. Apart
/// from [`enabled`]: this one holds no connection open.
async fn timelocks_enabled(manager: &WalletManager) -> bool {
    manager.preferences().await.notify_timelocks
}

/// What the text depends on, read from the vault at the moment of
/// posting: a name changed, a mask raised or a lock drawn since the
/// sync began all count. Behind the lock, no wallet and no amount.
async fn context(state: &AppState) -> Context {
    let preferences = state.manager.preferences().await;
    let names = state
        .manager
        .list_wallets(None)
        .await
        .into_iter()
        .map(|meta| (meta.id, meta.name))
        .collect();
    Context {
        names,
        unit: preferences.unit,
        masked: preferences.masked || state.live.amounts_hidden(),
        details: !state.is_locked(),
    }
}

/// Whether the words of a notice tell an amount: the core writes one
/// as a figure and its unit.
fn tells_amount(body: &str) -> bool {
    [" BTC", " sats"].iter().any(|unit| {
        body.match_indices(unit)
            .any(|(at, _)| body[..at].ends_with(|c: char| c.is_ascii_digit()))
    })
}

/// Posts through the notification plugin. On macOS nothing posted from
/// here replaces a notification: the plugin drops the id on the desktop,
/// and the library under it takes none. The pending notice of a payment
/// stays in the system's list beside its confirmation there. Nor does it
/// say whether the system took one: it answers before it is posted. A
/// path that opened is then taken as said once handed over.
#[cfg(not(any(target_os = "linux", windows)))]
pub(crate) fn post(app: &tauri::AppHandle, notice: &Notice) -> Result<(), String> {
    if app.state::<AppState>().live.withholds(&notice.body) {
        return Ok(());
    }
    app.notification()
        .builder()
        .title(&notice.title)
        .body(&notice.body)
        .show()
        .map_err(|e| e.to_string())?;
    opening_posted(app, notice);
    Ok(())
}

/// Tells the core that a notice about a path that opened is posted: until
/// then the opening is not on its record, and it is said again. Nothing
/// to tell for any other notice.
pub(crate) fn opening_posted(app: &tauri::AppHandle, notice: &Notice) {
    let (Some(wallet_id), false) = (notice.wallet_id.clone(), notice.opened.is_empty()) else {
        return;
    };
    let app = app.clone();
    let opened = notice.opened.clone();
    tauri::async_runtime::spawn(async move {
        let manager = &app.state::<AppState>().manager;
        if let Err(error) = manager.timelock_posted(&wallet_id, &opened).await {
            eprintln!("gerfaut: a path that opened was said and could not be recorded: {error}");
        }
    });
}

/// Posts a toast with a tag of its payment, or of its wallet's
/// timelocks, which the next notice about it replaces: see
/// [`crate::toast`].
#[cfg(windows)]
pub(crate) fn post(app: &tauri::AppHandle, notice: &Notice) -> Result<(), String> {
    crate::toast::post(app, notice)
}

/// Posts to the notification server directly, through notify-rust, the
/// library the plugin posts with on Linux: the plugin drops the id. A
/// notice about a payment the server may still show carries the id the
/// server gave that one, and the server replaces it in place; so does
/// the next notice about the timelocks of a wallet. The server
/// is waited for on a thread of its own, never by the caller, and a
/// notice it refuses is dropped, as the plugin does, except that a path
/// opened, which the core then says again.
#[cfg(target_os = "linux")]
pub(crate) fn post(app: &tauri::AppHandle, notice: &Notice) -> Result<(), String> {
    let app = app.clone();
    let notice = notice.clone();
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let shown = || {
            state
                .live
                .shown
                .lock()
                .unwrap_or_else(|poisoned| poisoned.into_inner())
        };
        let replaces = shown().replaced_by(&notice);
        let mut notification = notify_rust::Notification::new();
        notification
            .summary(&notice.title)
            .body(&notice.body)
            .auto_icon();
        if let Some(server_id) = replaces {
            notification.id(server_id);
        }
        if let Ok(handle) = notification.show() {
            opening_posted(&app, &notice);
            let body = notice.body.clone();
            shown().keep(notice, handle);
            // Written before the amounts were hidden, shown after.
            if state.live.withholds(&body) {
                state.live.withdraw_amounts();
            }
        }
    });
    Ok(())
}

/// What one wallet's news amounts to, as it may be posted now. Nothing
/// once the alerts are off: a watch being stopped still hands out what
/// it held, and that is dropped rather than said to someone who just
/// turned them off. Otherwise the text is read against the vault and
/// the lock as they are at this moment, within the budget the core
/// keeps.
async fn notices_for(state: &AppState, wallet_id: &str, held: &Held) -> Vec<Notice> {
    if !enabled(&state.manager).await {
        return Vec::new();
    }
    let context = context(state).await;
    state.manager.notices(wallet_id, held, &context).await
}

/// Posts what one wallet's sync amounts to. A notification that cannot
/// be posted is not a failed sync: it is dropped, quietly.
async fn announce(app: &tauri::AppHandle, wallet_id: &str, held: &Held) {
    let state = app.state::<AppState>();
    for notice in &notices_for(&state, wallet_id, held).await {
        let _ = post(app, notice);
    }
}

/// Claims what a sync asked for by hand found, and announces it. The
/// record is the one the watch claims from, so neither says what the
/// other said, and the core already leaves out a wallet's first sync,
/// which is an import rather than news. The claim is made even with
/// the alerts off, and what it hands out is then dropped on purpose:
/// what was seen with them off is not news the day they are turned on.
///
/// A claim that fails takes nothing: the news stays in the vault for
/// the next claim of that wallet. So it is said on stderr, and tried
/// again a few times in the background rather than left to a sync that
/// may not come before the core forgets it.
pub(crate) async fn announce_report(app: &tauri::AppHandle, report: &SyncReport) {
    if claim_and_announce(app, report).await {
        return;
    }
    let app = app.clone();
    let report = report.clone();
    tauri::async_runtime::spawn(async move {
        for delay in CLAIM_RETRIES {
            tokio::time::sleep(delay).await;
            if claim_and_announce(&app, &report).await {
                return;
            }
        }
    });
}

/// Waits before a failed claim is tried again.
const CLAIM_RETRIES: [Duration; 3] = [
    Duration::from_secs(30),
    Duration::from_secs(120),
    Duration::from_secs(600),
];

/// One claim of a wallet's news, announced when the alerts are on.
/// False when the claim failed and the news is still waiting.
async fn claim_and_announce(app: &tauri::AppHandle, report: &SyncReport) -> bool {
    let state = app.state::<AppState>();
    let claimed = match state.manager.claim_announcements(report).await {
        Ok(claimed) => claimed,
        Err(error) => {
            eprintln!(
                "gerfaut: what a sync found could not be claimed and waits in the vault \
                 for the next claim: {error}"
            );
            return false;
        }
    };
    if !claimed.is_empty() {
        let held: Held = claimed.into_iter().collect();
        announce(app, &report.wallet_id, &held).await;
    }
    true
}

/// The timelocks to announce now, as they may be posted now: the core
/// decides what is due and records it as said, nothing while the switch
/// is off, and the text is read against the lock as it is at this
/// moment. A vault that cannot record it says nothing, and what was due
/// waits for the next call.
async fn timelock_notices(state: &AppState) -> Vec<Notice> {
    let context = context(state).await;
    match state.manager.timelock_notices(&context).await {
        Ok(notices) => notices,
        Err(error) => {
            eprintln!("gerfaut: the timelocks due wait for the next look: {error}");
            Vec::new()
        }
    }
}

/// Posts the timelocks that came near, reached a reminder or opened.
/// Called after every sync, at launch and every hour, behind the lock
/// too: said there, they name neither wallet nor path.
pub(crate) async fn announce_timelocks(app: &tauri::AppHandle) {
    let state = app.state::<AppState>();
    let _one_at_a_time = state.live.timelocks.lock().await;
    for notice in &timelock_notices(&state).await {
        let _ = post(app, notice);
    }
}

/// The wallets to sync now so that their timelocks are said in time:
/// those of `with_timelocks` last synced over [`TIMELOCKS_STALE`] ago.
/// None with the switch off, nor while the watch follows them, which
/// syncs them itself. A wallet never synced is left to its import.
fn to_resync(
    notifies: bool,
    watch: WatchState,
    with_timelocks: &[String],
    wallets: &[WalletMeta],
    now: u64,
) -> Vec<String> {
    if !notifies || follows(watch) {
        return Vec::new();
    }
    wallets
        .iter()
        .filter(|wallet| with_timelocks.contains(&wallet.id))
        .filter(|wallet| {
            wallet
                .last_sync
                .as_ref()
                .is_some_and(|stamp| now.saturating_sub(stamp.at) > TIMELOCKS_STALE.as_secs())
        })
        .map(|wallet| wallet.id.clone())
        .collect()
}

/// Whether the watch has a server to follow the wallets on. Turned on
/// with none, it syncs nothing.
fn follows(state: WatchState) -> bool {
    match state {
        WatchState::Connected | WatchState::Polling => true,
        WatchState::Off | WatchState::Connecting | WatchState::Reconnecting => false,
    }
}

/// [`to_resync`] against the vault and the watch as they are now, on
/// the network in use.
async fn stale_timelocks(state: &AppState) -> Vec<String> {
    let notifies = timelocks_enabled(&state.manager).await;
    let watch = state.manager.live_status().await.state;
    let network = state.manager.settings().await.active_network;
    let with_timelocks = state.manager.wallets_with_timelocks(network).await;
    let wallets = state.manager.list_wallets(Some(network)).await;
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .unwrap_or_default()
        .as_secs();
    to_resync(notifies, watch, &with_timelocks, &wallets, now)
}

/// Syncs the wallets whose timelocks were read too long ago, one after
/// the other. What a sync finds is claimed as after any other, and the
/// window is told as when the watch syncs. A failure is left for the
/// next hour: nobody asked for this sync.
async fn resync_timelocks(app: &tauri::AppHandle) {
    let state = app.state::<AppState>();
    for id in stale_timelocks(&state).await {
        // A sync can take minutes: the switch, the watch, or a sync asked
        // for meanwhile may have settled the rest.
        if !stale_timelocks(&state).await.contains(&id) {
            continue;
        }
        let Ok(report) = state.manager.sync_wallet(&id).await else {
            continue;
        };
        announce_report(app, &report).await;
        if !state.is_locked() {
            let _ = app.emit(EVENT_WALLET_SYNCED, WalletSignal { wallet_id: id });
        }
    }
}

/// Whether an hour went by on the wall clock, which counts the time a
/// machine slept, as timers do not all do. A clock set back is taken for
/// one: it costs one more look.
fn timelocks_due(last: SystemTime, now: SystemTime) -> bool {
    now.duration_since(last)
        .map_or(true, |elapsed| elapsed >= TIMELOCKS_EVERY)
}

/// Says the timelocks due at launch, then every hour for as long as the
/// process runs, window minimised or locked included. The launch syncs
/// nothing here: the window does, once it is open.
pub(crate) async fn keep_timelocks(app: tauri::AppHandle) {
    announce_timelocks(&app).await;
    let mut last = SystemTime::now();
    loop {
        tokio::time::sleep(CLOCK_EVERY).await;
        let now = SystemTime::now();
        if !timelocks_due(last, now) {
            continue;
        }
        last = now;
        resync_timelocks(&app).await;
        announce_timelocks(&app).await;
    }
}

/// Reads the events until the watch stops.
async fn run(app: tauri::AppHandle, mut events: LiveEvents) {
    while let Some(event) = events.next().await {
        let outcome = app.state::<AppState>().live.announcer().on_event(event);
        if let Some((wallet_id, held)) = outcome.announce {
            announce(&app, &wallet_id, &held).await;
        }
        let Some(signal) = outcome.signal else {
            continue;
        };
        // Behind the lock the window is told nothing of a wallet, not
        // even that one moved: it reads everything again at the unlock.
        let locked = app.state::<AppState>().is_locked();
        let synced = matches!(signal, Signal::WalletSynced { .. });
        match signal {
            Signal::Status => {
                let _ = app.emit(EVENT_STATUS, ());
            }
            Signal::WalletSynced { wallet_id } if !locked => {
                let _ = app.emit(EVENT_WALLET_SYNCED, WalletSignal { wallet_id });
            }
            Signal::SyncFailed {
                wallet_id,
                message,
                kind,
            } if !locked => {
                let _ = app.emit(
                    EVENT_SYNC_FAILED,
                    FailureSignal {
                        wallet_id,
                        message,
                        kind: kind.as_str(),
                    },
                );
            }
            Signal::WalletSynced { .. } | Signal::SyncFailed { .. } => {}
        }
        if synced {
            announce_timelocks(&app).await;
        }
    }
}

#[derive(Debug, Clone, Serialize)]
struct WalletSignal {
    wallet_id: String,
}

/// A sync the watch ran that failed: the core's words, and its code, which
/// the window picks its sentence on, as it does for a command's failure.
#[derive(Debug, Clone, Serialize)]
struct FailureSignal {
    wallet_id: String,
    message: String,
    kind: &'static str,
}

/// Starts or stops the watch so that it matches the preference. Called
/// at launch, and whenever the preference may have moved. The settings
/// and the wallets change under a running watch without a call: the
/// core follows the backend, the network, Tor and the wallet list.
pub(crate) async fn apply(app: &tauri::AppHandle) {
    let state = app.state::<AppState>();
    // The preference is read under the lock: two calls that race, the
    // one at launch and a switch turned off, would otherwise leave the
    // watch running on the older reading.
    let mut task = state.live.task.lock().await;
    let wanted = enabled(&state.manager).await;
    match (wanted, task.is_some()) {
        (true, false) => {
            if let Ok(events) = state.manager.live_start().await {
                // Each run starts with nothing held.
                *state.live.announcer() = Announcer::default();
                *task = Some(tauri::async_runtime::spawn(run(app.clone(), events)));
                let _ = app.emit(EVENT_STATUS, ());
            }
        }
        (false, true) => {
            state.manager.live_stop().await;
            // The receiver closed with the watch; the task ends on its
            // own, having posted what it held.
            task.take();
            let _ = app.emit(EVENT_STATUS, ());
        }
        _ => {}
    }
}

/// The longest the process lives once it is asked to exit, whatever
/// is still in flight: a sync waiting on a server that does not answer,
/// a name lookup, a notification the system is slow to take.
pub(crate) const EXIT_GRACE: Duration = Duration::from_secs(2);
/// How long quitting waits for the watch to let go. The core returns
/// at once; this only bounds a surprise.
const STOP_BUDGET: Duration = Duration::from_millis(500);

/// Set once the process is on its way out.
static EXITING: AtomicBool = AtomicBool::new(false);

/// Stops the watch on the way out, and makes sure the way out takes at
/// most [`EXIT_GRACE`]. Called when the last window closes and again
/// as the event loop ends; the second call finds nothing left to do.
///
/// The watch closes its connection and abandons its syncs at once. The
/// watchdog is for everything else: the process leaves with exit code
/// 0 when the grace is over, and the vault loses nothing to it, since
/// every write lands whole or not at all.
pub(crate) fn shutdown(app: &tauri::AppHandle) {
    if !EXITING.swap(true, Ordering::SeqCst) {
        std::thread::spawn(|| {
            std::thread::sleep(EXIT_GRACE);
            eprintln!("gerfaut: still running {EXIT_GRACE:?} after the exit request, ending now");
            std::process::exit(0);
        });
    }
    if let Some(state) = app.try_state::<AppState>() {
        tauri::async_runtime::block_on(async {
            let _ = tokio::time::timeout(STOP_BUDGET, state.manager.live_stop()).await;
        });
    }
}

/// Watches the wall clock for the jump a sleeping machine leaves, and
/// has the connection checked at once when it sees one: timers do not
/// all count the time asleep, and a socket can die in it unnoticed.
pub(crate) async fn keep_time(app: tauri::AppHandle) {
    let mut last = SystemTime::now();
    loop {
        tokio::time::sleep(CLOCK_EVERY).await;
        let now = SystemTime::now();
        // A clock set backwards reads as no time at all; forwards, as
        // a sleep, which costs one ping.
        let elapsed = now.duration_since(last).unwrap_or_default();
        last = now;
        if elapsed >= CLOCK_JUMP
            && let Some(state) = app.try_state::<AppState>()
        {
            state.manager.live_tick().await;
        }
    }
}

/// What Settings › Notifications shows about the watch.
#[derive(Debug, Clone, Serialize)]
pub struct LiveStatus {
    /// The preference is on, so a watch should be running.
    pub enabled: bool,
    pub status: WatchStatus,
}

/// Where the watch stands. Behind the lock it answers nothing: the
/// status names the server.
#[tauri::command]
pub async fn live_status(state: tauri::State<'_, AppState>) -> CommandResult<LiveStatus> {
    state.unlocked()?;
    Ok(LiveStatus {
        enabled: enabled(&state.manager).await,
        status: state.manager.live_status().await,
    })
}

/// What the watch takes on any server and on the user's own node, for
/// the words under "This is my node". The same for everyone, so it
/// answers behind the lock too.
#[tauri::command]
pub fn live_limits() -> WatchLimitsChoice {
    WatchLimitsChoice::CURRENT
}

/// Posts one notification with fixed words, so the person can see
/// whether the system shows them at all. The desktop platforms report
/// every permission as granted; this is the only honest check. It is
/// the one way the window has to make the system ring, so it draws on
/// the budget of the transaction alerts, which the core keeps: a page
/// gone wrong cannot flood with it. Behind the lock it posts nothing,
/// like every other command that reaches the state.
#[tauri::command]
pub async fn send_test_notification(
    app: tauri::AppHandle,
    state: tauri::State<'_, AppState>,
) -> CommandResult<()> {
    state.unlocked()?;
    let Some(notice) = state.manager.test_notice() else {
        return Err(CommandError::new(
            "notification",
            "too many notifications in the last minute; try again shortly",
        ));
    };
    post(&app, &notice).map_err(|message| CommandError::new("notification", message))
}

#[cfg(test)]
mod tests {
    use super::*;
    use gerfaut_core::live::LiveTx;
    use gerfaut_core::live::notice::{NoticeId, NoticeKind};
    use gerfaut_core::store::{TxStage, VaultKey};
    use gerfaut_core::wallet::snapshot::{BalanceSnapshot, NewTx};

    /// The change that turns the alerts on or off.
    fn alerts(on: bool) -> gerfaut_core::prefs::PreferencesChange {
        gerfaut_core::prefs::PreferencesChange {
            notify_new_tx: Some(on),
            ..Default::default()
        }
    }

    fn tx(wallet_id: &str, txid: &str, stage: TxStage) -> LiveTx {
        LiveTx {
            wallet_id: wallet_id.to_owned(),
            txid: txid.to_owned(),
            net_sats: 1_000,
            stage,
            replaces: None,
        }
    }

    fn report(wallet_id: &str, new_txs: Vec<NewTx>, confirmed_txs: Vec<NewTx>) -> SyncReport {
        SyncReport {
            wallet_id: wallet_id.to_owned(),
            new_tx_count: new_txs.len() as u32,
            new_txs,
            confirmed_txs,
            balance: BalanceSnapshot::default(),
            tip_height: 0,
            took_ms: 0,
            backend: "example.invalid".to_owned(),
        }
    }

    fn new_tx(txid: &str, confirmed: bool) -> NewTx {
        NewTx {
            txid: txid.to_owned(),
            net_sats: 1_000,
            confirmed,
        }
    }

    /// The stream as the core sends it: a wallet's transactions, then
    /// the end of its sync. Nothing is said before the sync is over,
    /// and then everything at once, per wallet.
    #[test]
    fn transactions_are_held_until_their_wallet_is_synced() {
        let mut announcer = Announcer::default();
        for i in 0..5 {
            let outcome = announcer.on_event(LiveEvent::Transaction(tx(
                "w1",
                &format!("a{i}"),
                TxStage::Mempool,
            )));
            assert_eq!(outcome, Outcome::default());
        }
        announcer.on_event(LiveEvent::Transaction(tx("w2", "b0", TxStage::Confirmed)));

        let outcome = announcer.on_event(LiveEvent::WalletSynced {
            report: report("w1", vec![], vec![]),
        });
        let (wallet_id, held) = outcome.announce.expect("w1 has something to say");
        assert_eq!(wallet_id, "w1");
        assert_eq!(held.first.len(), 3);
        assert_eq!(held.more, 2);
        assert_eq!(
            outcome.signal,
            Some(Signal::WalletSynced {
                wallet_id: "w1".to_owned()
            })
        );

        // The other wallet's is still held, and said once.
        let outcome = announcer.on_event(LiveEvent::WalletSynced {
            report: report("w2", vec![], vec![]),
        });
        assert_eq!(outcome.announce.map(|(_, held)| held.first.len()), Some(1));
        let again = announcer.on_event(LiveEvent::WalletSynced {
            report: report("w2", vec![], vec![]),
        });
        assert_eq!(again.announce, None);
    }

    #[test]
    fn a_sync_with_nothing_new_refreshes_and_says_nothing() {
        let mut announcer = Announcer::default();
        let outcome = announcer.on_event(LiveEvent::WalletSynced {
            report: report("w1", vec![], vec![]),
        });
        assert_eq!(outcome.announce, None);
        assert!(matches!(outcome.signal, Some(Signal::WalletSynced { .. })));

        assert_eq!(
            announcer.on_event(LiveEvent::NewBlock { height: 1 }),
            Outcome::default()
        );
        assert_eq!(
            announcer
                .on_event(LiveEvent::Status(WatchStatus::default()))
                .signal,
            Some(Signal::Status)
        );
    }

    #[test]
    fn a_failed_sync_drops_what_was_held_for_it() {
        let mut announcer = Announcer::default();
        announcer.on_event(LiveEvent::Transaction(tx("w1", "a", TxStage::Mempool)));
        let outcome = announcer.on_event(LiveEvent::SyncFailed {
            wallet_id: "w1".to_owned(),
            message: "timed out".to_owned(),
            kind: ErrorCode::FalseProof,
        });
        assert_eq!(outcome.announce, None);
        assert_eq!(
            outcome.signal,
            Some(Signal::SyncFailed {
                wallet_id: "w1".to_owned(),
                message: "timed out".to_owned(),
                kind: ErrorCode::FalseProof,
            })
        );
        let later = announcer.on_event(LiveEvent::WalletSynced {
            report: report("w1", vec![], vec![]),
        });
        assert_eq!(later.announce, None);
    }

    /// A wallet that is removed while its sync is held leaves nothing
    /// to announce, and the wallets that stay keep what they hold.
    #[test]
    fn a_removed_wallet_leaves_nothing_held() {
        let alerts = LiveAlerts::default();
        let hold = |wallet_id: &str, txid: &str| {
            alerts.announcer().on_event(LiveEvent::Transaction(tx(
                wallet_id,
                txid,
                TxStage::Mempool,
            )));
        };
        hold("w1", "a");
        hold("w2", "b");
        alerts.forget_wallet("w1");

        let synced = |wallet_id: &str| {
            alerts.announcer().on_event(LiveEvent::WalletSynced {
                report: report(wallet_id, vec![], vec![]),
            })
        };
        assert_eq!(synced("w1").announce, None);
        assert_eq!(
            synced("w2").announce.map(|(_, held)| held.first.len()),
            Some(1)
        );
    }

    /// A notice shown on the server, as the tests know it: its id, and
    /// whether it was closed.
    #[cfg(target_os = "linux")]
    #[derive(Debug, PartialEq, Eq)]
    struct Shows(u32);

    #[cfg(target_os = "linux")]
    impl ServerId for Shows {
        fn server_id(&self) -> u32 {
            self.0
        }
    }

    /// A removed wallet's notices, those of a payment and the lines that
    /// count the rest of a sync, are handed over to be closed; the
    /// others stay, and a later notice of a payment that stays still
    /// replaces its pending one.
    #[cfg(target_os = "linux")]
    #[test]
    fn a_removed_wallet_has_its_notices_closed_and_no_others() {
        let id = |wallet_id: &str, txid: &str| NoticeId {
            wallet_id: wallet_id.to_owned(),
            txid: txid.to_owned(),
        };
        let mut shown: Shown<Shows> = Shown::default();
        shown.remember(Some(id("w1", "a")), Some("w1"), Shows(11));
        shown.remember(Some(id("w1", "b")), Some("w1"), Shows(12));
        shown.remember(None, Some("w1"), Shows(13));
        shown.remember(Some(id("w2", "a")), Some("w2"), Shows(21));
        shown.remember(None, Some("w2"), Shows(22));
        // The line that says more is waiting names no wallet: not kept.
        shown.remember(None, None, Shows(99));

        let mut closing = shown.forget_wallet("w1");
        closing.sort_by_key(|handle| handle.0);
        assert_eq!(closing, vec![Shows(11), Shows(12), Shows(13)]);
        assert_eq!(shown.server_id(&id("w1", "a")), None);
        assert_eq!(shown.server_id(&id("w2", "a")), Some(21));
        assert_eq!(shown.forget_wallet("w2").len(), 2);
        assert_eq!(shown.forget_wallet("w1"), Vec::<Shows>::new());
    }

    #[cfg(target_os = "linux")]
    fn notice(kind: NoticeKind, id: Option<NoticeId>, wallet_id: Option<&str>) -> Notice {
        Notice {
            title: "Cold storage".to_owned(),
            body: "Recovery opens in about 12 days".to_owned(),
            kind,
            id,
            wallet_id: wallet_id.map(str::to_owned),
            opened: Vec::new(),
            behind: 0,
        }
    }

    /// The next notice about the timelocks of a wallet takes the place
    /// of the last one, and of no other: not of another wallet's, nor of
    /// a payment's of the same wallet, which keeps its own.
    #[cfg(target_os = "linux")]
    #[test]
    fn a_timelock_notice_replaces_that_wallets_last_one_only() {
        let timelock = |wallet_id: &str| notice(NoticeKind::Timelock, None, Some(wallet_id));
        let payment = notice(
            NoticeKind::Transaction,
            Some(NoticeId {
                wallet_id: "w1".to_owned(),
                txid: "a".to_owned(),
            }),
            Some("w1"),
        );
        let mut shown: Shown<Shows> = Shown::default();
        shown.keep(payment.clone(), Shows(1));
        assert_eq!(shown.replaced_by(&timelock("w1")), None);
        shown.keep(timelock("w1"), Shows(2));
        shown.keep(timelock("w2"), Shows(3));
        assert_eq!(shown.replaced_by(&timelock("w1")), Some(2));
        assert_eq!(shown.replaced_by(&timelock("w2")), Some(3));
        assert_eq!(shown.replaced_by(&payment), Some(1));
        shown.keep(timelock("w1"), Shows(4));
        assert_eq!(shown.replaced_by(&timelock("w1")), Some(4));

        // The line that says more are waiting names no wallet: it takes
        // no one's place, and is not kept.
        let more = notice(NoticeKind::Timelock, None, None);
        assert_eq!(shown.replaced_by(&more), None);
        shown.keep(more.clone(), Shows(9));
        assert_eq!(shown.replaced_by(&more), None);

        // One that can wait stands beside those that press.
        let waits = Notice {
            behind: 2,
            ..timelock("w1")
        };
        assert_eq!(shown.replaced_by(&waits), None);
        shown.keep(waits.clone(), Shows(6));
        assert_eq!(shown.replaced_by(&waits), Some(6));
        assert_eq!(shown.replaced_by(&timelock("w1")), Some(4));

        // Removed, the wallet takes its notices along.
        let mut closing = shown.forget_wallet("w1");
        closing.sort_by_key(|handle| handle.0);
        assert_eq!(closing, vec![Shows(1), Shows(4), Shows(6)]);
        assert_eq!(shown.replaced_by(&timelock("w1")), None);
        assert_eq!(shown.replaced_by(&timelock("w2")), Some(3));

        for i in 0..(MAX_SHOWN * 2) {
            shown.keep(timelock(&format!("many{i}")), Shows(5));
            assert!(shown.timelocks.len() <= MAX_SHOWN);
        }
    }

    /// A wallet last synced at `synced`, or never. The BIP 173 example
    /// address: public.
    fn wallet_synced(id: &str, synced: Option<u64>) -> WalletMeta {
        serde_json::from_value(serde_json::json!({
            "id": id,
            "name": "Vault",
            "icon": "wallet",
            "network": "signet",
            "kind": { "type": "single_address", "address": "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx" },
            "recognized_as": "address",
            "created_at": 1,
            "gap_limit": 20,
            "scan_gap": 20,
            "labels": {},
            "last_sync": synced.map(|at| serde_json::json!({
                "at": at,
                "tip_height": 1,
                "backend": "example.invalid",
            })),
            "cached": {
                "balance": BalanceSnapshot::default(),
                "tx_count": 0,
            },
        }))
        .unwrap()
    }

    /// The app syncs by itself what its timelock alerts would otherwise
    /// go quiet on, and nothing else: past twelve hours, wallets with a
    /// timelock, the switch on and no watch to do it, one that reaches no
    /// server included.
    #[test]
    fn stale_wallets_with_timelocks_are_synced_when_nothing_else_does() {
        const HOUR: u64 = 3_600;
        let now = 1_000 * HOUR;
        let wallets = [
            wallet_synced("old", Some(now - 13 * HOUR)),
            wallet_synced("just", Some(now - 12 * HOUR)),
            wallet_synced("fresh", Some(now - HOUR)),
            wallet_synced("never", None),
            wallet_synced("ahead", Some(now + HOUR)),
            wallet_synced("plain", Some(now - 100 * HOUR)),
            wallet_synced("older", Some(now - 40 * HOUR)),
        ];
        let with_timelocks: Vec<String> = ["old", "just", "fresh", "never", "ahead", "older"]
            .map(str::to_owned)
            .to_vec();
        for watch in [
            WatchState::Off,
            WatchState::Connecting,
            WatchState::Reconnecting,
        ] {
            assert_eq!(
                to_resync(true, watch, &with_timelocks, &wallets, now),
                ["old", "older"],
                "{watch:?}"
            );
            assert!(to_resync(false, watch, &with_timelocks, &wallets, now).is_empty());
        }
        for watch in [WatchState::Connected, WatchState::Polling] {
            assert!(to_resync(true, watch, &with_timelocks, &wallets, now).is_empty());
        }
    }

    #[test]
    fn timelocks_are_read_again_every_hour_of_the_clock() {
        let last = UNIX_EPOCH + Duration::from_secs(1_000_000);
        assert!(!timelocks_due(last, last + Duration::from_secs(3_599)));
        assert!(timelocks_due(last, last + Duration::from_secs(3_600)));
        // A machine that slept two days, and a clock set back.
        assert!(timelocks_due(last, last + Duration::from_secs(172_800)));
        assert!(timelocks_due(last, last - Duration::from_secs(60)));
    }

    /// The watch follows the transactions' switch alone: the timelocks'
    /// one holds no connection open.
    #[test]
    fn the_timelock_switch_starts_no_watch() {
        let dir = tempfile::tempdir().unwrap();
        let runtime = tokio::runtime::Runtime::new().unwrap();
        let manager = WalletManager::open(dir.path(), VaultKey::Raw([7u8; 32])).unwrap();
        assert!(!runtime.block_on(timelocks_enabled(&manager)));
        runtime
            .block_on(
                manager.set_preferences(gerfaut_core::prefs::PreferencesChange {
                    notify_timelocks: Some(true),
                    ..Default::default()
                }),
            )
            .unwrap();
        assert!(runtime.block_on(timelocks_enabled(&manager)));
        assert!(!runtime.block_on(enabled(&manager)));
    }

    /// A flood of wallet ids never grows the map without end.
    #[test]
    fn what_is_held_is_bounded() {
        let mut announcer = Announcer::default();
        for i in 0..(MAX_HELD_WALLETS * 3) {
            announcer.on_event(LiveEvent::Transaction(tx(
                &format!("w{i}"),
                "a",
                TxStage::Mempool,
            )));
            assert!(announcer.held.len() <= MAX_HELD_WALLETS);
        }
    }

    /// A payment no longer coming is held with the rest of its sync and
    /// said with it, never counted into the line of the others.
    #[test]
    fn a_payment_no_longer_coming_is_held_and_said_with_its_sync() {
        let mut announcer = Announcer::default();
        for i in 0..5 {
            announcer.on_event(LiveEvent::Transaction(tx(
                "w1",
                &format!("a{i}"),
                TxStage::Mempool,
            )));
        }
        announcer.on_event(LiveEvent::Transaction(tx("w1", "gone", TxStage::Dropped)));
        let outcome = announcer.on_event(LiveEvent::WalletSynced {
            report: report("w1", vec![], vec![]),
        });
        let (_, held) = outcome.announce.expect("w1 has something to say");
        assert_eq!(held.first.len(), 3);
        assert_eq!(held.more, 2);
        assert_eq!(held.dropped.len(), 1);
        assert_eq!(held.dropped[0].txid, "gone");

        // A sync that found only that still speaks.
        announcer.on_event(LiveEvent::Transaction(tx("w2", "gone", TxStage::Dropped)));
        let outcome = announcer.on_event(LiveEvent::WalletSynced {
            report: report("w2", vec![], vec![]),
        });
        assert!(outcome.announce.is_some());
    }

    /// What a claim hands out is what a sync recorded in the vault, not
    /// what a report lists: a report nobody's sync produced claims
    /// nothing, however many transactions it names.
    #[test]
    fn a_claim_hands_out_only_what_a_sync_recorded() {
        let dir = tempfile::tempdir().unwrap();
        let runtime = tokio::runtime::Runtime::new().unwrap();
        let manager = WalletManager::open(dir.path(), VaultKey::Raw([7u8; 32])).unwrap();
        let forged = report(
            "w1",
            vec![new_tx("aa", false), new_tx("bb", true)],
            vec![new_tx("cc", true)],
        );
        let claimed = runtime
            .block_on(manager.claim_announcements(&forged))
            .unwrap();
        assert!(claimed.is_empty(), "{claimed:?}");
    }

    /// What is posted is decided when it is posted: nothing with the
    /// alerts off, even for news a stopped watch still held; the name
    /// and the amount while unlocked; neither behind the lock.
    #[test]
    fn what_is_posted_follows_the_alerts_and_the_lock() {
        use gerfaut_core::input::ImportOptions;
        use gerfaut_core::network::Network;

        let dir = tempfile::tempdir().unwrap();
        let runtime = tokio::runtime::Runtime::new().unwrap();
        let state = AppState {
            manager: WalletManager::open(dir.path(), VaultKey::Raw([7u8; 32])).unwrap(),
            locked: AtomicBool::new(false),
            live: LiveAlerts::default(),
        };
        // The BIP 173 example address: public, and valid on signet.
        let parsed = gerfaut_core::input::parse_input_with_options(
            "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx",
            &ImportOptions::default(),
        )
        .unwrap();
        let wallet = runtime
            .block_on(
                state
                    .manager
                    .add_wallet("Cold storage", &parsed, Network::Signet),
            )
            .unwrap();
        let held: Held = [tx(&wallet.id, "a", TxStage::Mempool)]
            .into_iter()
            .collect();
        let posted = || runtime.block_on(notices_for(&state, &wallet.id, &held));
        let id = NoticeId {
            wallet_id: wallet.id.clone(),
            txid: "a".to_owned(),
        };

        assert_eq!(posted(), vec![]);

        runtime
            .block_on(state.manager.set_preferences(alerts(true)))
            .unwrap();
        assert_eq!(
            posted(),
            vec![Notice {
                title: "Cold storage".to_owned(),
                body: "Received 0.00001000 BTC · pending".to_owned(),
                kind: NoticeKind::Transaction,
                id: Some(id.clone()),
                wallet_id: Some(wallet.id.clone()),
                opened: Vec::new(),
                behind: 0,
            }]
        );

        state.lock();
        assert_eq!(
            posted(),
            vec![Notice {
                title: "Gerfaut".to_owned(),
                body: "New transaction · pending".to_owned(),
                kind: NoticeKind::Transaction,
                id: Some(id.clone()),
                wallet_id: Some(wallet.id.clone()),
                opened: Vec::new(),
                behind: 0,
            }]
        );

        state.unlock();
        runtime
            .block_on(state.manager.set_preferences(alerts(false)))
            .unwrap();
        assert_eq!(posted(), vec![]);
    }

    /// A transaction held for a wallet that is removed before its sync
    /// ends says nothing: the notice that would name it is never
    /// composed.
    #[test]
    fn a_held_transaction_of_a_removed_wallet_posts_nothing() {
        use gerfaut_core::input::ImportOptions;
        use gerfaut_core::network::Network;

        let dir = tempfile::tempdir().unwrap();
        let runtime = tokio::runtime::Runtime::new().unwrap();
        let state = AppState {
            manager: WalletManager::open(dir.path(), VaultKey::Raw([7u8; 32])).unwrap(),
            locked: AtomicBool::new(false),
            live: LiveAlerts::default(),
        };
        let parsed = gerfaut_core::input::parse_input_with_options(
            "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx",
            &ImportOptions::default(),
        )
        .unwrap();
        let wallet = runtime
            .block_on(
                state
                    .manager
                    .add_wallet("Cold storage", &parsed, Network::Signet),
            )
            .unwrap();
        runtime
            .block_on(state.manager.set_preferences(alerts(true)))
            .unwrap();
        let held: Held = [tx(&wallet.id, "a", TxStage::Mempool)]
            .into_iter()
            .collect();
        let posted = || runtime.block_on(notices_for(&state, &wallet.id, &held));
        assert_eq!(posted().len(), 1, "posted while the wallet is there");

        runtime
            .block_on(state.manager.remove_wallet(&wallet.id))
            .unwrap();
        state.live.forget_wallet(&wallet.id);
        assert_eq!(posted(), vec![]);
    }

    /// The id the server gave a payment's notice is kept for the next
    /// notice of that payment, and what is kept stays bounded.
    #[cfg(target_os = "linux")]
    #[test]
    fn a_payment_keeps_the_server_id_of_its_notice() {
        let id = |i: usize| NoticeId {
            wallet_id: "w".to_owned(),
            txid: format!("t{i}"),
        };
        let mut shown: Shown<Shows> = Shown::default();
        let remember = |shown: &mut Shown<Shows>, i: usize, server_id: u32| {
            shown.remember(Some(id(i)), Some("w"), Shows(server_id));
        };
        assert_eq!(shown.server_id(&id(0)), None);
        remember(&mut shown, 0, 7);
        assert_eq!(shown.server_id(&id(0)), Some(7));
        remember(&mut shown, 0, 9);
        assert_eq!(shown.server_id(&id(0)), Some(9));
        for i in 1..(MAX_SHOWN * 3) {
            remember(&mut shown, i, 1);
            shown.remember(None, Some("w"), Shows(2));
            assert!(shown.payments.len() <= MAX_SHOWN);
            assert!(shown.lines.len() <= MAX_SHOWN);
        }
    }

    /// Hiding the amounts takes the notices that tell one off the
    /// screen, and leaves the rest: a payment said without its amount, a
    /// line that counts the others, a timelock.
    #[cfg(target_os = "linux")]
    #[test]
    fn hiding_the_amounts_takes_out_the_notices_that_tell_one() {
        let mut shown: Shown<Shows> = Shown::default();
        let payment = |txid: &str| NoticeId {
            wallet_id: "w".to_owned(),
            txid: txid.to_owned(),
        };
        let mut post = |kind, id: Option<&str>, body: &str, server_id| {
            let notice = Notice {
                kind,
                id: id.map(payment),
                wallet_id: Some("w".to_owned()),
                title: "Savings".to_owned(),
                body: body.to_owned(),
                opened: Vec::new(),
                behind: 0,
            };
            shown.keep(notice, Shows(server_id));
        };
        let amount = "Received 0.00\u{202f}150\u{202f}000 BTC \u{b7} pending";
        post(NoticeKind::Transaction, Some("a"), amount, 1);
        post(NoticeKind::Dropped, Some("b"), "150 sats", 2);
        let silent = "New transaction \u{b7} pending";
        post(NoticeKind::Transaction, Some("c"), silent, 3);
        // Told, then said again without it.
        post(NoticeKind::Transaction, Some("d"), amount, 4);
        post(NoticeKind::Transaction, Some("d"), silent, 4);
        post(NoticeKind::Transaction, None, "2 more transactions", 5);
        post(NoticeKind::Timelock, None, "Recovery opens soon", 6);
        let mut closing: Vec<u32> = shown
            .take_amounts()
            .iter()
            .map(ServerId::server_id)
            .collect();
        closing.sort_unstable();
        assert_eq!(closing, [1, 2]);
        assert_eq!(shown.server_id(&payment("a")), None);
        assert_eq!(shown.server_id(&payment("c")), Some(3));
        assert_eq!(shown.server_id(&payment("d")), Some(4));
        assert_eq!((shown.lines.len(), shown.timelocks.len()), (1, 1));
    }

    /// Hidden while it was being written, an amount is not shown; what
    /// tells none is, and everything is once amounts are back.
    #[test]
    fn a_notice_written_before_the_amounts_were_hidden_is_withheld() {
        let live = LiveAlerts::default();
        let told = "Received 0.00\u{202f}150\u{202f}000 BTC \u{b7} pending";
        assert!(!live.withholds(told));
        live.hide_amounts(true);
        assert!(live.withholds(told));
        assert!(!live.withholds("New transaction \u{b7} pending"));
        live.hide_amounts(false);
        assert!(!live.withholds(told));
    }

    /// In the core's words, whose figures hold narrow no-break spaces.
    #[test]
    fn an_amount_is_known_by_its_figure_and_its_unit() {
        for told in [
            "Received 0.00\u{202f}150\u{202f}000 BTC \u{b7} confirmed",
            "A pending payment of 150\u{202f}000 sats is no longer coming",
        ] {
            assert!(tells_amount(told), "{told}");
        }
        for silent in [
            "Recovery opens in about 7 days",
            "New transaction \u{b7} pending",
            "Received \u{2022}\u{2022}\u{2022}\u{2022}\u{2022} BTC",
        ] {
            assert!(!tells_amount(silent), "{silent}");
        }
    }

    #[test]
    fn the_watch_follows_the_preference() {
        let dir = tempfile::tempdir().unwrap();
        let runtime = tokio::runtime::Runtime::new().unwrap();
        let manager = WalletManager::open(dir.path(), VaultKey::Raw([7u8; 32])).unwrap();
        assert!(!runtime.block_on(enabled(&manager)));
        runtime
            .block_on(manager.set_preferences(alerts(true)))
            .unwrap();
        assert!(runtime.block_on(enabled(&manager)));
        runtime
            .block_on(manager.set_preferences(alerts(false)))
            .unwrap();
        assert!(!runtime.block_on(enabled(&manager)));
    }
}
