import { clsx } from "clsx";
import { useCallback, useState } from "react";
import {
  MASKED,
  MASKED_SPOKEN,
  formatAmount,
  formatAmountSigned,
  formatBtc,
  formatFiat,
  formatSats,
} from "../lib/format";
import { priceReading, quoteOf, useFiatRate, useSettings } from "../state/queries";
import { useUi } from "../state/store";

/** An amount as plain text, for a heading or a fact where a component
    would not fit: the chosen unit, masked when the display is, `n/a`
    when nobody could tell us the value. */
export function useAmountText(sats: number | null): string {
  const { masked, unit } = useUi();
  if (sats === null) return "n/a";
  return masked ? MASKED : formatAmount(sats, unit);
}

/** A sentence that may hold a hidden amount, said in words to a screen
    reader, which would spell the dots. */
export function MaskedWords({ text }: { text: string }) {
  if (!text.includes(MASKED)) return text;
  return (
    <>
      <span aria-hidden>{text}</span>
      <span className="sr-only">{text.replaceAll(MASKED, MASKED_SPOKEN)}</span>
    </>
  );
}

/** Fiat value of an amount, when the display is enabled and the core
    has a quote, fresh or kept while no source answers, in the chosen
    currency.
    Degrades to nothing, never to an error. Every fiat value
    on screen comes from here, so the network is read here once: the
    pages show the wallets of the active network and no other, which
    makes it the network of every amount they hold. Not known yet, it
    shows nothing rather than a price a test coin does not have.
    `wanted` as in `useFiatRate`. */
export function useFiatValue(sats: number, wanted = true): string | null {
  return useFiatValues(wanted)(sats);
}

/** `useFiatValue` for a list, which reads the price once for all its
    rows: the function is the same one until a value would change. */
export function useFiatValues(wanted = true): (sats: number) => string | null {
  const shown = useUi((state) => state.fiatEnabled && !state.masked);
  const currency = useUi((state) => state.fiatCurrency);
  const rate = quoteOf(priceReading(useFiatRate(wanted)), currency)?.rate;
  const network = useSettings().data?.active_network;
  return useCallback(
    (sats) =>
      !shown || rate === undefined || network === undefined
        ? null
        : formatFiat(sats, rate, currency, network),
    [shown, rate, currency, network],
  );
}

/** The fade of a fiat line that arrives with the price, after the page
    waited for it (the display just turned on with no price yet counts).
    A value that changes keeps its line and is replaced at once; hiding
    balances or turning the display off takes the line away at once,
    and showing balances again over a price already known is no arrival
    either: both cut. */
function useFiatArrival(fiat: string | null): string {
  const { fiatEnabled, masked } = useUi();
  const [awaited, setAwaited] = useState(false);
  const waiting = fiatEnabled && !masked && fiat === null;
  if (waiting && !awaited) setAwaited(true);
  if ((!fiatEnabled || masked) && awaited) setAwaited(false);
  return awaited && fiat !== null ? "animate-swap" : "";
}

/** Headline balance figure: UI face with tabular figures, masked-aware.
    One line in the chosen unit — never both units — with the fiat value
    below when that display is on. Sized to read, not to shout. */
export function Balance({ sats }: { sats: number }) {
  const { masked, unit } = useUi();
  const fiat = useFiatValue(sats);
  const arrive = useFiatArrival(fiat);
  const primary = unit === "btc" ? formatBtc(sats) : formatSats(sats);
  return (
    <div className="selectable">
      <div className="tabular text-amount font-semibold leading-[1.1] tracking-[-0.02em] text-text">
        {masked ? MASKED : primary}
        {unit === "btc" && (
          <span className="ml-1.5 font-ui text-[13px] font-normal text-muted">BTC</span>
        )}
      </div>
      {fiat && <div className={clsx("mt-1.5 tabular text-[13px] text-muted", arrive)}>{fiat}</div>}
    </div>
  );
}

/** Signed list amount with an optional fiat subline. Direction is also
    carried by icon and sign elsewhere in the row. */
export function ListAmount({ sats, pending }: { sats: number; pending?: boolean }) {
  const { masked, unit } = useUi();
  const fiat = useFiatValue(sats);
  const arrive = useFiatArrival(fiat);
  return (
    <span className="inline-flex flex-col items-end">
      <span
        className={clsx(
          "tabular text-[13px] font-medium",
          sats > 0 && !pending ? "text-confirmed" : "text-text",
        )}
      >
        {masked ? MASKED : formatAmountSigned(sats, unit)}
      </span>
      {fiat && <span className={clsx("tabular text-[11px] text-muted", arrive)}>{fiat}</span>}
    </span>
  );
}

/** One line of a transaction's inputs or outputs: the chosen unit and
    nothing else. No fiat here on purpose — beside a single input nobody
    can tell whether a figure in euros is the value the coin had when it
    moved or the value it has now, and a figure nobody can date is worse
    than no figure. The fiat belongs on the net amount, above. */
export function UnitAmount({ sats }: { sats: number | null }) {
  const { masked, unit } = useUi();
  if (sats === null) return <span className="font-ui text-[13px] text-muted">n/a</span>;
  return (
    <span className="selectable whitespace-nowrap tabular text-[13px] font-medium text-text">
      {masked ? MASKED : formatAmount(sats, unit)}
    </span>
  );
}

/** Unsigned amount stacked over its fiat value, for table cells: the
    amount never wraps, the fiat line carries the small print. */
export function StackedAmount({ sats }: { sats: number }) {
  const { masked, unit } = useUi();
  const fiat = useFiatValue(sats);
  const arrive = useFiatArrival(fiat);
  return (
    <span className="inline-flex flex-col items-end">
      <span className="selectable whitespace-nowrap tabular text-[13px] font-medium text-text">
        {masked ? MASKED : formatAmount(sats, unit)}
      </span>
      {fiat && (
        <span className={clsx("whitespace-nowrap tabular text-[11px] text-muted", arrive)}>
          {fiat}
        </span>
      )}
    </span>
  );
}
