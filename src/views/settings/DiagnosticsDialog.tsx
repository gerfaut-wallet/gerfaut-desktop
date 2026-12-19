import { Copy } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "../../components/Button";
import { LoadFailure } from "../../components/LoadFailure";
import { Modal } from "../../components/Modal";
import { ipc } from "../../lib/ipc";
import { useClipboard } from "../../state/clipboard";

/** Where the diagnostics stand while the dialog is open. */
type Reading =
  | { kind: "loading" }
  | { kind: "ready"; text: string }
  | { kind: "failed" };

/** The diagnostics, shown in full before they leave: the text the core
    built, exactly, in mono and selectable, and a button that copies it
    as it is. Nothing in it names a wallet, so it takes the plain
    clipboard, like an address.

    Read again at each opening: the recent errors and the syncs move. */
export function DiagnosticsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [reading, setReading] = useState<Reading>({ kind: "loading" });
  const { copy, failed } = useClipboard();
  // Each read is numbered: an answer that comes back after the dialog
  // closed, or after a newer read began, is dropped.
  const round = useRef(0);

  const read = useCallback(() => {
    const mine = ++round.current;
    setReading({ kind: "loading" });
    ipc
      .diagnostic(navigator.language)
      .then((answer) => {
        if (round.current === mine) setReading({ kind: "ready", text: answer.text });
      })
      .catch(() => {
        if (round.current === mine) setReading({ kind: "failed" });
      });
  }, []);

  useEffect(() => {
    if (open) {
      read();
      return;
    }
    // Closed: an answer still on its way is dropped, and the next
    // opening starts from nothing rather than from the last text.
    round.current++;
    setReading({ kind: "loading" });
  }, [open, read]);

  return (
    <Modal open={open} onClose={onClose} title="Diagnostics" width={560}>
      <div className="flex flex-col gap-4">
        <p className="font-ui text-sm text-muted">Nothing is sent. Paste it into your report.</p>
        {reading.kind === "loading" && (
          <p role="status" className="font-ui text-sm text-muted">
            Loading…
          </p>
        )}
        {/* Without the core's words: they are no part of the diagnostics. */}
        {reading.kind === "failed" && (
          <LoadFailure what="The diagnostics" error={null} onRetry={read} className="py-0" />
        )}
        {reading.kind === "ready" && (
          <pre className="selectable whitespace-pre-wrap break-words rounded-md bg-sunken p-3 font-data text-[13px] leading-relaxed text-text">
            {reading.text}
          </pre>
        )}
        {failed && (
          <p role="status" className="font-ui text-xs text-muted">
            Not copied: select the text and copy it yourself.
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            Close
          </Button>
          <Button
            variant="primary"
            icon={Copy}
            disabled={reading.kind !== "ready"}
            onClick={() => {
              if (reading.kind === "ready") void copy(reading.text);
            }}
          >
            Copy
          </Button>
        </div>
      </div>
    </Modal>
  );
}
