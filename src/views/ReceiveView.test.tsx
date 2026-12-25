import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { mockIPC } from "@tauri-apps/api/mocks";
import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { SyncStamp } from "../lib/ipc";
import { ReceiveView } from "./ReceiveView";

const STAMP: SyncStamp = { at: 1_755_000_000, tip_height: 100, backend: "mempool.space" };

function mount(last_sync: SyncStamp | null, kind = "descriptors", addresses = 2) {
  mockIPC((cmd) => {
    if (cmd === "wallet_snapshot")
      return { meta: { id: "w-1", network: "signet", kind: { type: kind }, gap_limit: 20, last_sync } };
    if (cmd === "receive_addresses")
      return [
        { index: 0, address: "tb1qfirstaddress", derivation: "m/0/0", revealed: false },
        { index: 1, address: "tb1qsecondaddress", derivation: "m/0/1", revealed: false },
      ].slice(0, addresses);
    if (cmd === "address_list") return new Promise(() => {});
    return undefined;
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ReceiveView walletId="w-1" />
    </QueryClientProvider>,
  );
}

const NOT_SYNCED = /This wallet has not synced yet, so this address may already have been used/;

describe("the address on offer", () => {
  it("is not called unused before the chain was read", async () => {
    mount(null);
    expect(await screen.findByText(NOT_SYNCED)).toBeInTheDocument();
    expect(screen.getByText("Address · index 0")).toBeInTheDocument();
    expect(screen.queryByText(/Next unused address/)).not.toBeInTheDocument();
  });

  it("is not called unused either when the descriptor has only that one", async () => {
    mount(null, "descriptors", 1);
    expect(await screen.findByText(NOT_SYNCED)).toBeInTheDocument();
    expect(screen.getByText("Address · index 0")).toBeInTheDocument();
  });

  it("is the next unused one once a sync has read it", async () => {
    mount(STAMP);
    expect(await screen.findByText("Next unused address · index 0")).toBeInTheDocument();
    expect(screen.queryByText(NOT_SYNCED)).not.toBeInTheDocument();
  });

  it("is the watched one, with nothing to warn about, for a single address", async () => {
    mount(null, "single_address");
    expect(await screen.findByText("Watched address")).toBeInTheDocument();
    expect(screen.queryByText(NOT_SYNCED)).not.toBeInTheDocument();
  });
});
