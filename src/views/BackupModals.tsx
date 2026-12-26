import { clsx } from "clsx";
import { Eye, EyeOff } from "lucide-react";
import type { Ref } from "react";
import { useEffect, useRef, useState } from "react";
import { AnimatedQr } from "../components/AnimatedQr";
import { Button, IconButton } from "../components/Button";
import { Modal } from "../components/Modal";
import { ScanQrModal } from "../components/ScanQrModal";
import type {
  BackupBundle,
  BackupPreview,
  BackupWalletPreview,
  CaughtUpWallet,
  ImportReport,
  Network,
  WalletMeta,
} from "../lib/ipc";
import { PRIVATE_KEY_NOT_A_BACKUP, ipc, isCommandError, isKind, plainMessage } from "../lib/ipc";
import { NETWORK_LABEL, formatTimestamp } from "../lib/format";
import {
  backupFilename,
  formatBytes,
  useExportBackup,
  useImportBackup,
  usePreviewBackup,
} from "../state/backup";
import { useSyncAll } from "../state/queries";
import { useUi } from "../state/store";
import { FieldLabel, Segmented, Toggle } from "./settings/primitives";
import { sentence } from "../lib/sentence";
import { alertsSummary, ownAlertsWords } from "../lib/timelocks";

/** What a restore says when the backup does not open, by the core's
    code. The cipher cannot tell a wrong password from a file altered
    under its seal, so the first sentence names both. */
const WRONG_PASSWORD = "Wrong password, or the file is damaged.";
const NOT_A_BACKUP = "This is not a Gerfaut backup, or it is damaged.";
const NEWER_BACKUP =
  "This backup was made with a newer version of Gerfaut. Update Gerfaut to open it.";

/** What "Apply node settings" would actually put in place: the server
    every wallet of a network would then talk to, and the Electrum
    certificates a restore would pin without asking again.

    A backup is a file someone can be handed. Agreeing to a toggle that
    only said "replaces your backend choice" meant agreeing to a server
    and a pinned certificate nobody had read — every address of every
    wallet on that network, to whoever wrote the file. Shown, it is a
    choice; hidden, it was a trap. */
/** The wallets a restore left out because the core cannot watch them:
    those the preview marked, which the screen never asks for, and any
    the core left out of a restore of every wallet. */
function leftOut(preview: BackupPreview | null, report: ImportReport): string[] {
  // A wallet without a name, which is one reason to refuse it, goes by
  // its place in the backup.
  const called = (wallet: { index: number; name: string }) =>
    wallet.name.trim() || `wallet ${wallet.index + 1}`;
  const names = (preview?.wallets ?? [])
    .filter((wallet) => !wallet.already_watched && wallet.refused)
    .map(called);
  for (const wallet of report.refused ?? []) {
    if (!names.includes(called(wallet))) names.push(called(wallet));
  }
  return names;
}

/** "1 left out: Handed over", "2 left out", or nothing. */
function leftOutWords(names: string[]): string {
  if (names.length === 0) return "";
  return names.length === 1 ? `1 left out: ${names[0]}` : `${names.length} left out`;
}

/** "Travel moved up to index 9", "2 wallets moved up", or nothing. */
function caughtUpWords(wallets: CaughtUpWallet[]): string {
  if (wallets.length === 0) return "";
  const [only] = wallets;
  return wallets.length === 1
    ? `${only.name} moved up to index ${only.last_receive_index}`
    : `${wallets.length} wallets moved up`;
}

/** What a restore did, each part said only when it happened: one that
    only brought watched wallets up restored none. */
function restoredWords(report: ImportReport, elsewhere: boolean, left: string[]): string {
  const { added } = report;
  const count = added.length === 1 ? "1 wallet restored" : `${added.length} wallets restored`;
  const where = elsewhere ? ` on ${NETWORK_LABEL[added[0].network]}` : "";
  const settings = added.length > 0 ? "settings applied" : "Settings applied";
  const parts = [
    added.length > 0 ? `${count}${where}` : "",
    report.settings_applied ? settings : "",
    caughtUpWords(report.caught_up ?? []),
    leftOutWords(left),
  ];
  return parts.filter(Boolean).join(" · ") || "Nothing to restore";
}

