/** Beside an address more than one transaction paid, the same wherever
    the address shows: the audit list, the coins, a transaction's inputs
    and outputs. Neutral, and only a word: a fact about the past that
    puts nothing at risk. What it means is said once, on the Receive
    page. The core decides which addresses carry it. */
export function ReusedMark() {
  return (
    <span
      title="More than one transaction paid this address"
      className="inline-flex shrink-0 rounded-full border border-border bg-sunken px-2 py-0.5 font-ui text-[11px] font-medium text-muted"
    >
      Reused
    </span>
  );
}
