import { clsx } from "clsx";
import { Check, Copy } from "lucide-react";
import { truncateMiddle } from "../lib/format";
import { useSwap } from "../lib/motion";
import { useClipboard } from "../state/clipboard";
import { GroupedAddress } from "./GroupedAddress";

/** Inline identifier chip: mono, middle-truncated, click to copy with
    explicit feedback. The full value stays available via `title` and in
    detail views. `emphasis` lifts the chip on accent-tinted surfaces
    (wallet-owned rows), where the muted gray would sink.

    `fit` shows the value whole where the chip has the room, and cuts
    it in the middle where it has not: the tail is always the value's
    own last characters, and the head gives up whole characters from
    its end. For a column read to compare identifiers, where a fixed
    cut hid most of each one beside an empty space.

    `whole` never cuts: the address is set in groups of four, over as
    many lines as it takes. For the one address to compare with a
    signing device before an irreversible send. */
export function AddressChip({
  value,
  head = 6,
  tail = 4,
  emphasis = false,
  fit = false,
  whole = false,
  label,
}: {
  value: string;
  head?: number;
  tail?: number;
  emphasis?: boolean;
  /** Cut to the room there is, not to `head`; `tail` still holds. */
  fit?: boolean;
  /** Every character, in groups of four; `head` and `tail` are moot. */
  whole?: boolean;
  /** What the value identifies, where a run of hex on its own says
      nothing — "Transaction ID". Read out in place of the digits, which
      no one wants spelled letter by letter. */
  label?: string;
}) {
  const clipboard = useClipboard();
  const copied = clipboard.copied;
  const swap = useSwap(copied);
  const copy = () => void clipboard.copy(value);
  // Where the tail starts, for `fit`: counted from the length, so a
  // value no longer than its tail is the tail alone, whole.
  const cut = Math.max(0, value.length - tail);

  return (
    <button
      type="button"
      onClick={copy}
      // Already whole on screen, and read out as the button's name.
      title={whole ? undefined : value}
      aria-label={label ? `Copy ${label}` : undefined}
      className={clsx(
        "inline-flex cursor-pointer items-center gap-1.5 rounded-sm px-2 py-1 font-data text-[13px] transition-colors",
        fit && "max-w-full",
        // `relative` holds the words meant for a screen reader in the row.
        whole && "relative max-w-full text-left",
        emphasis
          ? "bg-primary/10 font-medium text-text"
          : "bg-sunken text-muted hover:text-text",
      )}
    >
      {whole ? (
        <span className="min-w-0 flex-1">
          <GroupedAddress address={value} />
        </span>
      ) : fit ? (
        <span className="flex min-w-0">
          {cut > 0 && <span className="min-w-[6ch] truncate">{value.slice(0, cut)}</span>}
          <span className="shrink-0">{value.slice(cut)}</span>
        </span>
      ) : (
        truncateMiddle(value, head, tail)
      )}
      {copied ? (
        <Check size={14} strokeWidth={1.5} aria-hidden className={`shrink-0 text-confirmed ${swap}`} />
      ) : (
        <Copy size={14} strokeWidth={1.5} aria-hidden className={`shrink-0 ${swap}`} />
      )}
    </button>
  );
}
