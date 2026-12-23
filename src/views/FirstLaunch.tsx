import type { ReactNode } from "react";
import { Lockup } from "../components/Lockup";

/** What can be watched, each with the shape people recognise it by. */
const FORMATS: { name: string; sample: string }[] = [
  { name: "Descriptor", sample: "wpkh([…]xpub…/0/*)" },
  { name: "Extended public key", sample: "xpub… ypub… zpub…" },
  { name: "Address", sample: "bc1q… bc1p… 3… 1…" },
];

/** The first screen of an empty vault, the one place the app presents
    itself: its name, what to do, and what it can be given, so nobody
    has to open the dialog to learn whether what they hold will do. */
export function FirstLaunch({ action }: { action: ReactNode }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-10 px-6 py-10">
      <div className="flex flex-col items-center gap-3 text-center">
        <Lockup label="Gerfaut" className="mb-4" />
        <h1 className="text-balance font-display text-2xl font-semibold tracking-[-0.01em] text-text">
          No wallets watched yet
        </h1>
        <p className="max-w-md text-pretty font-ui text-sm text-muted">
          Paste one, scan a QR code or open a file. Gerfaut watches it and never touches a private
          key.
        </p>
        <div className="mt-3">{action}</div>
      </div>
      <ul
        aria-label="What Gerfaut can watch"
        className="flex w-full max-w-[720px] divide-x divide-border/60 overflow-hidden rounded-lg border border-border bg-surface"
      >
        {FORMATS.map(({ name, sample }) => (
          <li key={name} className="min-w-0 flex-1">
            <p className="border-b border-border/60 bg-strip px-4 py-2 font-ui text-[13px] font-medium text-text">
              {name}
            </p>
            {/* A shape to recognise, not a value to read out. */}
            <p aria-hidden className="truncate px-4 py-3 font-data text-[13px] text-muted">
              {sample}
            </p>
          </li>
        ))}
      </ul>
    </div>
  );
}
