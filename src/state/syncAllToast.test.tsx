import { createElement } from "react";
import type { ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Network, Settings } from "../lib/ipc";
import { keys, useSyncAll } from "./queries";
import { useUi } from "./store";

/** Runs a sync of every wallet of `network`, none of which answers, with
    signet on screen, and gives the toasts it left. */
async function failOn(network: Network) {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  client.setQueryData(keys.settings, { active_network: "signet" } as Settings);
  const wrapper = ({ children }: { children: ReactNode }) =>
    createElement(QueryClientProvider, { client }, children);
  const { result } = renderHook(() => useSyncAll(), { wrapper });
  act(() => result.current(network));
  await waitFor(() => expect(client.isMutating()).toBe(0));
  return useUi.getState().toast;
}

beforeEach(() => {
  useUi.setState({ toast: null });
  mockIPC((cmd) => {
    if (cmd !== "sync_all") throw new Error(`unexpected command ${cmd}`);
    return {
      reports: [],
      failures: [{ wallet_id: "w1", kind: "backend", message: "no answer" }],
    };
  });
});

afterEach(clearMocks);

describe("a sync of every wallet that none answered", () => {
  it("says nothing over the network on screen, whose page says why", async () => {
    expect(await failOn("signet")).toBeNull();
  });

  it("is told for another network, which no page shows", async () => {
    expect(await failOn("mainnet")).toBe("0 synced, 1 failed");
  });
});