/** Whether a restore moves a wallet this vault watches already, which
    it does whichever wallets are chosen. */
function movesUp(wallet: BackupWalletPreview): boolean {
  return wallet.already_watched && (wallet.last_receive_index ?? null) !== null;
}

/** What the restore button does, or null when no restore can do a thing
    here, whatever is ticked. It is `ready` when pressing it changes
    something. */
function restoreAction(
  preview: BackupPreview,
  chosen: number,
  applySettings: boolean,
): { label: string; ready: boolean } | null {
  if (chosen > 0) {
    return { label: chosen === 1 ? "Restore 1 wallet" : `Restore ${chosen} wallets`, ready: true };
  }
  if (preview.wallets.some(movesUp)) {
    return { label: "Update receive addresses", ready: true };
  }
  if (applySettings) return { label: "Apply node settings", ready: true };
  if (preview.wallets.every(outOfReach)) return null;
  return { label: "Restore 0 wallets", ready: false };
}

/** Said above a list with no wallet left to add: what a restore still
    does, or that it has nothing to do. */
function nothingToAddWords(preview: BackupPreview): string | null {
  const { wallets } = preview;
  if (wallets.length === 0 || !wallets.every(outOfReach)) return null;
  if (wallets.some(movesUp)) {
    return "No wallet to add. This only updates the receive addresses of wallets you already watch, as listed below.";
  }
  if (wallets.some((wallet) => wallet.already_watched)) {
    return "Nothing to restore. The wallets Gerfaut can watch are already here and up to date.";
  }
  return "Gerfaut cannot watch any wallet in this backup.";
}

/** Where a restore leaves the receive addresses of a wallet, when it
    moves them: the addresses the backup's device handed out, never
    offered as new again. */
function receiveWords(wallet: BackupWalletPreview): string | null {
  const last = wallet.last_receive_index ?? null;
  if (last === null) return null;
  return wallet.already_watched
    ? `Restoring moves its receive addresses up to index ${last}.`
    : `Its receive addresses go on after index ${last}.`;
}

/** A wallet the restore leaves alone: one this vault watches already,
    or one the core refuses. An older core sends no `refused`. */
function outOfReach(wallet: BackupWalletPreview): boolean {
  return wallet.already_watched || Boolean(wallet.refused);
}

function SettingsPreview({ preview }: { preview: BackupPreview }) {
  const { backends, electrum_hosts: hosts } = preview;
  const gapLimit = preview.gap_limit;
  const alerts = preview.timelock_alerts ?? null;
  if (backends.length === 0 && hosts.length === 0 && gapLimit === null && alerts === null) {
    return null;
  }
  const inTheClear = backends.some((entry) => entry.cleartext);
  const leavingTor = backends
    .filter((entry) => entry.leaves_tor)
    .map((entry) => NETWORK_LABEL[entry.network]);
  return (
    <div className="rounded-md bg-sunken px-3 py-2.5">
      <dl className="flex flex-col gap-1.5">
        {backends.map((entry) => (
          <div key={entry.network} className="flex flex-wrap items-baseline gap-x-2">
            <dt className="font-ui text-xs text-muted">{NETWORK_LABEL[entry.network]}</dt>
            <dd className="min-w-0 break-all text-xs">
              <span className="selectable font-data text-text">{entry.backend}</span>
              {entry.cleartext && <span className="font-ui text-muted"> · in the clear</span>}
              {entry.leaves_tor && <span className="font-ui text-muted"> · without Tor</span>}
              {entry.own_node && <span className="font-ui text-muted"> · own node</span>}
            </dd>
          </div>
        ))}
        {gapLimit !== null && (
          <div className="flex flex-wrap items-baseline gap-x-2">
            <dt className="font-ui text-xs text-muted">Gap limit</dt>
            <dd className="tabular font-ui text-xs text-text">{gapLimit}</dd>
          </div>
        )}
        {alerts !== null && (
          <div className="flex flex-wrap items-baseline gap-x-2">
            <dt className="font-ui text-xs text-muted">Timelock alerts</dt>
            <dd className="tabular min-w-0 font-ui text-xs text-text">{alertsSummary(alerts)}</dd>
          </div>
        )}
        {hosts.length > 0 && (
          <div className="flex flex-wrap items-baseline gap-x-2">
            <dt className="font-ui text-xs text-muted">
              {hosts.length === 1 ? "Pinned certificate" : "Pinned certificates"}
            </dt>
            <dd className="selectable min-w-0 break-all font-data text-xs text-text">
              {hosts.join(", ")}
            </dd>
          </div>
        )}
      </dl>
      {inTheClear && (
        <p className="mt-2 max-w-[65ch] text-pretty font-ui text-xs text-muted">
          A server in the clear is reached without TLS: anything on the path between this
          machine and it reads the addresses being watched.
        </p>
      )}
      {leavingTor.length > 0 && (
        <p className="mt-2 max-w-[65ch] text-pretty font-ui text-xs text-muted">
          {new Intl.ListFormat("en").format(leavingTor)} {leavingTor.length === 1 ? "goes" : "go"} through Tor today.
          Applied, these settings show the server this machine's IP address.
        </p>
      )}
      {backends.some((entry) => entry.own_node) && (
        <p className="mt-2 max-w-[65ch] text-pretty font-ui text-xs text-muted">
          Live watch sends far more addresses to a server marked as your own node. Apply these
          settings only if you run it.
        </p>
      )}
    </div>
  );
}

