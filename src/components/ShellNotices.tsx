import { errorMessage } from "../lib/ipc";
import type { Network } from "../lib/ipc";
import { maskFigures, truncateMiddle } from "../lib/format";
import { sendFailureWords } from "../lib/sendFailure";
import { dismissLostFailure, useBroadcastPage } from "../state/broadcastPage";
import type { LostFailure } from "../state/broadcastPage";
import { useUi } from "../state/store";
import { MaskedWords } from "./Amount";
import { Button } from "./Button";
import { Notice } from "./Notice";

/** What the person has to know whatever page is open, at the top of the
    canvas: part of the layout, so it pushes the page down and covers
    nothing, and it stays until it is answered. In the unlocked shell
    alone, never over the lock screen. */
export function ShellNotices({ activeNetwork }: { activeNetwork: Network }) {
  const lost = useBroadcastPage((page) => page.lost);
  return (
    <>
      <MaskUnsavedNotice />
      {lost.map((failure) => (
        <BroadcastFailureNotice
          key={`${failure.network}:${failure.txid}`}
          lost={failure}
          activeNetwork={activeNetwork}
        />
      ))}
    </>
  );
}

/** Says that hidden amounts are hidden for this session only: the vault
    refused to keep the choice. Nothing tries again on its own, so the
    note says what happens until it is saved and offers the try. Red:
    amounts would be shown where the person asked for none, which is
    privacy lost. */
function MaskUnsavedNotice() {
  const { masked, maskUnsaved, retryMask } = useUi();
  if (!masked || !maskUnsaved) return null;
  return (
    <Notice
      tone="alert"
      role="alert"
      className="mx-6 mt-4 shrink-0 animate-swap"
      action={
        <Button variant="primary" onClick={retryMask}>
          Try again
        </Button>
      }
    >
      <span className="font-medium">Amounts are hidden until Gerfaut closes.</span>
      <span className="mt-0.5 block text-pretty text-muted">
        Gerfaut could not save the change. Until it is saved, amounts show again the next time it
        opens.
      </span>
    </Notice>
  );
}

/** Says a send that failed once the person had left Broadcast, in the
    words the page would have used. Amber, as there. */
function BroadcastFailureNotice({
  lost,
  activeNetwork,
}: {
  lost: LostFailure;
  activeNetwork: Network;
}) {
  // The transaction still waits on the page, to be sent again.
  const held = useBroadcastPage(
    ({ flow, network }) =>
      network === activeNetwork &&
      flow.phase === "ready" &&
      flow.refusal === lost.error,
  );
  const masked = useUi((state) => state.masked);
  const { headline, advice } = sendFailureWords(lost.error);
  const words = errorMessage(lost.error);
  return (
    <Notice
      tone="info"
      role="alert"
      className="mx-6 mt-4 shrink-0 animate-swap"
      action={
        <div className="flex flex-wrap justify-end gap-2">
          <Button variant="secondary" onClick={() => dismissLostFailure(lost)}>
            Dismiss
          </Button>
          {held && (
            <Button variant="primary" onClick={() => useUi.getState().setView("broadcast")}>
              Open Broadcast
            </Button>
          )}
        </div>
      }
    >
      <span className="font-medium">{headline}</span>{" "}
      <span className="font-data text-xs" title={lost.txid}>
        {truncateMiddle(lost.txid, 8, 8)}
      </span>
      {advice && <span className="mt-0.5 block text-pretty">{advice}</span>}
      <span className="selectable mt-0.5 block break-words font-data text-xs text-muted">
        <MaskedWords text={masked ? maskFigures(words) : words} />
      </span>
    </Notice>
  );
}
