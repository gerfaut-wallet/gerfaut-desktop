import { SyncIndicator } from "../components/SyncIndicator";
import { useSwap } from "../lib/motion";
import { LoadFailure } from "../components/LoadFailure";
import { HeaderBalance, PageHeader } from "../components/PageHeader";
import { useSnapshot, useUtxos, useWalletPolicy } from "../state/queries";
import { coinBranch } from "../lib/policy";
import { useWalletSync } from "../state/walletSync";
import { isFirstSync } from "../lib/syncState";
import { UtxoTable } from "./UtxoTable";

/** Unspent outputs of one wallet, as a table with a pinned header and
    the compact balance beside the title. */
export function UtxosView({ walletId }: { walletId: string }) {
  const snapshot = useSnapshot(walletId);
  const utxos = useUtxos(walletId, true);
  // The coins' delays ride on the policy: until it is read, or when it
  // fails, the table goes without that column rather than wait for it.
  const policy = useWalletPolicy(walletId);
  const sync = useWalletSync(walletId);
  // Loading, failed or read: each state fades in where the last stood.
  const arrive = useSwap(
    snapshot.isPending ? "loading" : snapshot.isError || !snapshot.data ? "failed" : "read",
  );

  if (snapshot.isPending) {
    return <p className={`py-4 font-ui text-sm text-muted ${arrive}`}>Loading wallet…</p>;
  }
  if (snapshot.isError || !snapshot.data) {
    return (
      <LoadFailure
        className={arrive}
        what="This wallet"
        error={snapshot.error}
        retrying={snapshot.isFetching}
        onRetry={() => void snapshot.refetch()}
      />
    );
  }

  const firstSync = isFirstSync(sync, snapshot.data.meta);

  return (
    <div className={`flex h-full flex-col pb-2 ${arrive}`}>
      <PageHeader
        title="UTXOs"
        count={utxos.data?.length}
        sub={
          <SyncIndicator
            stamp={snapshot.data.meta.last_sync}
            sync={sync}
            reading={snapshot.isFetching}
          />
        }
        aside={<HeaderBalance sats={firstSync ? null : snapshot.data.balance.total} />}
      />

      {/* As tall as its rows, then scrolling: a short list stays short. */}
      <div className="min-h-0 overflow-y-auto rounded-lg border border-border bg-surface">
        {utxos.isPending ? (
          <p className="px-3 py-4 font-ui text-sm text-muted">Loading UTXOs…</p>
        ) : utxos.isError ? (
          // Never the empty table: it says the wallet holds no coins.
          <div className="px-2">
            <LoadFailure
              what="The UTXOs"
              error={utxos.error}
              retrying={utxos.isFetching}
              onRetry={() => void utxos.refetch()}
            />
          </div>
        ) : firstSync && utxos.data.length === 0 ? (
          // Not the empty table either, before the first answer.
          <p className="px-3 py-4 font-ui text-sm text-muted">Syncing…</p>
        ) : (
          <UtxoTable
            utxos={utxos.data ?? []}
            timed={policy.data ? coinBranch(policy.data) : null}
          />
        )}
      </div>
    </div>
  );
}