/** A password typed once here and typed again on the other device: it
    can be read back before it is committed to. */
function PasswordField({
  id,
  label,
  value,
  onChange,
  inputRef,
  describedBy,
  disabled = false,
}: {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** Set when the screen has to put the caret here itself. */
  inputRef?: Ref<HTMLInputElement>;
  /** What the field is for, when the screen states it above rather
      than in the label. It is read out when the caret arrives, which a
      live region cannot promise for a panel that appears at the same
      moment as the text inside it. */
  describedBy?: string;
  /** Held while what the password was typed for is under way. */
  disabled?: boolean;
}) {
  const [hidden, setHidden] = useState(true);
  return (
    <div>
      <FieldLabel htmlFor={id}>{label}</FieldLabel>
      <div className="relative">
        <input
          id={id}
          ref={inputRef}
          aria-describedby={describedBy}
          type={hidden ? "password" : "text"}
          value={value}
          autoComplete="off"
          spellCheck={false}
          disabled={disabled}
          onChange={(event) => onChange(event.target.value)}
          className="field-focus h-11 w-full rounded-sm border border-transparent bg-sunken px-3 pr-11 font-ui text-sm text-text disabled:opacity-60"
        />
        <span className="absolute right-1 top-1/2 -translate-y-1/2">
          <IconButton
            label={hidden ? `Show ${label}` : `Hide ${label}`}
            type="button"
            onClick={() => setHidden(!hidden)}
          >
            {hidden ? (
              <Eye size={16} strokeWidth={1.5} aria-hidden />
            ) : (
              <EyeOff size={16} strokeWidth={1.5} aria-hidden />
            )}
          </IconButton>
        </span>
      </div>
    </div>
  );
}

/** Seals the chosen wallets under a password, then hands the result
    over as a file or as an animated QR code. */
