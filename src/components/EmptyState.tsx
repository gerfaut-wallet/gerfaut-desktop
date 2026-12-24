import type { ReactNode } from "react";
import { Mark } from "./Mark";

/** What, why, and exactly one action. The brand mark as a discreet
    watermark, 48px high, is the single decoration the system allows.
    The very first screen of an empty vault is `FirstLaunch`. */
export function EmptyState({
  title,
  hint,
  action,
}: {
  title: string;
  hint: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-4 px-6 py-10 text-center">
      <Mark className="mb-2 h-12 w-auto text-text opacity-[0.08]" />
      <p className="text-balance font-ui text-base text-text">{title}</p>
      <p className="max-w-sm text-pretty font-ui text-sm text-muted">{hint}</p>
      {action && <div className="mt-2">{action}</div>}
    </div>
  );
}

/** A list the first sync has not filled yet. Not the empty list: that
    one says the wallet has no history. The page's own line says that the
    sync runs, so this one says what is being waited for. */
export function FirstSyncState() {
  return (
    <EmptyState
      title="Reading this wallet's history"
      hint="It comes from the chain. The first time takes the longest."
    />
  );
}