export function BackupExportModal({
  open: isOpen,
  onClose,
  wallets,
  activeNetwork,
}: {
  open: boolean;
  onClose: () => void;
  wallets: WalletMeta[];
  activeNetwork: Network;
}) {
  const { showToast } = useUi();
  const exportBackup = useExportBackup();
  const [scope, setScope] = useState<"all" | "network">("all");
  const [includeSettings, setIncludeSettings] = useState(false);
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [bundle, setBundle] = useState<BackupBundle | null>(null);
  const [showQr, setShowQr] = useState(false);
  const openRef = useRef(isOpen);
  openRef.current = isOpen;

  const onNetwork = wallets.filter((w) => w.network === activeNetwork);
  // Both modals stay mounted while closed, so an answer that lands
  // after the user walked away must not come back with the next
  // opening — with the password and the options they abandoned.
  useEffect(() => {
    if (!isOpen) {
      setPassword("");
      setConfirm("");
      setProblem(null);
      setBundle(null);
      setShowQr(false);
    }
  }, [isOpen]);

  const close = () => {
    setPassword("");
    setConfirm("");
    setProblem(null);
    setBundle(null);
    setShowQr(false);
    onClose();
  };

  const create = async () => {
    // The core trims before checking: a stray space is not a character.
    const secret = password.trim();
    if (secret.length < 8) {
      setProblem("Use at least 8 characters.");
      return;
    }
    if (confirm.trim() !== secret) {
      setProblem("The two passwords differ.");
      return;
    }
    setProblem(null);
    try {
      const made = await exportBackup.mutateAsync({
        options: {
          wallet_ids: scope === "all" ? null : onNetwork.map((w) => w.id),
          include_settings: includeSettings,
        },
        password,
      });
      if (!openRef.current) return;
      setBundle(made);
    } catch (error) {
      if (!openRef.current) return;
      setProblem(sentence(plainMessage(error)));
    }
  };

  // The save dialog opens on the Rust side: the screen suggests a name
  // and learns whether the file was written, never where.
  const saveFile = async (made: BackupBundle) => {
    try {
      const written = await ipc.saveBackupFile(made.data, backupFilename());
      if (!written) return;
      showToast("Backup saved");
    } catch (error) {
      showToast(sentence(plainMessage(error)));
    }
  };

  return (
    <Modal
      open={isOpen}
      onClose={close}
      title="Export a backup"
      width={560}
      z={60}
    >
      {bundle === null ? (
        <div className="flex flex-col gap-4">
          <div>
            <FieldLabel>Wallets</FieldLabel>
            {/* With every wallet on the network shown there is no choice
                to make: a group of one option read as a second primary
                button. The count is said plainly. */}
            {onNetwork.length === wallets.length ? (
              <p className="font-ui text-sm text-text">
                All wallets <span className="tabular text-muted">({wallets.length})</span>
              </p>
            ) : (
              <Segmented
                label="Wallets"
                value={scope}
                onChange={(value) => setScope(value as "all" | "network")}
                options={[
                  { value: "all", label: `All wallets (${wallets.length})` },
                  {
                    value: "network",
                    label: `${NETWORK_LABEL[activeNetwork]} only (${onNetwork.length})`,
                  },
                ]}
              />
            )}
          </div>
          <div className="flex items-center justify-between gap-6">
            <div>
              <p className="font-ui text-sm font-medium text-text">
                Include node settings
              </p>
              <p className="font-ui text-xs text-muted">
                Your backend choice, accepted certificates, gap limit and timelock
                alerts.
              </p>
            </div>
            <Toggle
              checked={includeSettings}
              onChange={setIncludeSettings}
              label="Include node settings"
            />
          </div>
          <PasswordField
            id="backup-password"
            label="Password"
            value={password}
            describedBy="backup-password-hint"
            onChange={(value) => {
              setPassword(value);
              setProblem(null);
            }}
          />
          <PasswordField
            id="backup-confirm"
            label="Confirm password"
            value={confirm}
            describedBy="backup-password-hint"
            onChange={(value) => {
              setConfirm(value);
              setProblem(null);
            }}
          />
          {/* What is at stake is not typing it twice, it is that the
              file travels: whoever ends up with it can try passwords
              on their own machine, forever, with nothing to slow them
              down but the passphrase itself. */}
          <p id="backup-password-hint" className="font-ui text-xs text-muted">
            Choose it now and type it on the other device. There is no way to
            recover it. This file can be copied and guessed offline: use a long
            passphrase, several words.
          </p>
          {problem && (
            <p role="alert" className="animate-swap font-ui text-xs text-muted">
              {problem}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={close}>
              Cancel
            </Button>
            <Button
              variant="primary"
              busy={exportBackup.isPending}
              busyLabel="Creating…"
              onClick={() => void create()}
            >
              Create backup
            </Button>
          </div>
        </div>
      ) : showQr ? (
        <div className="flex flex-col items-center gap-4">
          <AnimatedQr frames={bundle.frames} />
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => setShowQr(false)}>
              Back
            </Button>
            <Button variant="primary" onClick={close}>
              Done
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <p className="tabular font-ui text-sm text-text">
            {bundle.wallet_count === 1 ? "1 wallet" : `${bundle.wallet_count} wallets`} ·{" "}
            {formatBytes(bundle.size_bytes)}
          </p>
          <div className="flex gap-2">
            <Button variant="secondary" onClick={() => void saveFile(bundle)}>
              Save file…
            </Button>
            <Button variant="secondary" onClick={() => setShowQr(true)}>
              Show QR code
            </Button>
          </div>
          {/* Secondary like the two ways out of the backup above it:
              in blue it would ask to close before either is used. */}
          <div className="flex justify-end">
            <Button variant="secondary" onClick={close}>
              Done
            </Button>
          </div>
        </div>
      )}
    </Modal>
  );
}

/** Where the backup being restored was read from. A scan closes the
    scanner over the screen and a file dialog covers it, so in both
    cases the person comes back to a page that has to say what it now
    holds, rather than leave a greyed button to explain itself. */
type BackupSource = { kind: "qr" } | { kind: "file"; name: string };

/** Opens a backup, lists what it holds, and adds what the user picks. */
export function BackupRestoreModal({
  open: isOpen,
  onClose,
  activeNetwork,
}: {
  open: boolean;
  onClose: () => void;
  activeNetwork: Network;
}) {
  const { showToast } = useUi();
  const syncAll = useSyncAll();
  const previewBackup = usePreviewBackup();
  const importBackup = useImportBackup(activeNetwork);
  const [source, setSource] = useState<string | null>(null);
  const [from, setFrom] = useState<BackupSource | null>(null);
  const [password, setPassword] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [preview, setPreview] = useState<BackupPreview | null>(null);
  const [chosen, setChosen] = useState<Set<number>>(new Set());
  const [applySettings, setApplySettings] = useState(false);
  const [scanOpen, setScanOpen] = useState(false);
  const passwordRef = useRef<HTMLInputElement>(null);
  // Counts the backups read and the closings: a preview, or a restore,
  // answers for the one it was asked about. Another file read meanwhile
  // would be restored under the first one's list, and an answer that
  // lands once the modal is closed would come back with the next opening.
  const turn = useRef(0);
  // Same reason as the export modal: this one stays mounted too.
  useEffect(() => {
    if (!isOpen) {
      turn.current += 1;
      setSource(null);
      setFrom(null);
      setPassword("");
      setProblem(null);
      setPreview(null);
      setChosen(new Set());
      setApplySettings(false);
    }
  }, [isOpen]);

  // The caret follows the backup that just landed. The scanner returns
  // focus to the button that opened it, which is a step already taken;
  // the password is the one that is not.
  useEffect(() => {
    if (from !== null) passwordRef.current?.focus();
  }, [from]);

  const close = () => {
    setSource(null);
    setFrom(null);
    setPassword("");
    setProblem(null);
    setPreview(null);
    setChosen(new Set());
    setApplySettings(false);
    onClose();
  };

  const landed = (data: string, origin: BackupSource) => {
    turn.current += 1;
    setSource(data);
    setFrom(origin);
    setProblem(null);
  };

  // The file dialog opens on the Rust side, which reads what was picked
  // and hands back its name and contents: no path crosses the bridge.
  const openFile = async () => {
    const asked = turn.current;
    try {
      const picked = await ipc.pickBackupFile();
      if (picked === null || asked !== turn.current) return;
      landed(picked.data, { kind: "file", name: picked.name });
    } catch (error) {
      if (asked !== turn.current) return;
      // Too large, gone, unreadable, or no file at all, a pipe or a
      // device: each in the words it was refused with, rather than a
      // button that does nothing.
      setProblem(message(error));
    }
  };

  // The sentence follows the core's code. Only the failure a password
  // explains is put in those words: blaming the password for a file
  // that is not a backup, or one a newer Gerfaut wrote, would send
  // someone retyping a password that was right. What has no sentence
  // here goes out in the core's words.
  const message = (error: unknown) => {
    if (!isCommandError(error)) return String(error);
    switch (error.kind) {
      case "wrong_key":
        return WRONG_PASSWORD;
      case "unreadable_backup":
        return NOT_A_BACKUP;
      case "newer_format":
        return NEWER_BACKUP;
      default:
        return sentence(error.message);
    }
  };

  /** A restore goes whole or not at all, so a wallet the core refuses
      stops every one of them: the words say so. The core names the
      wallet in its own words, and a network that does not match or a
      private key comes under `invalid_input` with that name. */
  const restoreMessage = (error: unknown) => {
    if (isKind(error, "private_material")) {
      return "A wallet in this backup holds a private key, and Gerfaut only watches: nothing was restored.";
    }
    if (isKind(error, "descriptor")) {
      return `A wallet in this backup is not a descriptor Gerfaut can watch, so nothing was restored. The core says: ${error.message}`;
    }
    if (isKind(error, "invalid_input")) {
      return `Nothing was restored. The core says: ${error.message}`;
    }
    return message(error);
  };

  const openBackup = async () => {
    if (source === null) return;
    const asked = turn.current;
    try {
      const found = await previewBackup.mutateAsync({ source, password });
      if (asked !== turn.current) return;
      // A file still being picked comes too late: the list is up.
      turn.current += 1;
      setPreview(found);
      setChosen(
        new Set(found.wallets.filter((w) => !outOfReach(w)).map((w) => w.index)),
      );
      setProblem(null);
    } catch (error) {
      if (asked === turn.current) setProblem(message(error));
    }
  };

  const restore = async () => {
    if (source === null) return;
    const asked = turn.current;
    try {
      const { report, network, elsewhere } = await importBackup.mutateAsync({
        source,
        password,
        choices: {
          indexes: [...chosen].sort((a, b) => a - b),
          apply_settings: applySettings,
        },
      });
      showToast(restoredWords(report, elsewhere, leftOut(preview, report)));
      // The restored wallets get their first sync wherever they are.
      syncAll(elsewhere ? report.added[0].network : network);
      if (asked === turn.current) close();
    } catch (error) {
      if (asked === turn.current) setProblem(restoreMessage(error));
      // Closed meanwhile: said where the success would have been.
      else showToast("The backup was not restored");
    }
  };

  const action = preview && restoreAction(preview, chosen.size, applySettings);
  const nothingToAdd = preview && nothingToAddWords(preview);

  return (
    <Modal
      open={isOpen}
      onClose={close}
      title="Restore a backup"
      width={560}
      z={60}
    >
      {preview === null ? (
        <div className="flex flex-col gap-4">
          <div className="flex gap-2">
            <Button
              variant="secondary"
              disabled={previewBackup.isPending}
              onClick={() => void openFile()}
            >
              Open a file…
            </Button>
            <Button
              variant="secondary"
              disabled={previewBackup.isPending}
              onClick={() => setScanOpen(true)}
            >
              Scan a QR code
            </Button>
          </div>
          {/* What was read, in the same words for either source and at
              the weight of a fact the screen states — not the grey aside
              a scanner closing over the page reads as a crash. */}
          {from && (
            <div
              id="restore-source"
              className="rounded-lg border border-border bg-background p-4"
            >
              <p className="font-ui text-sm text-text">
                Backup read from{" "}
                {from.kind === "qr" ? (
                  "the QR code"
                ) : (
                  <span className="break-all font-medium">{from.name}</span>
                )}
              </p>
            </div>
          )}
          <PasswordField
            id="restore-password"
            label="Password"
            value={password}
            inputRef={passwordRef}
            disabled={previewBackup.isPending}
            describedBy={from ? "restore-source" : undefined}
            onChange={(value) => {
              setPassword(value);
              setProblem(null);
            }}
          />
          {problem && (
            <p role="alert" className="animate-swap font-ui text-xs text-muted">
              {problem}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={close}>
              Cancel
            </Button>
            <Button
              variant="primary"
              disabled={source === null}
              busy={previewBackup.isPending}
              busyLabel="Opening…"
              onClick={() => void openBackup()}
            >
              Open backup
            </Button>
          </div>
          <ScanQrModal
            privateKey={PRIVATE_KEY_NOT_A_BACKUP}
            open={scanOpen}
            onClose={() => setScanOpen(false)}
            onScan={(text) => landed(text, { kind: "qr" })}
          />
        </div>
      ) : (
        <div className="flex flex-col gap-4">
          <p className="font-ui text-sm text-text">
            Backup from {formatTimestamp(preview.created_at)} ·{" "}
            {preview.wallets.length === 1 ? "1 wallet" : `${preview.wallets.length} wallets`}
          </p>
          {nothingToAdd && <p className="font-ui text-sm text-text">{nothingToAdd}</p>}
          <ul className="flex flex-col gap-2">
            {preview.wallets.map((wallet) => (
              <li key={wallet.index}>
                {/* A wallet already watched, or one the core refuses,
                    stays on the list, out of reach: showing what will
                    not be done says more than dropping it, which would
                    read as a backup missing a wallet. Its name steps
                    back to the weight of the line under it — demoted,
                    still readable — and a refused one says why. */}
                <label
                  className={clsx(
                    "flex items-start gap-2.5",
                    outOfReach(wallet) ? "cursor-default" : "cursor-pointer",
                  )}
                >
                  <input
                    type="checkbox"
                    className="mt-1"
                    checked={chosen.has(wallet.index)}
                    disabled={outOfReach(wallet)}
                    onChange={(event) => {
                      const next = new Set(chosen);
                      if (event.target.checked) next.add(wallet.index);
                      else next.delete(wallet.index);
                      setChosen(next);
                    }}
                  />
                  <span className="flex min-w-0 flex-col">
                    <span
                      className={clsx(
                        "font-ui text-sm font-medium",
                        outOfReach(wallet) ? "text-muted" : "text-text",
                      )}
                    >
                      {wallet.name}
                    </span>
                    <span className="font-ui text-xs text-muted">
                      {NETWORK_LABEL[wallet.network]} ·{" "}
                      {wallet.kind.type === "single_address"
                        ? "Single address"
                        : "Descriptor wallet"}
                      {wallet.already_watched && " · Already watched"}
                      {!wallet.already_watched && wallet.refused && " · Cannot be restored"}
                    </span>
                    {!wallet.already_watched && wallet.refused && (
                      <span className="selectable break-words font-ui text-xs text-muted">
                        {wallet.refused}
                      </span>
                    )}
                    {wallet.name_taken && (
                      <span className="font-ui text-xs text-muted">
                        You already watch a wallet with this name.
                      </span>
                    )}
                    {receiveWords(wallet) && (
                      <span className="tabular font-ui text-xs text-muted">
                        {receiveWords(wallet)}
                      </span>
                    )}
                    {wallet.timelock_alerts && (
                      <span className="tabular font-ui text-xs text-muted">
                        {ownAlertsWords(wallet.timelock_alerts)}
                      </span>
                    )}
                    {wallet.live_pinned && (
                      <span className="font-ui text-xs text-muted">
                        Comes back with &quot;Always watch live first&quot; on.
                      </span>
                    )}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          {preview.has_settings && (
            <div className="flex flex-col gap-3">
              <div className="flex items-center justify-between gap-6">
                <div>
                  <p className="font-ui text-sm font-medium text-text">
                    Apply node settings
                  </p>
                  <p className="font-ui text-xs text-muted">
                    {preview.timelock_alerts
                      ? "Replaces your backend choice, gap limit and timelock alerts with the backup's, and adds the certificates it accepted."
                      : "Replaces your backend choice and gap limit with the backup's, and adds the certificates it accepted."}
                  </p>
                </div>
                <Toggle
                  checked={applySettings}
                  onChange={setApplySettings}
                  label="Apply node settings"
                />
              </div>
              <SettingsPreview preview={preview} />
            </div>
          )}
          {problem && (
            <p role="alert" className="animate-swap font-ui text-xs text-muted">
              {problem}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={close}>
              {action ? "Cancel" : "Close"}
            </Button>
            {action && (
              <Button
                variant="primary"
                disabled={!action.ready}
                busy={importBackup.isPending}
                busyLabel="Restoring…"
                onClick={() => void restore()}
              >
                {action.label}
              </Button>
            )}
          </div>
        </div>
      )}
    </Modal>
  );
}
