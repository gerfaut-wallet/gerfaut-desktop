import { QueryClient, QueryClientProvider, onlineManager } from "@tanstack/react-query";
import { emit } from "@tauri-apps/api/event";
import { mockIPC } from "@tauri-apps/api/mocks";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import type {
  AddressEntry,
  AddressReuse,
  BranchTone,
  LockVerdict,
  ParsedInput,
  PolicyKey,
  PolicySnapshot,
  PreferencesChange,
  PriceReading,
  Settings,
  WalletMeta,
  WalletSnapshot,
  WatchLimitsChoice,
} from "./lib/ipc";
import { openLink } from "./lib/links";
import { useBackendSave } from "./state/backendSave";
import { useLock } from "./state/lock";
import { useUi } from "./state/store";
import { coreCase } from "./test/core";
import {
  LASTING_TROUBLE,
  PREFERENCES,
  PRICE_TABLE,
  QUIET_TROUBLE,
  fresh,
  kept,
  preferencesHeld,
} from "./test/fixtures";
import { line } from "./test/text";
import { sentence } from "./lib/sentence";

// A vault opened before: the welcome tour is behind this user, so the
// app lands on itself the way it does every other day.
/** What the core answers about Tor on a machine with no daemon. */
const TOR_STATUS = {
  mode: "auto" as const,
  socks_proxy: "127.0.0.1:9050",
  via: null,
  socks: null,
  running: false,
  bootstrapped: false,
  bootstrap_percent: 0,
  error: null,
  embedded_available: false,
};

const SETTINGS: Settings = {
  active_network: "signet",
  backends: {},
  gap_limit: 20,
  app_prefs: { "onboarding.seen": "1" },
  electrum_certs: {},
  app_lock: null,
  tor: { mode: "auto", socks_proxy: null },
  preferences: PREFERENCES,
};

/** A SHA-256 fingerprint in the shape openssl prints, as the core sends it. */
const FINGERPRINT =
  "4B:CD:74:8E:B9:34:A1:16:FD:6E:8D:08:D3:21:AC:2B:BE:03:50:E1:56:B6:21:92:9C:CA:55:18:BC:A7:36:4F";
const OTHER_FINGERPRINT =
  "11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00:11:22:33:44:55:66:77:88:99:AA:BB:CC:DD:EE:FF:00";

const WALLET: WalletMeta = {
  id: "w-1",
  name: "Cold storage",
  icon: "wallet",
  network: "signet",
  kind: {
    type: "descriptors",
    external: "wpkh(tpub.../0/*)#aaaaaaaa",
    internal: "wpkh(tpub.../1/*)#bbbbbbbb",
    script: "segwit",
  },
  recognized_as: "extended_key",
  created_at: 1_755_000_000,
  gap_limit: 20,
  scan_gap: 20,
  labels: {},
  last_sync: { at: 1_755_000_100, tip_height: 200_000, backend: "mempool.space" },
  cached: {
    balance: {
      confirmed: 150_000,
      trusted_pending: 0,
      untrusted_pending: 0,
      pending_net_sats: null,
      immature: 0,
      total: 150_000,
    },
    tx_count: 1,
  },
};

const SNAPSHOT: WalletSnapshot = {
  meta: WALLET,
  balance: WALLET.cached.balance,
  txs: [
    {
      txid: "ab".repeat(32),
      net_sats: 150_000,
      fee_sats: 210,
      status: { state: "confirmed", height: 199_990, timestamp: 1_755_000_000 },
      confirmations: 11,
    },
  ],
  tip_height: 200_000,
  truncated: false,
};

/** What the core answers when no address was paid twice. */
const NO_REUSE: AddressReuse = {
  kind: "addresses",
  count: 0,
  external: [],
  internal: [],
  truncated: false,
};

const POLICY_AT = 1_755_000_100;

/** The core's reading of the fixture wallet: one key, nothing else. */
const SINGLE_KEY_POLICY: PolicySnapshot = {
  kind: "single_key",
  script: "segwit",
  descriptor: "wpkh([9a6a2580/84'/1'/0']tpub.../<0;1>/*)#aaaaaaaa",
  policy: "pk(Key A)",
  keys: [
    {
      id: "k0",
      label: "Key A",
      fingerprint: "9a6a2580",
      origin_path: "m/84'/1'/0'",
      key_short: "tpubDDnG…so9Kks",
    },
  ],
  branches: [
    {
      id: "b0",
      role: "primary",
      label: "Primary",
      summary: "Key A",
      condition: { kind: "key", key_id: "k0" },
      timelocks: [],
      state: { kind: "spendable_now" },
      spendable_now: true,
      tone: "confirmed",
      coins: [],
    },
  ],
  tip_height: 200_000,
  computed_at: POLICY_AT,
  time_basis: "wall_clock",
  coins: 1,
  has_timelocks: false,
};

const KEY_A: PolicyKey = {
  id: "k0",
  label: "Key A",
  fingerprint: "3442193e",
  origin_path: null,
  key_short: "xpubA…aaaaaa",
};
const KEY_B: PolicyKey = {
  id: "k1",
  label: "Key B",
  fingerprint: "5c1bd648",
  origin_path: "m/48'/1'/0'/2'",
  key_short: "xpubB…bbbbbb",
};
const KEY_C: PolicyKey = {
  id: "k2",
  label: "Key C",
  fingerprint: "bd16bee5",
  origin_path: null,
  key_short: "xpubC…cccccc",
};

/** 42 480 blocks to go on the nearest coin: 295 days at ten minutes a block. */
const NEXT_COIN = {
  remaining_blocks: 42_480,
  remaining_seconds: 42_480 * 600,
  unlocks_at_unix: POLICY_AT + 42_480 * 600,
};

/** A Liana-style wallet: Key A any time, Key B after a year-long wait,
    the primary path first as the core lists it. */
const LIANA_POLICY: PolicySnapshot = {
  kind: "miniscript",
  script: "witness_script",
  descriptor: "wsh(or_d(pk(xpubA.../0/*),and_v(v:pkh(xpubB.../0/*),older(52560))))#cccccccc",
  policy: "or(pk(Key A),and(pk(Key B),older(52560)))",
  keys: [KEY_A, KEY_B],
  branches: [
    {
      id: "b0",
      role: "primary",
      label: "Primary",
      summary: "Key A",
      condition: { kind: "key", key_id: "k0" },
      timelocks: [],
      state: { kind: "spendable_now" },
      spendable_now: true,
      tone: "confirmed",
      coins: [],
    },
    {
      id: "b1",
      role: "recovery",
      label: "Recovery",
      summary: "Key B, once a coin has waited 52,560 blocks",
      condition: {
        kind: "thresh",
        k: 2,
        n: 2,
        items: [
          { kind: "key", key_id: "k1" },
          { kind: "older", lock: { kind: "blocks", blocks: 52_560 } },
        ],
      },
      timelocks: [
        {
          lock: { kind: "relative", lock: { kind: "blocks", blocks: 52_560 } },
          required: true,
          state: { kind: "per_coin", unlocked: 1, waiting: 0, locked: 2, next: NEXT_COIN },
        },
      ],
      state: { kind: "per_coin", unlocked: 1, waiting: 0, locked: 2, next: NEXT_COIN },
      spendable_now: false,
      tone: "neutral",
      coins: [],
    },
  ],
  tip_height: 200_000,
  computed_at: POLICY_AT,
  time_basis: "wall_clock",
  coins: 3,
  has_timelocks: true,
};

const MULTISIG_POLICY: PolicySnapshot = {
  kind: "multisig",
  script: "witness_script",
  descriptor: "wsh(sortedmulti(2,xpubA.../0/*,xpubB.../0/*,xpubC.../0/*))#dddddddd",
  policy: "thresh(2,pk(Key A),pk(Key B),pk(Key C))",
  keys: [KEY_A, KEY_B, KEY_C],
  branches: [
    {
      id: "b0",
      role: "primary",
      label: "Primary",
      summary: "Any 2 of 3 keys",
      condition: {
        kind: "thresh",
        k: 2,
        n: 3,
        items: [
          { kind: "key", key_id: "k0" },
          { kind: "key", key_id: "k1" },
          { kind: "key", key_id: "k2" },
        ],
      },
      timelocks: [],
      state: { kind: "spendable_now" },
      spendable_now: true,
      tone: "confirmed",
      coins: [],
    },
  ],
  tip_height: 200_000,
  computed_at: POLICY_AT,
  time_basis: "wall_clock",
  coins: 0,
  has_timelocks: false,
};

/** `sortedmulti(1, A, B)`: one threshold to the core's kind, and one
    branch per key in its list, each a primary path of its own. */
const ANY_KEY_POLICY: PolicySnapshot = {
  ...MULTISIG_POLICY,
  descriptor: "wsh(sortedmulti(1,xpubA.../0/*,xpubB.../0/*))#eeeeeeee",
  policy: "or(pk(Key A),pk(Key B))",
  keys: [KEY_A, KEY_B],
  branches: [
    {
      id: "b0",
      role: "primary",
      label: "Primary",
      summary: "Key A",
      condition: { kind: "key", key_id: "k0" },
      timelocks: [],
      state: { kind: "spendable_now" },
      spendable_now: true,
      tone: "confirmed",
      coins: [],
    },
    {
      id: "b1",
      role: "primary",
      label: "Primary B",
      summary: "Key B",
      condition: { kind: "key", key_id: "k1" },
      timelocks: [],
      state: { kind: "spendable_now" },
      spendable_now: true,
      tone: "confirmed",
      coins: [],
    },
  ],
};

/** `sortedmulti(1, A, B, C)` as the core sends it now: one branch whose
    threshold is any one of three keys. */
const ANY_OF_THREE_POLICY: PolicySnapshot = {
  ...MULTISIG_POLICY,
  descriptor: "wsh(sortedmulti(1,xpubA.../0/*,xpubB.../0/*,xpubC.../0/*))#ffffffff",
  policy: "or(pk(Key A),pk(Key B),pk(Key C))",
  branches: [
    {
      id: "b0",
      role: "primary",
      label: "Primary",
      summary: "any of 3 keys",
      condition: {
        kind: "thresh",
        k: 1,
        n: 3,
        items: [
          { kind: "key", key_id: "k0" },
          { kind: "key", key_id: "k1" },
          { kind: "key", key_id: "k2" },
        ],
      },
      timelocks: [],
      state: { kind: "spendable_now" },
      spendable_now: true,
      tone: "confirmed",
      coins: [],
    },
  ],
};

const ADDRESS_POLICY: PolicySnapshot = {
  kind: "address",
  script: "segwit",
  descriptor: "tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx",
  policy: "address",
  keys: [],
  branches: [],
  tip_height: 200_000,
  computed_at: POLICY_AT,
  time_basis: "wall_clock",
  coins: 1,
  has_timelocks: false,
};

/** The height-locked wallet before its first sync: no tip, so the core
    reports the lock ahead with nothing left to say about it. */
function unsynced(): PolicySnapshot {
  const base = heightLocked(1_432);
  const unknown = { remaining_blocks: null, remaining_seconds: null, unlocks_at_unix: null };
  return {
    ...base,
    tip_height: null,
    branches: base.branches.map((branch) => ({
      ...branch,
      state: { kind: "locked", until: unknown },
      timelocks: branch.timelocks.map((timelock) => ({
        ...timelock,
        state: { kind: "locked", until: unknown },
      })),
    })),
  };
}

/** Key A behind an absolute time lock `seconds` ahead of the clock: a
    lock the chain judges by a median time that trails the clock. */
function timeLocked(seconds: number, tone: BranchTone): PolicySnapshot {
  const unix = POLICY_AT + seconds;
  const remaining = { remaining_blocks: null, remaining_seconds: seconds, unlocks_at_unix: unix };
  return {
    ...SINGLE_KEY_POLICY,
    kind: "miniscript",
    script: "witness_script",
    policy: `and(pk(Key A),after(${unix}))`,
    coins: 0,
    has_timelocks: true,
    branches: [
      {
        id: "b0",
        role: "primary",
        label: "Primary",
        summary: "Key A after 2025-08-22",
        condition: {
          kind: "thresh",
          k: 2,
          n: 2,
          items: [
            { kind: "key", key_id: "k0" },
            { kind: "after", lock: { kind: "time", unix } },
          ],
        },
        timelocks: [
          {
            lock: { kind: "absolute", lock: { kind: "time", unix } },
            required: true,
            state: { kind: "locked", until: remaining },
          },
        ],
        state: { kind: "locked", until: remaining },
        spendable_now: false,
        tone,
        coins: [],
      },
    ],
  };
}

/** Key A behind an absolute height lock still `blocks` ahead of the tip:
    the only path, and it waits, in the tone the core gives it. */
function heightLocked(blocks: number, tone: BranchTone = "neutral"): PolicySnapshot {
  const height = 200_000 + blocks;
  const remaining = {
    remaining_blocks: blocks,
    remaining_seconds: blocks * 600,
    unlocks_at_unix: POLICY_AT + blocks * 600,
  };
  return {
    ...SINGLE_KEY_POLICY,
    kind: "miniscript",
    script: "witness_script",
    policy: `and(pk(Key A),after(${height}))`,
    coins: 0,
    has_timelocks: true,
    branches: [
      {
        id: "b0",
        role: "primary",
        label: "Primary",
        summary: `Key A after block ${height}`,
        condition: {
          kind: "thresh",
          k: 2,
          n: 2,
          items: [
            { kind: "key", key_id: "k0" },
            { kind: "after", lock: { kind: "height", height } },
          ],
        },
        timelocks: [
          {
            lock: { kind: "absolute", lock: { kind: "height", height } },
            required: true,
            state: { kind: "locked", until: remaining },
          },
        ],
        state: { kind: "locked", until: remaining },
        spendable_now: false,
        tone,
        coins: [],
      },
    ],
  };
}

const PARSED_TPUB: ParsedInput = {
  kind: "extended_key",
  networks: ["signet", "testnet4", "regtest"],
  payload: {
    type: "descriptors",
    external: "wpkh(tpub.../0/*)#aaaaaaaa",
    internal: "wpkh(tpub.../1/*)#bbbbbbbb",
    script: "segwit",
  },
  warnings: ["assumed_segwit"],
  script_options: ["legacy", "nested_segwit", "segwit", "taproot"],
  derivation: { receive: "0/*", change: "1/*", origin: null },
  derivation_editable: true,
  preview_address: "tb1qpreview0segwit000000000000000000000000",
};

/** What the core answers when the user picks Taproot for the same key. */
const PARSED_TPUB_TAPROOT: ParsedInput = {
  ...PARSED_TPUB,
  payload: {
    type: "descriptors",
    external: "tr(tpub.../0/*)#cccccccc",
    internal: "tr(tpub.../1/*)#dddddddd",
    script: "taproot",
  },
  warnings: [],
  preview_address: "tb1ppreview0taproot00000000000000000000000",
};

const PRICE_HISTORY = {
  points: [
    { t: 1_754_000_000, rate: 90_000 },
    { t: 1_754_500_000, rate: 95_000 },
    { t: 1_755_000_000, rate: 100_000 },
  ],
  currency: "eur",
  source: "coingecko",
  range: "month",
  at: 1_755_000_000,
};

/** The live watch as the core reports it while it does not run. */
const LIVE_OFF = {
  state: "off",
  transport: null,
  server: null,
  detail: null,
  watched_scripts: 0,
  pushed_scripts: 0,
  left_out_scripts: 0,
  left_out_wallets: 0,
  wallets: [],
};

/** The live watch short of room: this wallet heard in part, another
    one not at all. */
const LIVE_SHORT = {
  ...LIVE_OFF,
  state: "connected",
  transport: "electrum",
  server: "electrum.example.org",
  watched_scripts: 2_000,
  pushed_scripts: 2_000,
  left_out_scripts: 1_240,
  left_out_wallets: 2,
  wallets: [
    { wallet_id: "w-1", coverage: "partial", watched_scripts: 200, left_out_scripts: 1_040 },
    { wallet_id: "w-2", coverage: "sync_only", watched_scripts: 0, left_out_scripts: 200 },
  ],
  left_out: {
    reason: "live_limit",
    limits: { per_wallet: 200, total: 2_000 },
    own_node: false,
    remedy: { type: "own_node", limits: { per_wallet: 20_000, total: 20_000 } },
  },
};

/** What the core publishes for signet, the workspace network here. */
const PUBLIC_SERVERS = [
  {
    id: "mempool.space",
    label: "mempool.space",
    protocol: "esplora",
    url: "https://mempool.space/signet/api",
    self_signed: false,
  },
  {
    id: "blockstream.info",
    label: "blockstream.info",
    protocol: "esplora",
    url: "https://blockstream.info/signet/api",
    self_signed: false,
  },
  {
    id: "electrum:mempool.space",
    label: "mempool.space:60602",
    protocol: "electrum",
    url: "ssl://mempool.space:60602",
    self_signed: false,
  },
  {
    id: "electrum:own.example",
    label: "own.example:50002",
    protocol: "electrum",
    url: "ssl://own.example:50002",
    self_signed: true,
  },
];

/** `revealedUpTo`: the last index handed out before, by an earlier
    visit or a sync; none by default, as for a wallet just added. */
function receiveEntries(lookahead: number, revealedUpTo = -1): AddressEntry[] {
  return Array.from({ length: lookahead + 1 }, (_, index) => ({
    index,
    address: `tb1qexampleaddress${index}xxxxxxxxxxxxxxxxxxxx`,
    used: false,
    derivation: `m/84'/1'/0'/0/${index}`,
    revealed: index <= revealedUpTo,
  }));
}

/** The IPC surface shared by most suites; tests override per case. */
/** The same vault with fiat display turned on, which is what the
    overview price follows. The preference lives in the vault, so
    setting the store alone is undone by the hydration on open. */
function withFiat(overrides: Record<string, (args: Record<string, unknown>) => unknown> = {}) {
  return walletIpc({
    get_settings: () => ({
      ...SETTINGS,
      preferences: { ...PREFERENCES, fiat: true },
    }),
    ...overrides,
  });
}

function walletIpc(
  overrides: Record<string, (args: Record<string, unknown>) => unknown> = {},
  { events = false }: { events?: boolean } = {},
) {
  // What the core holds of the preferences: the ones the vault answers,
  // with every change applied.
  const vault = (overrides.get_settings?.({}) ?? SETTINGS) as Settings;
  const held = preferencesHeld(vault.preferences);
  // The source the price comes from, as the core answers it: the
  // preferences' own.
  let source = vault.preferences.price_source;
  mockIPC((cmd, args) => {
    const payload = (args ?? {}) as Record<string, unknown>;
    if (overrides[cmd]) return overrides[cmd](payload);
    switch (cmd) {
      case "get_settings":
        return SETTINGS;
      case "public_servers":
        return PUBLIC_SERVERS;
      case "list_wallets":
        return [WALLET];
      case "wallet_snapshot":
        return SNAPSHOT;
      case "utxos":
        return [
          {
            txid: "cd".repeat(32),
            vout: 0,
            address: "tb1qutxoaddress",
            value_sats: 150_000,
            status: { state: "confirmed", height: 199_990, timestamp: 1_755_000_000 },
            confirmations: 11,
            keychain: "external",
            derivation_index: 0,
            reused: false,
          },
        ];
      case "receive_addresses":
        return receiveEntries(Number(payload.lookahead ?? 0));
      case "reveal_receive_address":
        return null;
      // The address is read before it is saved; these tests type good
      // ones.
      case "parse_backend":
        return {
          kind: "electrum",
          url: String(payload.input),
          host: "",
          port: null,
          tls: true,
          onion: false,
        };
      case "wallet_policy":
        return SINGLE_KEY_POLICY;
      case "recent_broadcasts":
        return [];
      case "sync_all":
        return { reports: [], failures: [] };
      case "set_app_pref":
        return undefined;
      case "set_preferences": {
        const stored = held(payload.change as PreferencesChange);
        source = stored.price_source;
        return stored;
      }
      case "price_table":
        return PRICE_TABLE;
      case "fetch_price":
        return fresh({ rate: 100_000, currency: "eur", source, at: 1_755_000_000 });
      case "fetch_price_history":
        return { ...PRICE_HISTORY, source };
      // The live watch is off unless a test turns it on.
      case "live_status":
        return { enabled: false, status: LIVE_OFF };
      case "address_list":
        return {
          external: [
            { index: 0, address: "tb1qexternalzero", used: true, balance_sats: 0 },
            { index: 1, address: "tb1qexternalone", used: false, balance_sats: 150_000 },
          ],
          internal: [
            { index: 0, address: "tb1qchangezero", used: true, balance_sats: 0 },
          ],
          truncated: false,
          reuse: NO_REUSE,
        };
      default:
        throw new Error(`unexpected command ${cmd} ${JSON.stringify(args)}`);
    }
  }, { shouldMockEvents: events });
}

function renderApp(
  client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  }),
) {
  return render(
    <QueryClientProvider client={client}>
      <App />
    </QueryClientProvider>,
  );
}

function sidebar() {
  return within(screen.getByRole("navigation", { name: "Navigation" }));
}

/** Opens Settings from the sidebar, then one of its sections. */
async function openSettings(user: ReturnType<typeof userEvent.setup>, section: string) {
  await user.click(sidebar().getByRole("button", { name: "Settings" }));
  const nav = await screen.findByRole("navigation", { name: "Settings sections" });
  await user.click(within(nav).getByRole("button", { name: section }));
}

/** jsdom lays nothing out: reorderable rows are declared 40px tall and
    48px apart, in the order they stand in the document. */
function mockRowGeometry() {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(function (
    this: HTMLElement,
  ) {
    const rows = [...document.querySelectorAll("[data-reorder-row]")];
    const index = rows.indexOf(this);
    const top = index === -1 ? 0 : index * 48;
    const bottom = index === -1 ? 0 : top + 40;
    return { top, bottom, height: bottom - top, left: 0, right: 0, width: 0, x: 0, y: top } as DOMRect;
  });
}

/** Picks a row of the shared Select by its visible label. */
async function choose(user: ReturnType<typeof userEvent.setup>, name: string | RegExp, label: string) {
  await user.click(screen.getByRole("combobox", { name }));
  const list = await screen.findByRole("listbox", { name });
  await user.click(within(list).getByRole("option", { name: new RegExp(`^${label}`) }));
}

/** A preview as the core returns it for a signed, well-formed
    transaction spending one watched coin. */
const PREVIEW = {
  txid: "ab".repeat(32),
  source: "psbt",
  network: "signet",
  inputs: [
    {
      txid: "cd".repeat(32),
      vout: 0,
      value_sats: 150_000,
      address: "tb1qutxoaddress",
      signed: true,
      wallet: { id: "w-1", name: "Cold storage" },
    },
  ],
  outputs: [
    { index: 0, value_sats: 100_000, address: "tb1qsomeoneelse", op_return: null, wallet: null, change: false },
    {
      index: 1,
      value_sats: 49_000,
      address: "tb1qchangezero",
      op_return: null,
      wallet: { id: "w-1", name: "Cold storage" },
      change: true,
    },
  ],
  fee_sats: 1_000,
  fee_rate_sat_vb: 7.1,
  fee_rate_basis: "exact",
  fee_unknown_reason: null,
  amounts_declared: false,
  amounts_listed: false,
  vsize: 141,
  weight: 561,
  size: 222,
  version: 2,
  locktime: 0,
  rbf: true,
  readiness: "ready",
  // The core answers the tone: a screen never derives it.
  warnings: [
    {
      kind: "spends_watched",
      severity: "info",
      message: "Spends coins of Cold storage.",
      blocking: false,
    },
  ],
  hex: "02000000deadbeef",
};

beforeEach(() => {
  useUi.setState({
    view: "home",
    settingsSection: "general",
    activeWalletId: null,
    selectedTxid: null,
    addWalletOpen: false,
    sidebarCollapsed: false,
    masked: false,
    theme: "light",
    unit: "btc",
    fiatEnabled: false,
    fiatCurrency: "eur",
    fiatSource: "coingecko",
    priceRange: "month",
    explorerAck: false,
    toast: null,
    syncErrors: {},
    tour: "closed",
    tourDismissed: false,
    syncTurns: {},
    syncingAll: null,
    syncAllEnded: {},
  });
  useBackendSave.setState(useBackendSave.getInitialState());
});

describe("empty workspace", () => {
  beforeEach(() => {
    mockIPC((cmd) => {
      switch (cmd) {
        case "get_settings":
          return SETTINGS;
        case "list_wallets":
          return [];
        default:
          throw new Error(`unexpected command ${cmd}`);
      }
    });
  });

  it("shows the empty state and disables the wallet pages", async () => {
    renderApp();
    expect(await screen.findByText("No wallets watched yet")).toBeInTheDocument();
    // One action in the canvas, one in the sidebar switcher slot.
    expect(screen.getAllByRole("button", { name: /add a wallet/i })).toHaveLength(2);
    // The overview is the empty page itself: open, and marked so.
    const overview = sidebar().getByRole("button", { name: "Overview" });
    expect(overview).toBeEnabled();
    expect(overview).toHaveAttribute("aria-current", "page");
    for (const name of ["Transactions", "UTXOs", "Policy", "Receive", "Broadcast", "Export"]) {
      expect(sidebar().getByRole("button", { name })).toBeDisabled();
    }
    // Settings stays reachable without a wallet.
    expect(sidebar().getByRole("button", { name: "Settings" })).toBeEnabled();
  });

  /** A first launch often goes to Settings before adding a wallet: the
      overview brings it back to the empty page, from any section. */
  it.each(["General", "About"])("comes back from Settings › %s to the empty page", async (section) => {
    const user = userEvent.setup();
    renderApp();
    await screen.findByText("No wallets watched yet");
    await openSettings(user, section);
    expect(screen.queryByText("No wallets watched yet")).not.toBeInTheDocument();
    const overview = sidebar().getByRole("button", { name: "Overview" });
    expect(overview).not.toHaveAttribute("aria-current");

    await user.click(overview);
    expect(await screen.findByText("No wallets watched yet")).toBeInTheDocument();
    expect(overview).toHaveAttribute("aria-current", "page");
    expect(sidebar().getByRole("button", { name: "Settings" })).not.toHaveAttribute("aria-current");
  });

  /** The first screen of an empty vault presents the app by name, once;
      a network that only lacks wallets keeps the watermark. */
  it("shows the lockup on an empty vault only", async () => {
    const first = renderApp();
    const main = () => within(screen.getByRole("main"));
    await screen.findByText("No wallets watched yet");
    await waitFor(() =>
      expect(main().getByRole("img", { name: "Gerfaut" })).toBeInTheDocument(),
    );
    first.unmount();

    mockIPC((cmd, args) => {
      switch (cmd) {
        case "get_settings":
          return SETTINGS;
        case "list_wallets":
          // A wallet on another network than the one shown.
          return (args as { network?: string }).network == null ? [WALLET] : [];
        default:
          throw new Error(`unexpected command ${cmd}`);
      }
    });
    renderApp();
    await screen.findByText("No wallets watched yet");
    expect(main().queryByRole("img", { name: "Gerfaut" })).not.toBeInTheDocument();
  });
});

describe("a vault that did not open", () => {
  /** A second Gerfaut on the same vault: the window says so and how to
      get out of it, and a retry once the other one is closed opens the
      app where it was. */
  it("says another Gerfaut holds the vault, and opens once it lets go", async () => {
    let held = true;
    mockIPC((cmd) => {
      switch (cmd) {
        case "startup_failure":
          return held
            ? {
                kind: "vault_in_use",
                message: "the vault is already open in another Gerfaut process",
              }
            : null;
        case "retry_open":
          held = false;
          return undefined;
        case "get_settings":
          if (held) throw "state not managed for field `state` on command `get_settings`";
          return SETTINGS;
        case "list_wallets":
          return [];
        default:
          throw new Error(`unexpected command ${cmd}`);
      }
    });
    renderApp();
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Gerfaut is already open");
    expect(alert).toHaveTextContent("Switch to that window, or close it and try again.");
    // Never the screen of a broken vault.
    expect(screen.queryByText(/could not be opened/)).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("No wallets watched yet")).toBeInTheDocument();
    expect(screen.queryByText("Gerfaut is already open")).not.toBeInTheDocument();
  });

  it("says why any other open failed, and keeps the retry", async () => {
    mockIPC((cmd) => {
      switch (cmd) {
        case "startup_failure":
          return { kind: "vault", message: "vault i/o error: access is denied" };
        case "retry_open":
          throw { kind: "vault", message: "vault i/o error: the disk is gone" };
        default:
          throw new Error(`unexpected command ${cmd}`);
      }
    });
    renderApp();
    expect(await screen.findByText("The vault could not be opened")).toBeInTheDocument();
    expect(screen.getByText("Vault i/o error: access is denied.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    // The new reason takes the old one's place.
    expect(await screen.findByText("Vault i/o error: the disk is gone.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeEnabled();
  });
});

describe("overview", () => {
  beforeEach(() => walletIpc());

  it("renders the fixed dashboard: balance, counts, price, status, charts", async () => {
    renderApp();
    expect(await screen.findByText("0.00150000")).toBeInTheDocument();
    expect(screen.getByText("Total balance")).toBeInTheDocument();
    expect(screen.getByText("Bitcoin price")).toBeInTheDocument();
    expect(screen.getByText("Latest activity")).toBeInTheDocument();
    expect(screen.getByText("Received")).toBeInTheDocument();
    expect(screen.getByText("Balance history")).toBeInTheDocument();
    expect(screen.getByText("Watch status")).toBeInTheDocument();
    // Counts lead to their pages.
    expect(await screen.findByRole("button", { name: /1 UTXO/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /1 transaction/ })).toBeInTheDocument();
    // The freshness line lives in Watch status only, not under the title.
    expect(screen.queryByText(/synced .* mempool\.space/i)).not.toBeInTheDocument();
    expect(screen.getByText("Backend")).toBeInTheDocument();
    // Nothing to customize: the dashboard is fixed.
    expect(screen.queryByRole("button", { name: /customize/i })).not.toBeInTheDocument();
    // One unit only: no sats echo under the BTC figure.
    expect(screen.queryByText(/150 000 sats/)).not.toBeInTheDocument();
    // The fee card is gone: fees were never a watch-only question. Two
    // shortcuts into the settings hold its place.
    expect(screen.queryByText("Network fees")).not.toBeInTheDocument();
    expect(screen.getByText("Shortcuts")).toBeInTheDocument();
  });

  it("says nothing and asks nobody while fiat display is off", async () => {
    // A price request is a request to a third party, in the clear, at
    // the moment this machine opened a bitcoin wallet. Fiat is off by
    // default, and the card used to ask anyway.
    const seen: string[] = [];
    walletIpc({
      fetch_price_history: () => {
        seen.push("fetch_price_history");
        return PRICE_HISTORY;
      },
    });
    renderApp();

    expect(
      await screen.findByText("Turn on fiat value in Settings to see the price."),
    ).toBeInTheDocument();
    // No range to pick over a price nobody fetched.
    expect(screen.queryByRole("radio", { name: "1D" })).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByText("Total balance")).toBeInTheDocument());
    expect(seen).toEqual([]);
  });

  it("shows the price with a signed change pill, no chart", async () => {
    withFiat();
    renderApp();
    // 90k -> 100k over the mocked series.
    expect(await screen.findByText("+11.1%")).toBeInTheDocument();
    expect(screen.queryByRole("img", { name: /bitcoin price/i })).not.toBeInTheDocument();
    // The compact widget offers no Max range; mempool.space, the
    // default, serves the others.
    expect(screen.queryByRole("radio", { name: "Max" })).not.toBeInTheDocument();
    for (const range of ["1D", "1W", "1M", "1Y"]) {
      expect(screen.getByRole("radio", { name: range })).toBeInTheDocument();
    }
  });

  it("offers the ranges CoinGecko serves", async () => {
    walletIpc({
      get_settings: () => ({
        ...SETTINGS,
        preferences: { ...PREFERENCES, fiat: true, price_source: "coingecko" },
      }),
    });
    renderApp();
    expect(await screen.findByText("+11.1%")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "1D" })).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "1W" })).toBeInTheDocument();
    expect(screen.queryByRole("radio", { name: "Max" })).not.toBeInTheDocument();
  });

  /** With an onion backend the core sends the price through Tor, and
      nothing at all while Tor cannot be had: the card says that, not
      that the source failed to answer. */
  it("says Tor is out of reach instead of blaming the price source", async () => {
    withFiat({
      fetch_price_history: () =>
        Promise.reject({ kind: "tor", message: "tor: no Tor proxy answers at 127.0.0.1:9050" }),
    });
    renderApp();
    expect(
      await screen.findByText("Tor is not available, so no price was asked.", undefined, {
        timeout: 5000,
      }),
    ).toBeInTheDocument();
    expect(screen.queryByText("The price source did not answer.")).not.toBeInTheDocument();
  });

  it("charts the wallet balance over its life", async () => {
    renderApp();
    expect(
      await screen.findByRole("img", { name: /wallet balance over time/i }),
    ).toBeInTheDocument();
  });

  it("states a failed sync on the dashboard instead of a silent figure", async () => {
    useUi.setState({ syncErrors: { [WALLET.id]: "mempool.space: connection timed out" } });
    renderApp();
    const page = within(await screen.findByRole("main"));
    expect(await page.findByText("Sync failed")).toBeInTheDocument();
    expect(screen.getByText("Sync failed: showing the last known balance.")).toBeInTheDocument();
    expect(screen.getByText("mempool.space: connection timed out.")).toBeInTheDocument();
  });

  it("shows why a sync failed under the status", async () => {
    const why = "sync failed via blockstream.info: timed out after 60 s";
    useUi.setState({ syncErrors: { [WALLET.id]: why } });
    renderApp();
    const page = within(await screen.findByRole("main"));
    expect(await page.findByText("Sync failed")).toBeInTheDocument();
    // The reason sits on the card, not behind a hover. It is clamped to
    // two lines, with the whole sentence kept in the tooltip.
    const detail = screen.getByText(sentence(why));
    expect(detail).toBeVisible();
    expect(detail).toHaveClass("line-clamp-2");
    expect(detail).toHaveAttribute("title", sentence(why));
    // Said once: the pill no longer carries the sentence as a label too.
    expect(screen.queryByLabelText(/^Sync failed:/)).not.toBeInTheDocument();
  });

  it("says nothing under a balance with nothing in flight", async () => {
    renderApp();
    expect(await screen.findByText("0.00150000")).toBeInTheDocument();
    // The normal state does not announce itself: no note, no clock.
    expect(screen.queryByText(/all funds confirmed/i)).not.toBeInTheDocument();
    expect(screen.queryByText("pending")).not.toBeInTheDocument();
  });

  it("shows what of the total is still out of a block, signed", async () => {
    walletIpc({
      wallet_snapshot: () => ({
        ...SNAPSHOT,
        balance: { ...SNAPSHOT.balance, total: 200_000, pending_net_sats: 50_000 },
      }),
    });
    renderApp();
    // The total already counts the arriving funds; the line under it
    // says how much of it is still waiting, in the unit of the total.
    expect(await screen.findByText("0.00200000")).toBeInTheDocument();
    expect(screen.getByText("+0.00050000 BTC")).toBeInTheDocument();
    expect(screen.getByText("pending")).toBeInTheDocument();
    expect(screen.queryByText(/includes pending/i)).not.toBeInTheDocument();
  });

  it("signs a spend the chain has not taken yet as a minus", async () => {
    walletIpc({
      wallet_snapshot: () => ({
        ...SNAPSHOT,
        balance: { ...SNAPSHOT.balance, total: 69_000, pending_net_sats: -31_000 },
      }),
    });
    renderApp();
    expect(await screen.findByText("-0.00031000 BTC")).toBeInTheDocument();
  });

  it("lets a sync failure outrank the pending line", async () => {
    useUi.setState({ syncErrors: { [WALLET.id]: "mempool.space: connection timed out" } });
    walletIpc({
      wallet_snapshot: () => ({
        ...SNAPSHOT,
        balance: { ...SNAPSHOT.balance, pending_net_sats: 50_000 },
      }),
    });
    renderApp();
    // A figure whose source is in doubt is not one to detail.
    expect(
      await screen.findByText("Sync failed: showing the last known balance."),
    ).toBeInTheDocument();
    expect(screen.queryByText("+0.00050000 BTC")).not.toBeInTheDocument();
  });

  it("never pretends a wallet that has not synced holds nothing", async () => {
    const unsynced: WalletMeta = { ...WALLET, last_sync: null };
    walletIpc({
      list_wallets: () => [unsynced],
      wallet_snapshot: () => ({ ...SNAPSHOT, meta: unsynced, txs: [] }),
    });
    renderApp();
    expect(await screen.findByText("Not synced yet.")).toBeInTheDocument();
  });

  /** A first sync still running has fetched nothing: a zero, a
      "never" and an empty list would be read as answers. */
  it("says a first sync runs, where it would say the wallet never synced", async () => {
    const unsynced: WalletMeta = { ...WALLET, last_sync: null };
    walletIpc(
      {
        list_wallets: () => [unsynced],
        wallet_snapshot: () => ({ ...SNAPSHOT, meta: unsynced, txs: [] }),
        wallet_sync_states: () => [],
      },
      { events: true },
    );
    renderApp();
    const page = within(await screen.findByRole("main"));
    expect(await page.findByText("Not synced yet.")).toBeInTheDocument();
    // Listening is asynchronous: give the listeners a turn.
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));

    await act(() => emit("sync://state", { wallet_id: WALLET.id, state: "syncing" }));
    // The balance, the watch status and the activity; the curve says
    // what is being read.
    expect(await page.findAllByText("Syncing…")).toHaveLength(3);
    expect(page.getByText(/^Reading this wallet.s history/)).toBeInTheDocument();
    expect(page.queryByText("Not synced yet.")).not.toBeInTheDocument();
    expect(page.queryByText("never")).not.toBeInTheDocument();
    expect(page.queryByText(/No transactions yet/)).not.toBeInTheDocument();
    // No figure before an answer: a dash for the balance and the
    // counts, in the page and under the wallet's name in the rail.
    expect(page.getByRole("button", { name: /—\s*transactions/ })).toBeInTheDocument();
    expect(page.getByRole("button", { name: /—\s*UTXOs/ })).toBeInTheDocument();
    expect(page.queryByText(/BTC/)).not.toBeInTheDocument();
    const selector = screen.getByRole("button", { name: `Wallet: ${WALLET.name}` });
    expect(within(selector).getByText("—")).toBeInTheDocument();

    // The list waits too: an empty one would say the wallet has no history.
    await userEvent.setup().click(page.getByRole("button", { name: /—\s*transactions/ }));
    expect(await screen.findByRole("heading", { name: "Transactions" })).toBeInTheDocument();
    expect(screen.queryByText("No transactions yet")).not.toBeInTheDocument();
  });

  it("navigates from the count rows", async () => {
    renderApp();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /1 UTXO/ }));
    expect(await screen.findByRole("heading", { name: /utxos/i })).toBeInTheDocument();
  });

  it("opens the settings on the section a shortcut names", async () => {
    renderApp();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /backup & sync/i }));
    expect(await screen.findByRole("heading", { name: /settings/i })).toBeInTheDocument();
    expect(useUi.getState().settingsSection).toBe("backup");

    await user.click(sidebar().getByRole("button", { name: "Overview" }));
    // The row says where it leads, for a reader who cannot see the icon.
    await user.click(
      await screen.findByRole("button", { name: /manage wallets, rename, reorder, remove/i }),
    );
    expect(useUi.getState().view).toBe("settings");
    expect(useUi.getState().settingsSection).toBe("wallets");
  });

  it("says how much of the wallet the live watch hears, only while it is short of room", async () => {
    walletIpc({ live_status: () => ({ enabled: true, status: LIVE_SHORT }) });
    const first = renderApp();
    const status = within(await screen.findByRole("region", { name: "Watch status" }));
    expect(await status.findByText("Live watch")).toBeInTheDocument();
    expect(status.getByText("Partly live")).toBeInTheDocument();
    expect(status.getByText("1 040 addresses wait for the next sync.")).toBeInTheDocument();
    first.unmount();

    // Room for every address: every wallet is live, and nothing is said.
    walletIpc({
      live_status: () => ({
        enabled: true,
        status: {
          ...LIVE_SHORT,
          left_out_scripts: 0,
          left_out_wallets: 0,
          wallets: [{ wallet_id: "w-1", coverage: "live", watched_scripts: 36, left_out_scripts: 0 }],
          left_out: null,
        },
      }),
    });
    renderApp();
    const calm = within(await screen.findByRole("region", { name: "Watch status" }));
    await waitFor(() => expect(calm.getByText("Block")).toBeInTheDocument());
    expect(calm.queryByText("Live watch")).not.toBeInTheDocument();
    expect(calm.queryByText("Live")).not.toBeInTheDocument();
  });

  it("leads from the watch status to the node settings", async () => {
    renderApp();
    const user = userEvent.setup();
    const status = within(await screen.findByRole("region", { name: "Watch status" }));
    await user.click(status.getByRole("button", { name: "Node settings →" }));
    expect(useUi.getState().view).toBe("settings");
    expect(useUi.getState().settingsSection).toBe("network");
  });

  it("renames the wallet from its title", async () => {
    const renames: Record<string, unknown>[] = [];
    walletIpc({
      rename_wallet: (args) => {
        renames.push(args);
        return undefined;
      },
    });
    renderApp();
    const user = userEvent.setup();
    expect(await screen.findByRole("heading", { name: "Cold storage" })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Rename Cold storage" }));
    // The title becomes the field, prefilled and ready to overtype; the
    // page keeps its heading meanwhile.
    const field = screen.getByRole("textbox", { name: "Wallet name" });
    expect(field).toHaveFocus();
    expect(field).toHaveValue("Cold storage");
    expect(screen.getByRole("heading", { name: "Cold storage" })).toContainElement(field);
    await user.clear(field);
    await user.type(field, "  Vault {Enter}");
    await waitFor(() => expect(renames).toEqual([{ id: "w-1", name: "Vault" }]));
    // The accepted name shows at once, and the keyboard lands back on
    // the title it left.
    expect(await screen.findByRole("heading", { name: "Vault" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Rename Vault" })).toHaveFocus();
  });

  it("writes nothing for an escaped, unchanged or empty name", async () => {
    const renames: Record<string, unknown>[] = [];
    walletIpc({
      rename_wallet: (args) => {
        renames.push(args);
        return undefined;
      },
    });
    renderApp();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Rename Cold storage" }));
    await user.clear(screen.getByRole("textbox", { name: "Wallet name" }));
    await user.keyboard("Nope{Escape}");
    expect(screen.getByRole("heading", { name: "Cold storage" })).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: "Wallet name" })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Rename Cold storage" }));
    expect(screen.getByRole("textbox", { name: "Wallet name" })).toHaveFocus();
    await user.keyboard("{Enter}");
    expect(screen.getByRole("heading", { name: "Cold storage" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Rename Cold storage" }));
    await user.clear(screen.getByRole("textbox", { name: "Wallet name" }));
    await user.keyboard("   {Enter}");
    expect(screen.getByRole("heading", { name: "Cold storage" })).toBeInTheDocument();
    expect(renames).toEqual([]);
  });

  it("says under the title what the core refused, without red", async () => {
    walletIpc({
      rename_wallet: () => {
        throw { kind: "storage", message: "a wallet name cannot exceed 64 characters" };
      },
    });
    renderApp();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: "Rename Cold storage" }));
    await user.clear(screen.getByRole("textbox", { name: "Wallet name" }));
    await user.keyboard("Too long{Enter}");
    const note = await screen.findByText("A wallet name cannot exceed 64 characters.");
    expect(note).toHaveClass("text-muted");
    expect(note).not.toHaveClass("text-alert");
    expect(screen.getByRole("heading", { name: "Cold storage" })).toBeInTheDocument();
  });

  it("rules the balance chart at round levels and calendar marks", async () => {
    // A life a hundred days long, so the axis reads in months whatever
    // the day the test runs on.
    const now = Math.floor(Date.now() / 1000);
    walletIpc({
      wallet_snapshot: () => ({
        ...SNAPSHOT,
        txs: [
          {
            ...SNAPSHOT.txs[0],
            status: { state: "confirmed", height: 199_990, timestamp: now - 100 * 86_400 },
          },
        ],
      }),
    });
    renderApp();
    expect(
      await screen.findByRole("img", { name: /wallet balance over time/i }),
    ).toBeInTheDocument();
    // 150 000 sats: the floor, then steps of 50 000 up to the total.
    expect(screen.getByText("0.0005 BTC")).toBeInTheDocument();
    expect(screen.getByText("0.001 BTC")).toBeInTheDocument();
    expect(screen.getByText("0.0015 BTC")).toBeInTheDocument();
    expect(screen.getAllByText(/^[A-Z][a-z]{2} \d{4}$/).length).toBeGreaterThanOrEqual(3);
  });
});


describe("navigation", () => {
  beforeEach(() => walletIpc());
  afterEach(() => vi.restoreAllMocks());

  it("moves between pages from the sidebar", async () => {
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");

    await user.click(sidebar().getByRole("button", { name: "Transactions" }));
    expect(await screen.findByRole("heading", { name: /transactions/i })).toBeInTheDocument();
    expect(screen.getByText("Received")).toBeInTheDocument();

    await user.click(sidebar().getByRole("button", { name: "UTXOs" }));
    expect(await screen.findByRole("heading", { name: /utxos/i })).toBeInTheDocument();
    expect(screen.getByText("Outpoint")).toBeInTheDocument();

    await user.click(sidebar().getByRole("button", { name: "Receive" }));
    expect(await screen.findByRole("heading", { name: /receive/i })).toBeInTheDocument();
    expect(sidebar().queryByRole("button", { name: "Addresses" })).not.toBeInTheDocument();

    await user.click(sidebar().getByRole("button", { name: "Broadcast" }));
    expect(await screen.findByRole("heading", { name: /broadcast/i })).toBeInTheDocument();

    await user.click(sidebar().getByRole("button", { name: "Export" }));
    expect(await screen.findByRole("heading", { name: /export/i })).toBeInTheDocument();

    await user.click(sidebar().getByRole("button", { name: "Settings" }));
    expect(await screen.findByRole("heading", { name: /settings/i })).toBeInTheDocument();
  });

  it("collapses the sidebar to icons and back", async () => {
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    expect(sidebar().getByText("Overview")).toBeInTheDocument();
    // The network badge sits in the bottom info area.
    expect(sidebar().getByText("Signet")).toBeInTheDocument();
    await user.click(sidebar().getByRole("button", { name: /collapse sidebar/i }));
    // Labels fade, then go; icon buttons stay reachable by name; the
    // network badge survives as its initial.
    await waitFor(() => expect(sidebar().queryByText("Overview")).not.toBeInTheDocument());
    expect(sidebar().getByRole("button", { name: "Overview" })).toBeInTheDocument();
    expect(sidebar().getByText("S")).toBeInTheDocument();
    await user.click(sidebar().getByRole("button", { name: /expand sidebar/i }));
    expect(sidebar().getByText("Overview")).toBeInTheDocument();
  });

  it("switches wallets from the dropdown, keeping the page", async () => {
    const second: WalletMeta = {
      ...WALLET,
      id: "w-2",
      name: "Lightning float",
      cached: { ...WALLET.cached, balance: { ...WALLET.cached.balance, total: 42_000 } },
    };
    const snapshots: Record<string, WalletSnapshot> = {
      "w-1": SNAPSHOT,
      "w-2": { ...SNAPSHOT, meta: second, txs: [] },
    };
    walletIpc({
      list_wallets: () => [WALLET, second],
      wallet_snapshot: (args) => snapshots[String(args.id)],
    });
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");

    await user.click(sidebar().getByRole("button", { name: "Transactions" }));
    await screen.findByRole("heading", { name: /transactions/i });

    await user.click(sidebar().getByRole("button", { name: /wallet: cold storage/i }));
    await user.click(screen.getByRole("menuitemradio", { name: /lightning float/i }));
    // Same page, other wallet.
    expect(await screen.findByRole("heading", { name: /transactions/i })).toBeInTheDocument();
    expect(await screen.findByText("No transactions yet")).toBeInTheDocument();
    expect(useUi.getState().activeWalletId).toBe("w-2");
  });

  it("shows each wallet's own icon in the switcher, a drawn device like a Lucide symbol", async () => {
    const second: WalletMeta = {
      ...WALLET,
      id: "w-2",
      name: "Lightning float",
      icon: "swivel_key",
    };
    walletIpc({ list_wallets: () => [WALLET, second] });
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");

    const trigger = sidebar().getByRole("button", { name: /wallet: cold storage/i });
    const symbol = trigger.querySelector("[data-icon='wallet']");
    expect(symbol).not.toBeNull();
    await user.click(trigger);
    expect(
      screen.getByRole("menuitemradio", { name: /cold storage/i }).querySelector("[data-icon='wallet']"),
    ).not.toBeNull();
    expect(
      screen
        .getByRole("menuitemradio", { name: /lightning float/i })
        .querySelector("[data-icon='swivel_key']"),
    ).not.toBeNull();

    await user.click(screen.getByRole("menuitemradio", { name: /lightning float/i }));
    const next = sidebar().getByRole("button", { name: /wallet: lightning float/i });
    const device = next.querySelector("[data-icon='swivel_key']");
    expect(next.querySelector("[data-icon='wallet']")).toBeNull();
    // Drawn with the same frame as the symbol it replaced: an svg of the
    // same size and stroke, hidden from screen readers like it.
    expect(device?.tagName.toLowerCase()).toBe("svg");
    for (const attribute of ["width", "height", "viewBox", "stroke", "stroke-width", "fill", "aria-hidden"]) {
      expect(device?.getAttribute(attribute), attribute).toBe(symbol?.getAttribute(attribute));
    }
  });

  it("reorders wallets by dragging them in the switcher", async () => {
    const second: WalletMeta = { ...WALLET, id: "w-2", name: "Lightning float", icon: "key" };
    const reordered: unknown[] = [];
    walletIpc({
      list_wallets: () => [WALLET, second],
      reorder_wallets: (args) => {
        reordered.push(args.ids);
        return undefined;
      },
    });
    mockRowGeometry();
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: /wallet: cold storage/i }));
    const menu = screen.getByRole("menu", { name: "Wallets" });
    const names = () =>
      within(menu)
        .getAllByRole("menuitemradio")
        .map((item) => within(item).getByText(/storage|float/).textContent);
    expect(names()).toEqual(["Cold storage", "Lightning float"]);

    // The grip is the pointer's handle only; the settings rows carry the
    // keyboard's.
    const grips = menu.querySelectorAll("[title='Drag to reorder']");
    expect(grips).toHaveLength(2);
    fireEvent.pointerDown(grips[0], { button: 0, clientY: 20 });
    fireEvent.pointerMove(grips[0], { clientY: 80 });
    fireEvent.pointerUp(grips[0]);
    // The menu shows the new order at once and stays open; the vault is
    // told the whole order.
    expect(names()).toEqual(["Lightning float", "Cold storage"]);
    expect(screen.getByRole("menu", { name: "Wallets" })).toBeInTheDocument();
    await waitFor(() => expect(reordered).toEqual([["w-2", "w-1"]]));
  });

  it("lets Escape put a dragged row back without closing the switcher", async () => {
    const second: WalletMeta = { ...WALLET, id: "w-2", name: "Lightning float", icon: "key" };
    const reordered: unknown[] = [];
    walletIpc({
      list_wallets: () => [WALLET, second],
      reorder_wallets: (args) => {
        reordered.push(args.ids);
        return undefined;
      },
    });
    mockRowGeometry();
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: /wallet: cold storage/i }));
    const menu = screen.getByRole("menu", { name: "Wallets" });
    const grips = menu.querySelectorAll("[title='Drag to reorder']");
    fireEvent.pointerDown(grips[0], { button: 0, clientY: 20 });
    fireEvent.pointerMove(grips[0], { clientY: 80 });
    // The first Escape is the drag's: the row goes back, the menu stays.
    await user.keyboard("{Escape}");
    expect(screen.getByRole("menu", { name: "Wallets" })).toBeInTheDocument();
    fireEvent.pointerUp(grips[0]);
    expect(reordered).toEqual([]);
    // The next one is the menu's.
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu", { name: "Wallets" })).not.toBeInTheDocument();
    expect(sidebar().getByRole("button", { name: /wallet: cold storage/i })).toHaveFocus();
  });

  it("opens Settings on the section asked for, and comes back to the last one", async () => {
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");

    act(() => useUi.getState().openSettings("wallets"));
    expect(await screen.findByRole("heading", { name: "Settings" })).toBeInTheDocument();
    const nav = () => within(screen.getByRole("navigation", { name: "Settings sections" }));
    expect(nav().getByRole("button", { name: "Wallets" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("textbox", { name: /gap limit/i })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Display" })).not.toBeInTheDocument();

    // Leaving and coming back through the sidebar lands where one left off.
    await user.click(nav().getByRole("button", { name: "Network" }));
    await user.click(sidebar().getByRole("button", { name: "Overview" }));
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: "Settings" }));
    expect(await screen.findByRole("heading", { name: "Network" })).toBeInTheDocument();
    expect(nav().getByRole("button", { name: "Network" })).toHaveAttribute("aria-current", "page");
  });

  // The canvas scrolls as one box for every page: a page reached from
  // another one starts at its top.
  it("opens every page at its top, whatever the last one was scrolled to", async () => {
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    const canvas = document.querySelector<HTMLElement>("[data-canvas-scroll]")!;

    await openSettings(user, "Network");
    canvas.scrollTop = 900;
    await user.click(sidebar().getByRole("button", { name: "Overview" }));
    await screen.findByText("Bitcoin price");
    expect(canvas.scrollTop).toBe(0);

    canvas.scrollTop = 400;
    await user.click(sidebar().getByRole("button", { name: "Transactions" }));
    expect(await screen.findByRole("heading", { name: /transactions/i })).toBeInTheDocument();
    expect(canvas.scrollTop).toBe(0);

    canvas.scrollTop = 400;
    await user.click(sidebar().getByRole("button", { name: "Settings" }));
    expect(await screen.findByRole("heading", { name: "Settings" })).toBeInTheDocument();
    expect(canvas.scrollTop).toBe(0);
  });

  // A page's visually hidden labels are placed absolutely: positioned,
  // the canvas holds them and scrolls them with the page. Held by the
  // window instead, one below the fold gave the document room to
  // scroll, and opening a Settings section lifted the whole window.
  it("holds what a page places absolutely in the canvas, not the window", async () => {
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    const canvas = document.querySelector<HTMLElement>("[data-canvas-scroll]")!;
    expect(canvas).toHaveClass("relative");

    await openSettings(user, "Network");
    const hidden = within(canvas).getByText("Chain data source");
    expect(hidden).toHaveClass("sr-only");
    // The box it is placed in, its nearest positioned ancestor, is the
    // canvas or lies inside it.
    let box = hidden.parentElement;
    while (box && !/\b(relative|absolute|fixed|sticky)\b/.test(box.className)) {
      box = box.parentElement;
    }
    expect(box !== null && canvas.contains(box)).toBe(true);
  });

  it("has no search field and no command palette", async () => {
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    expect(screen.queryByPlaceholderText(/search/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/ctrl k/i)).not.toBeInTheDocument();
    await user.keyboard("{Control>}k{/Control}");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });
});

describe("the sync of each wallet", () => {
  const second: WalletMeta = { ...WALLET, id: "w-2", name: "Lightning float" };
  const snapshots: Record<string, WalletSnapshot> = {
    "w-1": SNAPSHOT,
    "w-2": { ...SNAPSHOT, meta: second, txs: [] },
  };

  /** A rescan of the second wallet that never ends, started from
      Settings › Wallets; then the first wallet's Transactions page. */
  async function rescanSecondThenOpenFirst() {
    walletIpc({
      list_wallets: () => [WALLET, second],
      wallet_snapshot: (args) => snapshots[String(args.id)],
      rescan_wallet: () => new Promise(() => {}),
    });
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await openSettings(user, "Wallets");
    const row = (await screen.findByText("Lightning float")).closest<HTMLElement>(
      "[data-reorder-row]",
    )!;
    await user.click(within(row).getByRole("button", { name: "Rescan" }));
    expect(await within(row).findByRole("button", { name: "Rescanning…" })).toBeInTheDocument();
    await user.click(sidebar().getByRole("button", { name: "Transactions" }));
    await screen.findByRole("heading", { name: /transactions/i });
    return user;
  }

  it("does not say another wallet's sync is this wallet's", async () => {
    await rescanSecondThenOpenFirst();
    expect(useUi.getState().activeWalletId ?? WALLET.id).toBe(WALLET.id);
    // The page's own line, not the sidebar's, which owns every sync.
    const page = within(screen.getByRole("main"));
    expect(page.queryByText(line(/^Syncing…/))).not.toBeInTheDocument();
    expect(page.getByText(line(/^Synced .* · mempool\.space$/))).toBeInTheDocument();
  });

  /** The core says when any sync starts and ends, the live watch's
      among them: the page of that wallet says so, no other. */
  it("says a sync the core runs on the page of its wallet only", async () => {
    walletIpc(
      {
        list_wallets: () => [WALLET, second],
        wallet_snapshot: (args) => snapshots[String(args.id)],
        wallet_sync_states: () => [],
      },
      { events: true },
    );
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: "Transactions" }));
    await screen.findByRole("heading", { name: /transactions/i });
    // Listening is asynchronous: give the listeners a turn.
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    const page = within(screen.getByRole("main"));

    await act(() => emit("sync://state", { wallet_id: second.id, state: "syncing" }));
    expect(page.getByText(line(/^Synced .* · mempool\.space$/))).toBeInTheDocument();

    await act(() => emit("sync://state", { wallet_id: WALLET.id, state: "syncing" }));
    expect(await page.findByText(line(/^Syncing…/))).toBeInTheDocument();

    await act(() =>
      emit("sync://state", {
        wallet_id: WALLET.id,
        state: "failed",
        message: "sync failed via mempool.space: timed out",
        kind: "sync",
        at: 1_755_000_200,
      }),
    );
    expect(await page.findByText(line(/^Sync failed · showing data from/))).toBeInTheDocument();
  });

  /** A failure the core kept from an earlier run is said at the start,
      not hidden behind the last good sync. */
  it("still says a failed sync after a restart", async () => {
    walletIpc({
      wallet_sync_states: () => [
        {
          wallet_id: WALLET.id,
          state: "failed",
          message: "sync failed via mempool.space: timed out",
          kind: "sync",
          at: 1_755_000_200,
        },
      ],
    }, { events: true });
    renderApp();
    const page = within(await screen.findByRole("main"));
    expect(await page.findByText("Sync failed")).toBeInTheDocument();
    expect(screen.getByText("Sync failed: showing the last known balance.")).toBeInTheDocument();
    // And on every page, in the sidebar.
    expect(sidebar().getByText("Sync failed")).toBeInTheDocument();
  });
});

describe("policy page", () => {
  beforeEach(() => walletIpc());

  it("sums the policy up in the balance row and leads to the page", async () => {
    renderApp();
    const user = userEvent.setup();
    // The row reads like the counts above it, and says where it goes.
    const row = await screen.findByRole("button", { name: /^1 key, policy$/ });
    await user.click(row);
    const heading = await screen.findByRole("heading", { name: "Policy" });
    expect(screen.getByText("One key signs. Any coin is spendable now.")).toBeInTheDocument();
    expect(heading.parentElement).toHaveTextContent(/Cold storage · read at block 200.000/);
  });

  it("opens from the sidebar", async () => {
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: "Policy" }));
    expect(await screen.findByRole("heading", { name: "Policy" })).toBeInTheDocument();
    expect(sidebar().getByRole("button", { name: "Policy" })).toHaveAttribute(
      "aria-current",
      "page",
    );
  });

  it("keeps a single key to the sentence, the key and the descriptor", async () => {
    renderApp();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /1 key/ }));
    await screen.findByText("One key signs. Any coin is spendable now.");
    // One key needs no card: the sentence already says it all.
    expect(screen.queryByRole("region", { name: /path$/ })).not.toBeInTheDocument();
    const keys = screen.getByRole("region", { name: "Keys" });
    expect(within(keys).getByText("Key A")).toBeInTheDocument();
    expect(within(keys).getByText("9a6a2580")).toBeInTheDocument();
    expect(within(keys).getByText("m/84'/1'/0'")).toBeInTheDocument();
    expect(within(keys).getByText("tpubDDnG…so9Kks")).toBeInTheDocument();
    // The descriptor is on the page but folded, its normalized policy under it.
    const details = screen.getByText("Descriptor").closest("details") as HTMLDetailsElement;
    expect(details.open).toBe(false);
    expect(screen.getByText(SINGLE_KEY_POLICY.descriptor)).toBeInTheDocument();
    expect(screen.getByText("pk(Key A)")).toBeInTheDocument();
    expect(screen.queryByText(/device's clock/)).not.toBeInTheDocument();
  });

  it("reads a Liana-style wallet as two paths, the primary first", async () => {
    walletIpc({ wallet_policy: () => LIANA_POLICY });
    renderApp();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /Recovery in 295 days/ }));
    expect(
      await screen.findByText(
        "Key A signs. A recovery key can spend once a coin has waited about 1 year.",
      ),
    ).toBeInTheDocument();
    const cards = screen.getAllByRole("region", { name: /path$/ });
    expect(cards.map((card) => card.getAttribute("aria-label"))).toEqual([
      "Primary path",
      "Recovery path",
    ]);
    const [primary, recovery] = cards;
    expect(within(primary).getByText("Spendable now")).toBeInTheDocument();
    expect(within(primary).getByText("3442193e")).toBeInTheDocument();
    // The recovery card: the condition in words, the key chip with its
    // fingerprint, the lock in blocks and time, the count of coins.
    expect(within(recovery).getByText(/^Key B and a wait of 52.560 blocks$/)).toBeInTheDocument();
    expect(within(recovery).getByText("5c1bd648")).toBeInTheDocument();
    expect(
      within(recovery).getByText(/^52.560 blocks after the coin arrives ≈ 1 year$/),
    ).toBeInTheDocument();
    // The pill keeps to the count; the wait is the "Next coin" line's.
    const pill = within(recovery).getByText("1 of 3 coins unlocked");
    expect(pill).not.toHaveTextContent(/next in|waiting/);
    expect(pill.querySelector("[data-glyph='clock']")).not.toBe(null);
    // No coin is a block from open: no line says one is.
    expect(within(recovery).queryByText(/waiting for a block/)).not.toBeInTheDocument();
    // Far off: neutral, not amber.
    expect(pill).toHaveAttribute("data-tone", "neutral");
    // The nearest coin has waited 10 080 of 52 560 blocks: a fifth of the
    // way, said in words too rather than read out as a bare percentage.
    const bar = within(recovery).getByRole("progressbar");
    expect(bar).toHaveAttribute("aria-valuenow", "19");
    expect(bar).toHaveAttribute("aria-valuetext", "19% of the wait");
    expect(within(recovery).getByText("Next coin").parentElement).toHaveTextContent(
      /42.480 blocks ≈ 295 days/,
    );
    // Block locks need no clock caveat.
    expect(screen.queryByText(/device's clock/)).not.toBeInTheDocument();
  });

  it("draws in amber a lock the core calls near", async () => {
    walletIpc({ wallet_policy: () => heightLocked(1_432, "pending") });
    renderApp();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /Spendable in 10 days/ }));
    expect(
      await screen.findByText(/^Key A signs after block 201.432, about 10 days from now\.$/),
    ).toBeInTheDocument();
    const soon = screen.getByText(/^In 1.432 blocks ≈ 10 days$/);
    expect(soon).toHaveAttribute("data-tone", "pending");
    expect(soon.querySelector("[data-glyph='clock']")).not.toBe(null);
    expect(screen.getByText(/^Block 201.432 ≈ in 10 days$/)).toBeInTheDocument();
    // An absolute lock has no start to measure from: no bar.
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });

  it("keeps a far lock neutral, in the same words", async () => {
    walletIpc({ wallet_policy: () => heightLocked(52_560) });
    renderApp();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /Spendable in 1 year/ }));
    const far = await screen.findByText(/^In 52.560 blocks ≈ 1 year$/);
    expect(far).toHaveAttribute("data-tone", "neutral");
    expect(far.querySelector("[data-glyph='clock']")).not.toBe(null);
  });

  it("says the clock decides a time lock, and what it has left", async () => {
    walletIpc({ wallet_policy: () => timeLocked(10 * 86_400, "pending") });
    renderApp();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /Spendable in 10 days/ }));
    expect(
      await screen.findByText(/^Key A signs after \w{3} \d{2}, \d{4}, about 10 days from now\.$/),
    ).toBeInTheDocument();
    // The lock line dates the lock and says what is left, as a height lock does.
    expect(screen.getByText(/^After \w{3} \d{2}, \d{4} ≈ in 10 days$/)).toBeInTheDocument();
    // A lock the clock decides gets the caveat, once.
    expect(screen.getAllByText(/device's clock/)).toHaveLength(1);
  });

  it("says the wallet never synced rather than counting from block zero", async () => {
    walletIpc({ wallet_policy: () => unsynced() });
    renderApp();
    const user = userEvent.setup();
    // Nothing is known of the wait: the row keeps to the keys.
    await user.click(await screen.findByRole("button", { name: /^1 key, policy$/ }));
    const heading = await screen.findByRole("heading", { name: "Policy" });
    expect(heading.parentElement).toHaveTextContent(/Cold storage · not synced yet/);
    expect(heading.parentElement).not.toHaveTextContent(/read at block/);
    expect(screen.getByText(/^Key A signs after block 201.432\.$/)).toBeInTheDocument();
    const pill = screen.getByText("Locked");
    expect(pill).toHaveAttribute("data-tone", "neutral");
    expect(pill.querySelector("[data-glyph='clock']")).not.toBe(null);
    // The lock line names the block and nothing more: no estimate, no
    // countdown, and never a distance of zero blocks for an unknown one.
    expect(screen.getByText(/^Block 201.432$/)).toBeInTheDocument();
    expect(screen.queryByText(/≈/)).not.toBeInTheDocument();
    expect(screen.queryByText(/0 blocks/)).not.toBeInTheDocument();
    expect(screen.queryByRole("progressbar")).not.toBeInTheDocument();
  });

  it("reads a one of three multisig the core keeps as one path", async () => {
    walletIpc({ wallet_policy: () => ANY_OF_THREE_POLICY });
    renderApp();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /^Any of 3 keys, policy$/ }));
    expect(await screen.findByText("Any of 3 keys signs.")).toBeInTheDocument();
    expect(screen.getAllByRole("region", { name: /path$/ })).toHaveLength(1);
    expect(screen.getByText("Key A, Key B or Key C")).toBeInTheDocument();
    expect(screen.getByText("Spendable now")).toHaveAttribute("data-tone", "confirmed");
  });

  it("shows a multisig as one open path", async () => {
    walletIpc({ wallet_policy: () => MULTISIG_POLICY });
    renderApp();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /2 of 3 keys/ }));
    expect(await screen.findByText("2 of 3 keys sign.")).toBeInTheDocument();
    expect(screen.getByText("Any 2 of Key A, Key B, Key C")).toBeInTheDocument();
    const pill = screen.getByText("Spendable now");
    expect(pill).toHaveAttribute("data-tone", "confirmed");
    expect(pill.querySelector("[data-glyph='check']")).not.toBe(null);
    expect(screen.getByText("thresh(2,pk(Key A),pk(Key B),pk(Key C))")).toBeInTheDocument();
  });

  it("reads a one of two multisig as any key, across both of its paths", async () => {
    walletIpc({ wallet_policy: () => ANY_KEY_POLICY });
    renderApp();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /^Any of 2 keys, policy$/ }));
    expect(await screen.findByText("Any of 2 keys signs.")).toBeInTheDocument();
    const cards = screen.getAllByRole("region", { name: /path$/ });
    expect(cards.map((card) => card.getAttribute("aria-label"))).toEqual([
      "Primary path",
      "Primary B path",
    ]);
    expect(screen.getAllByText("Spendable now")).toHaveLength(2);
  });

  it("keeps an address wallet to a sentence and its address", async () => {
    walletIpc({ wallet_policy: () => ADDRESS_POLICY });
    renderApp();
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: /1 address/ }));
    expect(
      await screen.findByText("An address has no policy Gerfaut can read."),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy address" })).toHaveAttribute(
      "title",
      ADDRESS_POLICY.descriptor,
    );
    expect(screen.queryByRole("region", { name: "Keys" })).not.toBeInTheDocument();
    expect(screen.queryByText("Descriptor")).not.toBeInTheDocument();
  });

  it("shows a quiet placeholder while the policy loads", async () => {
    walletIpc({ wallet_policy: () => new Promise(() => {}) });
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    // Without a digest the row is only its name.
    await user.click(within(screen.getByRole("main")).getByRole("button", { name: /^Policy$/ }));
    expect(await screen.findByRole("status", { name: "Loading policy" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Policy" })).toBeInTheDocument();
  });

  it("states the core's message when the policy cannot be read", async () => {
    walletIpc({
      wallet_policy: () => {
        throw { kind: "descriptor", message: "the policy cannot be read: unknown fragment" };
      },
    });
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: "Policy" }));
    expect(
      await screen.findByText(/The policy cannot be read: unknown fragment\./),
    ).toBeInTheDocument();
    expect(screen.getByText("The policy could not be loaded.")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
    // The balance row keeps its plain name rather than a wrong digest.
    await user.click(sidebar().getByRole("button", { name: "Overview" }));
    const main = within(screen.getByRole("main"));
    expect(await main.findByRole("button", { name: /^Policy$/ })).toBeInTheDocument();
  });

  /** The descriptor lets anyone watch the wallet: it goes through the
      Rust side, out of the clipboard history and off the clipboard a
      minute later, and the toast says so. */
  it("copies the descriptor from its folded section, for a minute", async () => {
    const copied: unknown[] = [];
    walletIpc({
      wallet_policy: () => LIANA_POLICY,
      copy_sensitive: (args) => {
        copied.push(args.text);
        return 60;
      },
    });
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: "Policy" }));
    await screen.findByText(/A recovery key can spend/);
    await user.click(screen.getByText("Descriptor"));
    await user.click(screen.getByRole("button", { name: "Copy descriptor" }));
    await waitFor(() => expect(copied).toEqual([LIANA_POLICY.descriptor]));
    expect(await screen.findByText("Copied for 1 minute")).toBeInTheDocument();
  });
});

describe("display settings", () => {
  beforeEach(() => walletIpc());

  it("shows the fiat value next to the balance once enabled", async () => {
    // Only mainnet coins have a price.
    const wallet: WalletMeta = { ...WALLET, network: "mainnet" };
    walletIpc({
      get_settings: () => ({ ...SETTINGS, active_network: "mainnet" }),
      list_wallets: () => [wallet],
      wallet_snapshot: () => ({ ...SNAPSHOT, meta: wallet }),
    });
    renderApp();
    await screen.findByText("0.00150000");
    expect(
      screen.queryByText((text) => text.includes("€") && text.includes("150")),
    ).not.toBeInTheDocument();
    act(() => useUi.getState().setFiatEnabled(true));
    const matches = await screen.findAllByText(
      (text) => text.includes("€") && text.includes("150"),
    );
    expect(matches.length).toBeGreaterThanOrEqual(1);
  });

  /** One failed refresh used to drop the price everywhere and light a
      warning in the settings. The core now keeps the last quote and
      says nothing of a single failure, and neither do the screens: the
      amounts keep their value, the card its series, dated. */
  it("keeps every price through a failed refresh, and says nothing of it", async () => {
    const wallet: WalletMeta = { ...WALLET, network: "mainnet" };
    const quote = { rate: 100_000, currency: "eur", source: "mempool_space", at: 1_755_000_000 } as const;
    let reading: PriceReading = fresh(quote);
    let down = false;
    // A series the card got a few minutes ago: young enough to keep.
    const series = {
      ...PRICE_HISTORY,
      source: "mempool_space",
      at: Math.floor(Date.now() / 1000) - 5 * 60,
    };
    walletIpc({
      get_settings: () => ({
        ...SETTINGS,
        active_network: "mainnet",
        preferences: { ...PREFERENCES, fiat: true },
      }),
      list_wallets: () => [wallet],
      wallet_snapshot: () => ({ ...SNAPSHOT, meta: wallet }),
      fetch_price: () => reading,
      fetch_price_history: () =>
        down ? Promise.reject({ kind: "sync", message: "sync failed via price: http 503" }) : series,
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderApp(client);
    const user = userEvent.setup();
    expect(await screen.findAllByText("€150.00")).toHaveLength(2);
    // The series is asked once the table says which ranges the source
    // serves.
    expect(await screen.findByText("+11.1%")).toBeInTheDocument();
    expect(screen.queryByText(/^Updated /)).not.toBeInTheDocument();

    reading = kept(quote, QUIET_TROUBLE);
    down = true;
    await act(async () => {
      await client.refetchQueries({ queryKey: ["price"] });
      await client.refetchQueries({ queryKey: ["price-history"] });
    });
    // The window clock moves on every 30 s, so it may read up to one
    // beat behind: the series is four or five minutes old.
    expect(await screen.findByText(/^Updated [45] min ago$/)).toBeInTheDocument();
    expect(screen.getAllByText("€150.00")).toHaveLength(2);
    expect(screen.getByText("+11.1%")).toBeInTheDocument();
    expect(screen.queryByText("The price source did not answer.")).not.toBeInTheDocument();

    await openSettings(user, "General");
    expect(await screen.findByText(/^1 BTC =/)).toBeInTheDocument();
    expect(screen.queryByText(/until it answers/)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Try again" })).not.toBeInTheDocument();
  });

  /** Offline, TanStack holds a refresh back by default and the query
      stays a success with its old answer: hours later the amounts
      would still carry the price of the moment the link went. The
      price is a command to the core, asked anyway; what the core reads
      of the source is what the screens say. Here it has no quote left
      to keep, and the series before is older than it would keep one. */
  it("asks the core while the machine is offline, and shows what it reads", async () => {
    const wallet: WalletMeta = { ...WALLET, network: "mainnet" };
    let reading: PriceReading = fresh({
      rate: 100_000,
      currency: "eur",
      source: "mempool_space",
      at: 1_755_000_000,
    });
    let down = false;
    const asked: string[] = [];
    const answer = <T,>(cmd: string, value: T) => {
      asked.push(cmd);
      return value;
    };
    walletIpc({
      get_settings: () => ({
        ...SETTINGS,
        active_network: "mainnet",
        preferences: { ...PREFERENCES, fiat: true },
      }),
      list_wallets: () => [wallet],
      wallet_snapshot: () => ({ ...SNAPSHOT, meta: wallet }),
      fetch_price: () => answer("fetch_price", reading),
      fetch_price_history: () =>
        answer(
          "fetch_price_history",
          down
            ? Promise.reject({ kind: "network", message: "no route to host" })
            : { ...PRICE_HISTORY, source: "mempool_space" },
        ),
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderApp(client);
    const user = userEvent.setup();
    expect(await screen.findAllByText("€150.00")).toHaveLength(2);
    // The series is asked once the table says which ranges the source
    // serves.
    expect(await screen.findByText("+11.1%")).toBeInTheDocument();

    try {
      down = true;
      reading = { state: "missing", trouble: LASTING_TROUBLE };
      asked.length = 0;
      onlineManager.setOnline(false);
      // Not awaited: a refresh held back offline never settles.
      act(() => {
        void client.refetchQueries({ queryKey: ["price"] });
        void client.refetchQueries({ queryKey: ["price-history"] });
      });
      await waitFor(() => expect(screen.queryByText("€150.00")).not.toBeInTheDocument(), {
        timeout: 5000,
      });
      await waitFor(
        () => expect(screen.getByText("The price source did not answer.")).toBeInTheDocument(),
        { timeout: 5000 },
      );
      expect(screen.queryByText("+11.1%")).not.toBeInTheDocument();
      // Asked all the same: the core, not the webview, knows the network.
      expect(asked).toEqual(expect.arrayContaining(["fetch_price", "fetch_price_history"]));

      await openSettings(user, "General");
      expect(
        await screen.findByText(
          "mempool.space is not answering. Amounts show without fiat until it answers. You can also switch to CoinGecko.",
        ),
      ).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Try again" })).toBeInTheDocument();
      expect(screen.queryByText(/^1 BTC =/)).not.toBeInTheDocument();
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it("values a test network's wallet at zero, not at the price of bitcoin", async () => {
    // A signet coin is worth nothing: the balance and the latest
    // payment both read zero in the chosen currency.
    renderApp();
    await screen.findByText("0.00150000");
    act(() => useUi.getState().setFiatEnabled(true));
    expect(await screen.findAllByText("€0.00")).toHaveLength(2);
    expect(
      screen.queryByText((text) => text.includes("€") && text.includes("150")),
    ).not.toBeInTheDocument();
  });

  it("follows the unit setting everywhere, including the switcher", async () => {
    renderApp();
    await screen.findByText("0.00150000");
    act(() => useUi.getState().setUnit("sats"));
    expect(await screen.findAllByText(/150 000 sats/)).not.toHaveLength(0);
    expect(screen.queryByText("0.00150000")).not.toBeInTheDocument();
  });

  it("masks every amount from the sidebar eye toggle", async () => {
    withFiat();
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("0.00150000");
    await user.click(sidebar().getByRole("button", { name: /hide amounts/i }));
    expect(screen.queryByText("0.00150000")).not.toBeInTheDocument();
    expect(screen.getAllByText("•••••").length).toBeGreaterThanOrEqual(2);
    // The public BTC price is not a wallet amount: it stays visible;
    // the balance curve, which is one, goes away.
    expect(screen.getByText("+11.1%")).toBeInTheDocument();
    expect(screen.getByText(/amounts are hidden/i)).toBeInTheDocument();
    expect(
      screen.queryByRole("img", { name: /wallet balance over time/i }),
    ).not.toBeInTheDocument();
  });

  it("keeps the settings copy short and labels the themes with icons", async () => {
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: "Settings" }));
    expect(await screen.findByText("Shows the fiat value next to every amount.")).toBeInTheDocument();
    expect(screen.getByText("Serves the fiat value and the overview price.")).toBeInTheDocument();
    expect(screen.queryByText(/expose this app's IP/)).not.toBeInTheDocument();
    for (const name of ["Light", "Dark", "System"]) {
      expect(screen.getByRole("radio", { name }).querySelector("svg")).not.toBeNull();
    }
    await openSettings(user, "Wallets");
    expect(
      screen.getByText(/How many unused addresses Gerfaut scans past the last used one\./),
    ).toBeInTheDocument();
    expect(screen.queryByText(/20 is the norm/)).not.toBeInTheDocument();
    // The backend form has one primary action, like every other form.
    await openSettings(user, "Network");
    expect(screen.getByRole("button", { name: "Save backend" })).toHaveClass("bg-primary");
  });

  it("names the public server that answers, or leaves it automatic", async () => {
    const setBackend = vi.fn();
    walletIpc({
      set_backend: (args) => {
        setBackend(args.config);
        return undefined;
      },
    });
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await openSettings(user, "Network");

    const select = await screen.findByRole("combobox", { name: "Public server" });
    expect(select).toHaveTextContent("Automatic");
    expect(
      screen.getByText(
        "Every public server is tried in turn until one answers. With Live watch on, syncs go first to the server it listens to.",
      ),
    ).toBeInTheDocument();
    // Every operator the core publishes, with its protocol on a second line.
    await user.click(select);
    const list = await screen.findByRole("listbox", { name: "Public server" });
    expect(within(list).getByRole("option", { name: /blockstream\.info Esplora/ })).toBeInTheDocument();
    expect(
      within(list).getByRole("option", { name: /mempool\.space:60602 Electrum/ }),
    ).toBeInTheDocument();
    await user.click(within(list).getByRole("option", { name: /^blockstream\.info/ }));
    expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
    expect(select).toHaveTextContent("blockstream.info");
    expect(screen.queryByText(/Every public server is tried/)).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Save backend" }));
    await waitFor(() =>
      expect(setBackend).toHaveBeenCalledWith({
        type: "public_esplora",
        server: "blockstream.info",
      }),
    );

    // An Electrum server serves a single-address wallet as Esplora does:
    // nothing is said against choosing one.
    await choose(user, "Public server", "mempool.space:60602");
    expect(screen.queryByText(/Every public server is tried/)).not.toBeInTheDocument();
    expect(screen.queryByText(/single-address/)).not.toBeInTheDocument();

    // Back to automatic: the stored shape carries no operator.
    await choose(user, "Public server", "Automatic");
    await user.click(screen.getByRole("button", { name: "Save backend" }));
    await waitFor(() =>
      expect(setBackend).toHaveBeenLastCalledWith({ type: "public_esplora" }),
    );
  });

  it("offers every currency the core lists and keeps the source it answers", async () => {
    // The core keeps a currency with a source that quotes it: picking
    // one only CoinGecko publishes, with mempool.space on, answers
    // CoinGecko.
    let held = { ...PREFERENCES };
    const changes: PreferencesChange[] = [];
    walletIpc({
      set_preferences: (args) => {
        const change = args.change as PreferencesChange;
        changes.push(change);
        held = { ...held, ...change };
        if (held.fiat_currency === "inr") held = { ...held, price_source: "coingecko" };
        return held;
      },
    });
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: "Settings" }));

    const currency = await screen.findByRole("combobox", { name: "Fiat currency" });
    await user.click(currency);
    const list = await screen.findByRole("listbox", { name: "Fiat currency" });
    expect(within(list).getAllByRole("option")).toHaveLength(PRICE_TABLE.currencies.length);
    // The ones every source quotes come first, under their own group,
    // each with its plain name beside the code.
    expect(within(list).getByText("Every source")).toBeInTheDocument();
    expect(within(list).getByText("CoinGecko only")).toBeInTheDocument();
    expect(within(list).getByRole("option", { name: /JPY Japanese yen/ })).toBeInTheDocument();
    expect(within(list).getByRole("option", { name: /NGN Nigerian naira/ })).toBeInTheDocument();

    // A shared currency leaves every source available, mempool.space
    // first, as the core lists them.
    await user.click(within(list).getByRole("option", { name: /^JPY/ }));
    await waitFor(() => expect(useUi.getState().fiatCurrency).toBe("jpy"));
    const sources = within(screen.getByRole("radiogroup", { name: "Price source" }));
    expect(sources.getAllByRole("radio").map((radio) => radio.textContent)).toEqual([
      "mempool.space",
      "CoinGecko",
    ]);
    expect(screen.getByRole("radio", { name: "mempool.space" })).toBeChecked();
    await user.click(screen.getByRole("radio", { name: "CoinGecko" }));
    await waitFor(() => expect(useUi.getState().fiatSource).toBe("coingecko"));
    await user.click(screen.getByRole("radio", { name: "mempool.space" }));
    await waitFor(() => expect(useUi.getState().fiatSource).toBe("mempool_space"));

    await choose(user, "Fiat currency", "INR");
    await waitFor(() => expect(useUi.getState().fiatCurrency).toBe("inr"));
    // The screen takes the source the core kept, and asked for nothing
    // but the currency.
    expect(useUi.getState().fiatSource).toBe("coingecko");
    expect(changes).toEqual([
      { fiat_currency: "jpy" },
      { price_source: "coingecko" },
      { price_source: "mempool_space" },
      { fiat_currency: "inr" },
    ]);
    expect(screen.getByRole("radio", { name: "mempool.space" })).toBeDisabled();
    expect(
      screen.getByText("CoinGecko is the only source that quotes INR."),
    ).toBeInTheDocument();
  });

  /** CoinGecko's terms ask for its credit close to its data, as a
      link to its site. One mechanism for every screen: whatever shows
      a price or an amount it priced marks it, and one slot per layer,
      under the page or in a modal, shows the credit once. mempool.space
      asks for none. */
  describe("the price credit", () => {
    const wallet: WalletMeta = { ...WALLET, network: "mainnet" };
    const onMainnet = (
      preferences: Partial<Settings["preferences"]> = {},
      overrides: Record<string, (args: Record<string, unknown>) => unknown> = {},
    ) =>
      walletIpc({
        get_settings: () => ({
          ...SETTINGS,
          active_network: "mainnet",
          preferences: { ...PREFERENCES, fiat: true, ...preferences },
        }),
        list_wallets: () => [wallet],
        wallet_snapshot: () => ({ ...SNAPSHOT, meta: wallet }),
        ...overrides,
      });
    const credits = () => screen.queryAllByRole("button", { name: "Powered by CoinGecko" });

    it("shows once a screen, as a link, only for CoinGecko", async () => {
      onMainnet();
      renderApp();
      const user = userEvent.setup();
      expect(await screen.findByText("+11.1%")).toBeInTheDocument();
      expect(credits()).toHaveLength(0);

      await openSettings(user, "General");
      expect(await screen.findByText(/^1 BTC =/)).toBeInTheDocument();
      expect(credits()).toHaveLength(0);
      await user.click(screen.getByRole("radio", { name: "CoinGecko" }));
      await waitFor(() => expect(credits()).toHaveLength(1));
      // Under the page, after the rate it credits.
      expect(screen.getByText(/^1 BTC =/).compareDocumentPosition(credits()[0])).toBe(
        Node.DOCUMENT_POSITION_FOLLOWING,
      );

      for (const page of ["Overview", "Transactions", "UTXOs", "Receive"]) {
        await user.click(sidebar().getByRole("button", { name: page }));
        await waitFor(() => expect(credits(), page).toHaveLength(1));
      }

      // The link opens in the browser, by the app's command and nothing else.
      await user.click(credits()[0]);
      expect(openLink).toHaveBeenLastCalledWith("https://www.coingecko.com");
    });

    it("stays in the modal over the page, never twice", async () => {
      onMainnet(
        { price_source: "coingecko" },
        {
          tx_detail: () => ({
            summary: SNAPSHOT.txs[0],
            inputs: [],
            outputs: [],
            vsize: 141,
            fee_rate_sat_vb: 1.5,
            extras: null,
            reused_addresses: [],
          }),
        },
      );
      renderApp();
      const user = userEvent.setup();
      await screen.findByRole("navigation", { name: "Navigation" });
      await user.click(sidebar().getByRole("button", { name: "Transactions" }));
      await waitFor(() => expect(credits()).toHaveLength(1));
      await user.click(screen.getAllByRole("button", { name: /Received|Sent/ })[0]);
      const dialog = await screen.findByRole("dialog", { name: "Transaction" });
      await waitFor(() => expect(within(dialog).getAllByRole("button", { name: "Powered by CoinGecko" })).toHaveLength(1));
      expect(credits()).toHaveLength(1);
    });

    it("credits no figure that is not on screen", async () => {
      // The series failed and the amounts are hidden: no price shows.
      onMainnet(
        { price_source: "coingecko", masked: true },
        { fetch_price_history: () => Promise.reject({ kind: "network", message: "timed out" }) },
      );
      renderApp();
      const user = userEvent.setup();
      expect(
        await screen.findByText("The price source did not answer.", undefined, { timeout: 5000 }),
      ).toBeInTheDocument();
      expect(credits()).toHaveLength(0);

      // Shown again, the amounts are credited.
      useUi.setState({ masked: false });
      await user.click(sidebar().getByRole("button", { name: "Overview" }));
      await waitFor(() => expect(credits()).toHaveLength(1));
    });

    it("credits nothing under a UTXO list that failed", async () => {
      onMainnet({ price_source: "coingecko" }, { utxos: () => Promise.reject({ kind: "sync", message: "no backend" }) });
      renderApp();
      const user = userEvent.setup();
      await screen.findByRole("navigation", { name: "Navigation" });
      await user.click(sidebar().getByRole("button", { name: "UTXOs" }));
      expect(await screen.findAllByText(/no backend/i)).not.toHaveLength(0);
      expect(credits()).toHaveLength(0);
    });

    it("credits a funded address only once it is unfolded", async () => {
      const row = (index: number, balance: number) => ({
        index,
        address: `bc1qaddress${index}`,
        used: balance > 0,
        balance_sats: balance,
      });
      onMainnet(
        { price_source: "coingecko" },
        {
          address_list: () => ({
            external: [0, 1, 2, 3, 4, 5].map((i) => row(i, 0)).concat(row(6, 150_000)),
            internal: [],
            truncated: false,
            reuse: NO_REUSE,
          }),
        },
      );
      renderApp();
      const user = userEvent.setup();
      await screen.findByRole("navigation", { name: "Navigation" });
      await user.click(sidebar().getByRole("button", { name: "Receive" }));
      await user.click(await screen.findByRole("button", { name: /Show all 7/ }));
      await waitFor(() => expect(credits()).toHaveLength(1));
      await user.click(screen.getByRole("button", { name: /Show less/ }));
      await waitFor(() => expect(credits()).toHaveLength(0));
    });

    it("credits the real price on a test network, not its zero", async () => {
      walletIpc({
        get_settings: () => ({
          ...SETTINGS,
          preferences: { ...PREFERENCES, fiat: true, price_source: "coingecko" },
        }),
      });
      renderApp();
      const user = userEvent.setup();
      // The price on the overview is the real one, credited.
      await waitFor(() => expect(credits()).toHaveLength(1));
      // A signet wallet's amounts are zero in euros: no price behind them.
      await user.click(sidebar().getByRole("button", { name: "Transactions" }));
      expect(await screen.findByText("€0.00")).toBeInTheDocument();
      expect(credits()).toHaveLength(0);
    });
  });

  it("saves the shared gap limit from settings", async () => {
    const setGapLimit = vi.fn();
    walletIpc({
      set_gap_limit: (args) => {
        setGapLimit(args.gapLimit);
        return undefined;
      },
    });
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await openSettings(user, "Wallets");
    const field = await screen.findByRole("textbox", { name: /gap limit/i });
    expect(field).toHaveValue("20");
    await user.clear(field);
    await user.type(field, "50");
    await user.tab();
    await waitFor(() => expect(setGapLimit).toHaveBeenCalledWith(50));
    // An out-of-range value is refused and the field snaps back.
    await user.clear(field);
    await user.type(field, "900");
    await user.tab();
    expect(setGapLimit).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(field).toHaveValue("20"));
  });
});

describe("receive page", () => {
  it("shows the QR, skips to the next address, and returns", async () => {
    walletIpc();
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: "Receive" }));

    expect(await screen.findByText(/next unused address · index 0/i)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /enlarge the address qr code/i }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /next address/i }));
    expect(await screen.findByText(/unused address · index 1/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /first unused/i }));
    expect(await screen.findByText(/next unused address · index 0/i)).toBeInTheDocument();
  });

  it("copies the shown address with explicit feedback", async () => {
    walletIpc();
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: "Receive" }));
    await screen.findByText(/next unused address/i);
    await user.click(screen.getByRole("button", { name: /copy address/i }));
    expect(await screen.findByRole("button", { name: /copied/i })).toBeInTheDocument();
    expect(await navigator.clipboard.readText()).toContain("tb1qexampleaddress0");
  });

  it("states the derivation path of the shown address", async () => {
    walletIpc();
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: "Receive" }));
    expect(await screen.findByText("m/84'/1'/0'/0/0")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /next address/i }));
    expect(await screen.findByText("m/84'/1'/0'/0/1")).toBeInTheDocument();
  });

  // Twenty clicks, each a round trip to the mocked core: past the
  // default five seconds on a busy machine, with nothing wrong.
  it("warns beyond the gap limit", { timeout: 20_000 }, async () => {
    walletIpc();
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: "Receive" }));
    await screen.findByText(/next unused address/i);
    for (let i = 0; i < 20; i += 1) {
      await user.click(screen.getByRole("button", { name: /next address/i }));
    }
    expect(await screen.findByText(/beyond the gap limit of 20/i)).toBeInTheDocument();
  });

  /** The core hands out a bounded list, and fewer addresses when it
      skips the paid ones: "Next address" stops on the last one instead
      of showing it again, and says why. */
  it("stops on the last upcoming address and says why", async () => {
    walletIpc({
      receive_addresses: (args) =>
        receiveEntries(Math.min(Number(args.lookahead ?? 0), 2)),
    });
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: "Receive" }));
    await screen.findByText(/next unused address · index 0/i);
    const next = () => screen.getByRole("button", { name: /next address/i });
    await user.click(next());
    await screen.findByText(/unused address · index 1/i);
    await user.click(next());
    expect(await screen.findByText(/unused address · index 2/i)).toBeInTheDocument();
    await waitFor(() => expect(next()).toBeDisabled());
    expect(
      screen.getByText("Gerfaut looks 200 unused addresses ahead and no further."),
    ).toBeInTheDocument();
  });

  /** A core that remembers what it revealed, as the vault does: each
      address the page shows is kept revealed with every one before it. */
  function revealingCore(lastRevealed: number) {
    let last = lastRevealed;
    const kept: number[] = [];
    // Lists read since the core kept the first address revealed.
    const reads = { afterReveal: 0 };
    return {
      kept,
      reads,
      handlers: {
        receive_addresses: (args: Record<string, unknown>) => {
          if (last >= 0) reads.afterReveal += 1;
          return receiveEntries(Number(args.lookahead ?? 0), last);
        },
        reveal_receive_address: (args: Record<string, unknown>) => {
          const index = Number(args.index);
          kept.push(index);
          last = Math.max(last, index);
          return null;
        },
      },
    };
  }

  async function openReceive() {
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: "Receive" }));
    await screen.findByText(/next unused address · index 0/i);
    return user;
  }

  const SHOWN_BEFORE = /This address may have been shown before/;

  /** Shown, an address counts as handed out: the core keeps it. The
      page revealing the address it shows is no reason to warn about it,
      even once the core says so. */
  it("keeps each shown address revealed, and says nothing of a first showing", async () => {
    const core = revealingCore(-1);
    walletIpc(core.handlers);
    const user = await openReceive();
    await waitFor(() => expect(core.kept).toContain(0));
    await waitFor(() => expect(core.reads.afterReveal).toBeGreaterThan(0));
    expect(screen.queryByText(SHOWN_BEFORE)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /new address/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /next address/i }));
    await screen.findByText(/unused address · index 1/i);
    await waitFor(() => expect(core.kept).toContain(1));
    expect(screen.queryByText(SHOWN_BEFORE)).not.toBeInTheDocument();
  });

  /** The vault remembers what an earlier run showed: after a restart,
      the page still offers the first unused address, and says it was
      shown. */
  it("offers the first unused address shown in an earlier run, and says so", async () => {
    walletIpc(revealingCore(0).handlers);
    await openReceive();
    expect(await screen.findByText(SHOWN_BEFORE)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /new address/i })).toBeInTheDocument();
  });

  /** Seen with "Next address", or on an earlier visit to the page: it
      counts as shown, wherever the page showed it. */
  it("says so of an address seen earlier in the visit or on a visit before", async () => {
    walletIpc(revealingCore(-1).handlers);
    const user = await openReceive();
    await user.click(screen.getByRole("button", { name: /next address/i }));
    await screen.findByText(/unused address · index 1/i);
    await user.click(screen.getByRole("button", { name: /first unused/i }));
    await screen.findByText(/next unused address · index 0/i);
    expect(await screen.findByText(SHOWN_BEFORE)).toBeInTheDocument();

    await user.click(sidebar().getByRole("button", { name: "Overview" }));
    await user.click(sidebar().getByRole("button", { name: "Receive" }));
    await screen.findByText(/next unused address · index 0/i);
    expect(await screen.findByText(SHOWN_BEFORE)).toBeInTheDocument();
  });

  /** A failure stays where it is told, in the rail and on the page: a
      toast would leave, and cover the reason while it is there. */
  it("tells a sync that reached no wallet in place, never in a toast", async () => {
    const message = "Could not connect to the backend: connection timed out.";
    walletIpc({
      sync_all: () => ({
        reports: [],
        failures: [{ wallet_id: WALLET.id, message, kind: "network" }],
      }),
    });
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    const sync = await sidebar().findByRole("button", { name: "Sync all" });
    await waitFor(() => expect(sync).toBeEnabled());
    await user.click(sync);
    expect(await screen.findByText(message)).toBeInTheDocument();
    expect(sidebar().getByText("Sync failed")).toBeInTheDocument();
    expect(useUi.getState().toast).toBeNull();
  });

  /** A payment the core finds, even one still in the mempool, takes the
      address out of its list: the page moves on to the next one nobody
      paid, never shown, so with no note. */
  it("moves past the shown address once a payment reaches it", async () => {
    let paid = false;
    walletIpc({
      receive_addresses: (args) =>
        receiveEntries(Number(args.lookahead ?? 0) + 1).slice(paid ? 1 : 0),
    });
    const user = await openReceive();
    paid = true;
    const sync = await sidebar().findByRole("button", { name: "Sync all" });
    await waitFor(() => expect(sync).toBeEnabled());
    await user.click(sync);
    expect(await screen.findByText(/next unused address · index 1/i)).toBeInTheDocument();
    expect(screen.queryByText(SHOWN_BEFORE)).not.toBeInTheDocument();
  });

  /** The page starts at the oldest unused address, which an earlier
      visit may already have handed out: "New address" goes to the first
      one never shown, which needs no note and no other way out. */
  it("moves to the first address never shown", async () => {
    walletIpc(revealingCore(3).handlers);
    const user = await openReceive();

    await user.click(await screen.findByRole("button", { name: /new address/i }));
    expect(await screen.findByText(/unused address · index 4/i)).toBeInTheDocument();
    expect(screen.queryByText(SHOWN_BEFORE)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /new address/i })).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /first unused/i }));
    expect(await screen.findByText(/next unused address · index 0/i)).toBeInTheDocument();
    expect(screen.getByText(SHOWN_BEFORE)).toBeInTheDocument();
  });

  /** An address looked at with "Next address" may have been copied and
      given: "New address" never offers it again. */
  it("never offers an address seen with Next address as new", async () => {
    const core = revealingCore(0);
    walletIpc(core.handlers);
    const user = await openReceive();
    await user.click(screen.getByRole("button", { name: /next address/i }));
    await screen.findByText(/unused address · index 1/i);
    await waitFor(() => expect(core.kept).toContain(1));
    await user.click(screen.getByRole("button", { name: /first unused/i }));
    await screen.findByText(/next unused address · index 0/i);

    await user.click(await screen.findByRole("button", { name: /new address/i }));
    expect(await screen.findByText(/unused address · index 2/i)).toBeInTheDocument();
  });

  /** Every address within reach was shown before: the page stays where
      it is rather than land on one already given, and says why. */
  it("stays and says so when every address within reach was shown", async () => {
    walletIpc(revealingCore(10_000).handlers);
    const user = await openReceive();
    await user.click(await screen.findByRole("button", { name: /new address/i }));
    expect(
      await screen.findByText(/Every address within 200 of the first unused one was shown before/),
    ).toBeInTheDocument();
    expect(screen.getByText(/next unused address · index 0/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /new address/i })).not.toBeInTheDocument();
  });

  /** The core has not kept it revealed, here because it failed: shown in
      this visit, the address is still never offered as new. */
  it("never offers an address shown in this visit, even when keeping it failed", async () => {
    const core = revealingCore(0);
    const tried: number[] = [];
    walletIpc({
      ...core.handlers,
      reveal_receive_address: (args: Record<string, unknown>) => {
        tried.push(Number(args.index));
        if (Number(args.index) === 1) throw new Error("the vault is busy");
        return core.handlers.reveal_receive_address(args);
      },
    });
    const user = await openReceive();
    await user.click(screen.getByRole("button", { name: /next address/i }));
    await screen.findByText(/unused address · index 1/i);
    await waitFor(() => expect(tried).toContain(1));
    await user.click(screen.getByRole("button", { name: /first unused/i }));
    await screen.findByText(/next unused address · index 0/i);

    await user.click(await screen.findByRole("button", { name: /new address/i }));
    expect(await screen.findByText(/unused address · index 2/i)).toBeInTheDocument();
  });

  /** A payment may free addresses within reach: once a sync has read the
      wallet again, "New address" comes back. */
  it("offers New address again after a sync", async () => {
    walletIpc(revealingCore(10_000).handlers);
    const user = await openReceive();
    await user.click(await screen.findByRole("button", { name: /new address/i }));
    await screen.findByText(/Every address within 200 of the first unused one/);

    const sync = await sidebar().findByRole("button", { name: "Sync all" });
    await waitFor(() => expect(sync).toBeEnabled());
    await user.click(sync);
    expect(await screen.findByRole("button", { name: /new address/i })).toBeInTheDocument();
    expect(screen.queryByText(/Every address within 200/)).not.toBeInTheDocument();
  });

  it("offers no next address for a descriptor that has only one", async () => {
    walletIpc({ receive_addresses: () => receiveEntries(0) });
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: "Receive" }));
    await screen.findByText(/next unused address · index 0/i);
    await waitFor(() =>
      expect(screen.getByRole("button", { name: /next address/i })).toBeDisabled(),
    );
    expect(
      screen.getByText("This descriptor has one address and no other to skip to."),
    ).toBeInTheDocument();
  });

  it("shows a single-address wallet without a skip control", async () => {
    const single: WalletMeta = {
      ...WALLET,
      id: "w-3",
      name: "Watched address",
      kind: { type: "single_address", address: "tb1qwatchedonly" },
    };
    walletIpc({
      list_wallets: () => [single],
      wallet_snapshot: () => ({ ...SNAPSHOT, meta: single }),
      receive_addresses: () => [
        { index: 0, address: "tb1qwatchedonly", used: true, derivation: null, revealed: true },
      ],
    });
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: "Receive" }));
    expect(await screen.findByText(/watched address/i, { selector: "p" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /next address/i })).not.toBeInTheDocument();
    // One address, nothing to filter: whatever the vault holds, no
    // switch, and the row stays.
    expect(screen.queryByRole("switch", { name: "Unused addresses only" })).not.toBeInTheDocument();
  });
});

describe("unused addresses only", () => {
  const UNUSED_ONLY = "receive.unused_only";

  async function openReceive() {
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: "Receive" }));
    await screen.findByRole("region", { name: "Change" });
    return user;
  }

  /** Off on a vault that never held it, the one every install from
      before the switch has: every address listed. On, only the fresh
      ones, and a card with none says why it is empty. The choice is
      written for the next launch, both ways. */
  it("starts off, then lists only fresh addresses and keeps the choice", async () => {
    const written: [string, string][] = [];
    walletIpc({
      set_app_pref: (args) => {
        written.push([String(args.key), String(args.value)]);
        return undefined;
      },
    });
    const user = await openReceive();
    const toggle = screen.getByRole("switch", { name: "Unused addresses only" });
    expect(toggle).not.toBeChecked();
    expect(screen.getAllByText("Used")).toHaveLength(2);
    expect(screen.getAllByText("Fresh")).toHaveLength(1);

    await user.click(toggle);
    expect(toggle).toBeChecked();
    expect(screen.queryByText("Used")).not.toBeInTheDocument();
    expect(screen.getAllByText("Fresh")).toHaveLength(1);
    const change = screen.getByRole("region", { name: "Change" });
    expect(within(change).getByText("Every address in this list has been used.")).toBeInTheDocument();
    expect(written).toContainEqual([UNUSED_ONLY, "1"]);

    // By the label too, and back to every address.
    await user.click(screen.getByText("Unused addresses only"));
    expect(toggle).not.toBeChecked();
    expect(screen.getAllByText("Used")).toHaveLength(2);
    expect(written.at(-1)).toEqual([UNUSED_ONLY, "0"]);
  });

  /** What an earlier run left on: the page opens filtered. */
  it("opens filtered when the vault holds it on", async () => {
    walletIpc({
      get_settings: () => ({ ...SETTINGS, app_prefs: { ...SETTINGS.app_prefs, [UNUSED_ONLY]: "1" } }),
    });
    await openReceive();
    expect(screen.getByRole("switch", { name: "Unused addresses only" })).toBeChecked();
    expect(screen.queryByText("Used")).not.toBeInTheDocument();
    expect(screen.getAllByText("Fresh")).toHaveLength(1);
  });

  /** The fold counts what the filter leaves, not what the card holds. */
  it("folds the fresh rows only", async () => {
    const row = (index: number, used: boolean) => ({
      index,
      address: `tb1qaddress${index}`,
      used,
      balance_sats: 0,
    });
    walletIpc({
      get_settings: () => ({ ...SETTINGS, app_prefs: { ...SETTINGS.app_prefs, [UNUSED_ONLY]: "1" } }),
      address_list: () => ({
        external: [0, 1, 2, 3, 4, 5, 6, 7].map((i) => row(i, i < 2)),
        internal: [],
        truncated: false,
        reuse: NO_REUSE,
      }),
    });
    await openReceive();
    expect(screen.getByRole("button", { name: /Show all 6/ })).toHaveTextContent("(1 more)");
  });

  /** A capped keychain used up to the cap: the fresh ones may lie past
      it, so the card does not say every address was used. */
  it("says the first addresses were used when the list is capped", async () => {
    walletIpc({
      get_settings: () => ({ ...SETTINGS, app_prefs: { ...SETTINGS.app_prefs, [UNUSED_ONLY]: "1" } }),
      address_list: () => ({
        external: Array.from({ length: 200 }, (_, i) => ({
          index: i,
          address: `tb1qaddress${i}`,
          used: true,
          balance_sats: 0,
        })),
        internal: [{ index: 0, address: "tb1qchangezero", used: true, balance_sats: 0 }],
        truncated: true,
        reuse: NO_REUSE,
      }),
    });
    await openReceive();
    const external = screen.getByRole("region", { name: "External" });
    expect(within(external).getByText("The first 200 addresses have all been used.")).toBeInTheDocument();
    const change = screen.getByRole("region", { name: "Change" });
    expect(within(change).getByText("Every address in this list has been used.")).toBeInTheDocument();
  });
});

/** The addresses more than one transaction paid. The core says which
    they are; the page tells how many, and lists them alone. */
describe("reused addresses", () => {
  const UNUSED_ONLY = "receive.unused_only";

  const row = (index: number, reused: boolean, used = reused) => ({
    index,
    address: `tb1qaddress${index}`,
    used,
    balance_sats: 0,
    reused,
  });

  function withReuse(reuse: AddressReuse, overrides: Parameters<typeof walletIpc>[0] = {}) {
    walletIpc({
      address_list: () => ({
        external: [row(0, true), row(1, false, true), row(2, false)],
        internal: [row(9, false, true)],
        truncated: false,
        reuse,
      }),
      ...overrides,
    });
  }

  const TWO: AddressReuse = {
    kind: "addresses",
    count: 2,
    external: [row(0, true), row(431, true)],
    internal: [],
    truncated: false,
  };

  async function openReceive() {
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: "Receive" }));
    await screen.findByRole("region", { name: "External" });
    return user;
  }

  it("marks the address, and only that one", async () => {
    withReuse(TWO);
    await openReceive();
    const marks = screen.getAllByText("Reused");
    expect(marks).toHaveLength(1);
    expect(marks[0].closest("tr")).toHaveTextContent("tb1qaddress0");
    // A fact, not an alarm: neither the red of "Used" nor an amber.
    expect(marks[0].className).toContain("text-muted");
  });

  it("counts them once, lists them alone and comes back", async () => {
    withReuse(TWO);
    const user = await openReceive();
    expect(screen.getByText("2 addresses were used for more than one payment.")).toBeInTheDocument();
    expect(screen.getByRole("region", { name: "External" })).not.toHaveTextContent("tb1qaddress431");

    await user.click(screen.getByRole("button", { name: "Show them" }));
    const external = screen.getByRole("region", { name: "External" });
    expect(within(external).getAllByRole("row")).toHaveLength(1 + 2);
    // One the audit list is too long to hold is here as well.
    expect(external).toHaveTextContent("tb1qaddress431");
    expect(within(external).getByText("2 reused")).toBeInTheDocument();
    const change = screen.getByRole("region", { name: "Change" });
    expect(within(change).getByText("No address in this list was reused.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Back to the list" }));
    expect(within(screen.getByRole("region", { name: "External" })).getAllByRole("row")).toHaveLength(1 + 3);
  });

  it("says nothing when no address was reused", async () => {
    withReuse(NO_REUSE);
    await openReceive();
    expect(screen.queryByText(/more than one payment/)).not.toBeInTheDocument();
  });

  /** The two lists have nothing in common: one asked for, the other
      steps back, and what the person had set is not touched. */
  it("never lists the reused and the unused together", async () => {
    const written: unknown[] = [];
    withReuse(TWO, {
      get_settings: () => ({ ...SETTINGS, app_prefs: { ...SETTINGS.app_prefs, [UNUSED_ONLY]: "1" } }),
      set_app_pref: (args) => {
        written.push([args.key, args.value]);
      },
    });
    const user = await openReceive();
    const toggle = screen.getByRole("switch", { name: "Unused addresses only" });
    expect(toggle).toBeChecked();

    await user.click(screen.getByRole("button", { name: "Show them" }));
    expect(toggle).not.toBeChecked();
    expect(screen.getAllByText("Reused")).toHaveLength(2);
    expect(written).toEqual([]);

    await user.click(toggle);
    expect(toggle).toBeChecked();
    expect(screen.queryByText("Reused")).not.toBeInTheDocument();
    expect(screen.getAllByText("Fresh")).toHaveLength(1);
  });

  it("does not list them alone again once none was left", async () => {
    let reuse: AddressReuse = TWO;
    withReuse(TWO, {
      address_list: () => ({
        external: [row(0, reuse === TWO), row(1, false, true), row(2, false)],
        internal: [],
        truncated: false,
        reuse,
      }),
    });
    const user = await openReceive();
    await user.click(screen.getByRole("button", { name: "Show them" }));

    // The second payment was replaced, then another one arrived.
    reuse = NO_REUSE;
    await user.click(screen.getByRole("button", { name: "Sync all" }));
    await waitFor(() => expect(screen.queryByText("Reused")).not.toBeInTheDocument());
    reuse = TWO;
    await user.click(screen.getByRole("button", { name: "Sync all" }));
    expect(await screen.findByRole("button", { name: "Show them" })).toBeInTheDocument();
    expect(screen.getAllByText("Fresh")).toHaveLength(1);
  });

  it("tells a wallet with one address so once, without a mark", async () => {
    walletIpc({
      address_list: () => ({
        external: [row(0, false, true)],
        internal: [],
        truncated: false,
        reuse: { kind: "one_address", payments: 1_204, partial: false },
      }),
    });
    await openReceive();
    expect(
      screen.getByText(/^1.204 transactions paid this address, and anyone who knows it can link them together\.$/),
    ).toBeInTheDocument();
    expect(screen.queryByText("Reused")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Show them/ })).not.toBeInTheDocument();
  });

  it("says the count stops at the history loaded", async () => {
    withReuse({ kind: "one_address", payments: 12, partial: true });
    await openReceive();
    expect(screen.getByText(/^Of the transactions loaded so far, 12 paid this address/)).toBeInTheDocument();
  });

  it("says nothing of a single address one transaction paid", async () => {
    withReuse({ kind: "one_address", payments: 1, partial: false });
    await openReceive();
    expect(screen.queryByText(/paid this address/)).not.toBeInTheDocument();
  });
});

describe("transaction detail", () => {
  beforeEach(() => {
    walletIpc({
      tx_detail: () => ({
        summary: SNAPSHOT.txs[0],
        inputs: [
          {
            address: "tb1qsource",
            value_sats: 150_210,
            is_mine: false,
            change: false,
            op_return: null,
          },
        ],
        outputs: [
          {
            address: "tb1qexample",
            value_sats: 150_000,
            is_mine: true,
            change: false,
            op_return: null,
          },
          {
            address: null,
            value_sats: 0,
            is_mine: false,
            change: false,
            op_return: { hex: "68656c6c6f", text: "hello", label: null },
          },
        ],
        vsize: 141,
        fee_rate_sat_vb: 1.5,
        reused_addresses: [],
        extras: {
          size_bytes: 215,
          vsize: 141,
          weight_wu: 561,
          version: 2,
          locktime: 0,
          rbf_signaled: true,
          segwit: true,
          taproot: false,
          is_coinbase: false,
          coinbase_pool: null,
          coinbase_height: null,
          coinbase_tag: null,
          sigops: 1,
          raw_hex: "02000000abcdef",
        },
      }),
    });
  });

  it("opens from the transactions page with the flow diagram", async () => {
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: "Transactions" }));
    await user.click(await screen.findByText("Received"));
    expect(await screen.findByRole("dialog", { name: "Transaction" })).toBeInTheDocument();
    expect(screen.getAllByText("1.5 sat/vB").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole("region", { name: "Transaction diagram" })).toBeInTheDocument();
    expect(screen.getByText("RBF")).toBeInTheDocument();
    expect(screen.getByText("SegWit")).toBeInTheDocument();
  });

  it("opens straight from the activity widget", async () => {
    renderApp();
    const user = userEvent.setup();
    await user.click(await screen.findByText("Received"));
    expect(await screen.findByRole("dialog", { name: "Transaction" })).toBeInTheDocument();
  });

  it("warns before opening an external explorer", async () => {
    renderApp();
    const user = userEvent.setup();
    await user.click(await screen.findByText("Received"));
    await user.click(
      await screen.findByRole("button", { name: /view on mempool\.space/i }),
    );
    expect(await screen.findByText(/third-party website/i)).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /^cancel$/i }));
    expect(useUi.getState().explorerAck).toBe(false);
  });
});

describe("partial history", () => {
  const loadMore = vi.fn(() => 25);

  beforeEach(() => {
    loadMore.mockClear();
    walletIpc({
      wallet_snapshot: () => ({ ...SNAPSHOT, truncated: true }),
      load_more_history: () => loadMore(),
    });
  });

  it("offers to fetch older transactions instead of a dead end", async () => {
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: "Transactions" }));
    const button = await screen.findByRole("button", { name: /load older transactions/i });
    expect(screen.getByText(/balance above already covers/i)).toBeInTheDocument();
    await user.click(button);
    await waitFor(() => expect(loadMore).toHaveBeenCalledTimes(1));
  });
});

describe("transaction status marker", () => {
  beforeEach(() => {
    walletIpc({
      wallet_snapshot: () => ({
        ...SNAPSHOT,
        txs: [
          ...SNAPSHOT.txs,
          {
            txid: "ef".repeat(32),
            net_sats: -20_000,
            fee_sats: 210,
            status: { state: "pending" as const },
            confirmations: 0,
          },
        ],
      }),
    });
  });

  it("tells the two states apart by shape, not by colour alone", async () => {
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: "Transactions" }));
    const confirmed = (await screen.findAllByText("Confirmed"))[0];
    const pending = screen.getAllByText("Pending")[0];
    // A check and a clock: readable on a monochrome screenshot too.
    // The settled row keeps the check alone, its word beside it for a
    // screen reader; the pill is for the row that still waits.
    expect(confirmed.parentElement?.querySelector("[data-glyph='check']")).not.toBe(null);
    expect(confirmed.closest("[data-tone]")).toBe(null);
    expect(pending.querySelector("[data-glyph='clock']")).not.toBe(null);
    expect(pending).toHaveAttribute("data-tone", "pending");
    // The old colour-only dot is gone from both.
    expect(confirmed.querySelector(".bg-current")).toBe(null);
    expect(pending.querySelector(".bg-current")).toBe(null);
  });
});

describe("receive page audit", () => {
  const manyExternal = Array.from({ length: 8 }, (_, index) => ({
    index,
    address: `tb1qexternal${index}`,
    used: index < 2,
    balance_sats: index === 1 ? 150_000 : 0,
  }));

  beforeEach(() =>
    walletIpc({
      address_list: () => ({
        external: manyExternal,
        internal: [{ index: 0, address: "tb1qchangezero", used: true, balance_sats: 0 }],
        truncated: false,
        reuse: NO_REUSE,
      }),
    }),
  );

  it("lists both keychains in their own cards, folded to five rows", async () => {
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: "Receive" }));

    const external = await screen.findByRole("region", { name: "External" });
    const change = screen.getByRole("region", { name: "Change" });
    // Two cards, two tables: never one list.
    expect(external.querySelector("table")).not.toBe(null);
    expect(change.querySelector("table")).not.toBe(null);
    expect(within(external).getAllByRole("row")).toHaveLength(1 + 5);
    expect(within(external).getByText(/^8 · 2 used$/)).toBeInTheDocument();

    await user.click(within(external).getByRole("button", { name: /show all 8/i }));
    expect(within(external).getAllByRole("row")).toHaveLength(1 + 8);
    await user.click(within(external).getByRole("button", { name: /show less/i }));
    expect(within(external).getAllByRole("row")).toHaveLength(1 + 5);
    // The change card is short: no fold control there.
    expect(within(change).queryByRole("button", { name: /show all/i })).not.toBeInTheDocument();

    // Used is Alerte, fresh is Glacier; neither is a bare word.
    const used = within(external).getAllByText("Used")[0];
    expect(used.className).toContain("text-alert");
    expect(used.className).toContain("rounded-full");
    const fresh = within(external).getAllByText("Fresh")[0];
    expect(fresh.className).toContain("text-primary");
    expect(fresh.className).toContain("rounded-full");
    expect(within(external).getByText("0.00150000 BTC")).toBeInTheDocument();
  });

  it("enlarges the QR code on demand", async () => {
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: "Receive" }));
    const small = await screen.findByRole("button", { name: /enlarge the address qr code/i });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    await user.click(small);
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("img", { name: "Address QR code" })).toBeInTheDocument();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});

describe("electrum certificates", () => {
  /** Reaching the Electrum form and filling in one host. */
  async function fillElectrumForm(user: ReturnType<typeof userEvent.setup>) {
    await screen.findByText("Bitcoin price");
    await openSettings(user, "Network");
    await user.click(
      await screen.findByRole("radio", { name: /My own Electrum server/ }),
    );
    await user.type(await screen.findByLabelText("Host"), "node.example.org");
  }

  it("asks about a certificate nothing vouches for, and stores it only once accepted", async () => {
    const saved: unknown[] = [];
    walletIpc({
      inspect_certificate: () => ({
        host: "node.example.org:50002",
        status: "unknown",
        fingerprint: FINGERPRINT,
        reason: "self-signed, or signed by an authority this machine does not know",
        subject: "CN=node.example.org",
        // Noon, local time: the day is the same wherever the test runs.
        expires: new Date(2030, 2, 7, 12, 0).getTime() / 1000,
      }),
      set_backend_trusting: (args) => {
        saved.push(args);
        return undefined;
      },
    });
    renderApp();
    const user = userEvent.setup();
    await fillElectrumForm(user);
    await user.click(screen.getByRole("button", { name: "Save backend" }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/No public authority vouches/)).toBeInTheDocument();
    // The fingerprint is shown whole, in two rows that can be compared
    // against what the server prints.
    expect(dialog.textContent).toContain(FINGERPRINT.split(":").slice(0, 16).join(":"));
    expect(dialog.textContent).toContain(FINGERPRINT.split(":").slice(16).join(":"));
    expect(within(dialog).getByText("CN=node.example.org")).toBeInTheDocument();
    // The expiry reads like every other date in the app.
    expect(within(dialog).getByText("Mar 07, 2030")).toBeInTheDocument();
    expect(within(dialog).getByText(/openssl x509/)).toBeInTheDocument();
    // Nothing is trusted and nothing is saved until the user says so.
    expect(saved).toHaveLength(0);

    await user.click(within(dialog).getByRole("button", { name: "Accept and save" }));
    // The certificate and the backend in one write, both or neither.
    await waitFor(() =>
      expect(saved).toEqual([
        {
          network: "signet",
          config: { type: "custom_electrum", url: "ssl://node.example.org:50002" },
          url: "ssl://node.example.org:50002",
          fingerprint: FINGERPRINT,
        },
      ]),
    );
  });

  // A node still off is saved all the same, and the test says why it
  // does not answer: no note about a certificate left unchecked.
  it("saves a backend whose server did not answer, then says so", async () => {
    const saved: unknown[] = [];
    const checked: unknown[] = [];
    walletIpc({
      inspect_certificate: () => ({
        host: "node.example.org:50002",
        status: "unreachable",
        detail: "connection refused",
      }),
      set_backend: (args) => {
        saved.push(args.config);
        return undefined;
      },
      check_backend: (args) => {
        checked.push(args.network);
        return {
          outcome: "failed",
          host: "node.example.org:50002",
          problem: "no_answer",
          detail: "timed out",
          server_network: null,
          tor: false,
        };
      },
    });
    renderApp();
    const user = userEvent.setup();
    await fillElectrumForm(user);
    await user.click(screen.getByRole("button", { name: "Save backend" }));

    await waitFor(() => expect(saved).toHaveLength(1));
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(await screen.findByText("Setting saved")).toBeInTheDocument();
    expect(
      await screen.findByText(
        "The server does not answer. Check the address, and that this device can reach it: same network, VPN or firewall.",
      ),
    ).toBeInTheDocument();
    expect(checked).toEqual(["signet"]);
    expect(screen.queryByText(/certificate is unchecked/)).not.toBeInTheDocument();
  });

  it("tests the backend once its certificate is accepted", async () => {
    const checked: unknown[] = [];
    walletIpc({
      inspect_certificate: () => UNKNOWN,
      set_backend_trusting: () => undefined,
      check_backend: (args) => {
        checked.push(args.network);
        return coreCase("BackendCheck", "reached_electrum");
      },
    });
    renderApp();
    const user = userEvent.setup();
    await fillElectrumForm(user);
    await user.click(screen.getByRole("button", { name: "Save backend" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Accept and save" }));

    expect(await screen.findByText(/Connected to/)).toHaveTextContent(
      "Connected to electrum.example.org:50002",
    );
    expect(checked).toEqual(["signet"]);
  });

  // An onion test can take two minutes: its answer must not be lost
  // because the user went to look at a wallet meanwhile.
  it("keeps what the test found once the user left the page and came back", async () => {
    let answer: (check: unknown) => void = () => {};
    const cancels: unknown[] = [];
    walletIpc({
      inspect_certificate: () => ({ host: "node.example.org:50002", status: "trusted" }),
      set_backend: () => undefined,
      check_backend: () =>
        new Promise((resolve) => {
          answer = resolve;
        }),
      cancel_backend_check: (args) => {
        cancels.push(args);
        return true;
      },
    });
    renderApp();
    const user = userEvent.setup();
    await fillElectrumForm(user);
    await user.click(screen.getByRole("button", { name: "Save backend" }));
    expect(await screen.findByText("Testing the connection…")).toBeInTheDocument();

    await user.click(sidebar().getByRole("button", { name: "Overview" }));
    await screen.findByText("Bitcoin price");
    // Leaving the page is no cancel: the test goes on.
    expect(cancels).toEqual([]);
    await act(async () => answer(coreCase("BackendCheck", "another_network")));
    await openSettings(user, "Network");

    expect(
      await screen.findByText("This server follows Testnet 4, not Signet. Use a Signet server."),
    ).toBeInTheDocument();
  });

  it("keeps a refused certificate out of the vault when the dialog is cancelled", async () => {
    const saved: unknown[] = [];
    const checked: unknown[] = [];
    walletIpc({
      check_backend: (args) => void checked.push(args),
      inspect_certificate: () => ({
        host: "node.example.org:50002",
        status: "unknown",
        fingerprint: FINGERPRINT,
        reason: "self-signed",
        subject: null,
        expires: null,
      }),
      set_backend_trusting: (args) => {
        saved.push(args);
        return undefined;
      },
    });
    renderApp();
    const user = userEvent.setup();
    await fillElectrumForm(user);
    await user.click(screen.getByRole("button", { name: "Save backend" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(saved).toHaveLength(0);
    // Nothing stored, nothing to test.
    expect(checked).toEqual([]);
    expect(screen.queryByText(/Testing the connection/)).not.toBeInTheDocument();
  });

  it("refuses a certificate that changed, and takes two deliberate clicks to accept it", async () => {
    const trusted: unknown[] = [];
    walletIpc({
      inspect_certificate: () => ({
        host: "node.example.org:50002",
        status: "changed",
        stored: FINGERPRINT,
        presented: OTHER_FINGERPRINT,
      }),
      set_backend_trusting: (args) => {
        trusted.push(args);
        return undefined;
      },
    });
    renderApp();
    const user = userEvent.setup();
    await fillElectrumForm(user);
    await user.click(screen.getByRole("button", { name: "Save backend" }));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/was accepted with another certificate/)).toBeInTheDocument();
    expect(dialog.textContent).toContain(FINGERPRINT.split(":").slice(0, 16).join(":"));
    expect(dialog.textContent).toContain(OTHER_FINGERPRINT.split(":").slice(0, 16).join(":"));
    // Cancelling is the primary shape here: the safe way out is the
    // obvious one, and the focus starts on it.
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveClass("bg-primary");
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toHaveFocus();

    const trust = within(dialog).getByRole("button", { name: "Trust the new certificate" });
    expect(trust).toHaveClass("bg-sunken");
    await user.click(trust);
    expect(trusted).toHaveLength(0);
    // The yes to a changed certificate is the risky answer: it wears the
    // alert colour, like any other destructive confirmation.
    const yes = within(dialog).getByRole("button", { name: "Yes, trust the new certificate" });
    expect(yes).toHaveClass("bg-alert");
    await user.click(yes);
    await waitFor(() => expect(trusted[0]).toMatchObject({ fingerprint: OTHER_FINGERPRINT }));
  });

  /** A certificate check the test answers when it chooses: a server
      that takes its time, the way a slow one does for up to 20 s. */
  function slowCheck() {
    let answer: (report: unknown) => void = () => {};
    const check = new Promise<unknown>((resolve) => {
      answer = resolve;
    });
    return { check: () => check, answer: (report: unknown) => answer(report) };
  }

  const UNKNOWN = {
    host: "node.example.org:50002",
    status: "unknown",
    fingerprint: FINGERPRINT,
    reason: "self-signed",
    subject: null,
    expires: null,
  };

  // Leaving Settings while the certificate is read used to drop its
  // answer: the dialog was never shown, nothing was saved, and nothing
  // said so.
  it("still asks about the certificate once the user left the page, and saves on accept", async () => {
    const slow = slowCheck();
    const saved: unknown[] = [];
    walletIpc({
      inspect_certificate: slow.check,
      set_backend_trusting: (args) => {
        saved.push(args);
        return undefined;
      },
    });
    renderApp();
    const user = userEvent.setup();
    await fillElectrumForm(user);
    await user.click(screen.getByRole("button", { name: "Save backend" }));
    expect(
      await screen.findByRole("button", { name: "Checking the certificate…" }),
    ).toHaveAttribute("aria-busy", "true");

    await user.click(sidebar().getByRole("button", { name: "Overview" }));
    await screen.findByText("Bitcoin price");
    await act(async () => slow.answer(UNKNOWN));

    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/No public authority vouches/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Accept and save" }));
    await waitFor(() => expect(saved).toHaveLength(1));
    // Stored for the network it was chosen on, with its certificate.
    expect(saved[0]).toMatchObject({
      network: "signet",
      config: { type: "custom_electrum", url: "ssl://node.example.org:50002" },
      url: "ssl://node.example.org:50002",
      fingerprint: FINGERPRINT,
    });
    expect(await screen.findByText("Setting saved")).toBeInTheDocument();
  });

  it("finds the save still under way when the user comes back to it", async () => {
    const slow = slowCheck();
    const saved: unknown[] = [];
    walletIpc({
      inspect_certificate: slow.check,
      set_backend: (args) => {
        saved.push(args.config);
        return undefined;
      },
    });
    renderApp();
    const user = userEvent.setup();
    await fillElectrumForm(user);
    await user.click(screen.getByRole("button", { name: "Save backend" }));
    const nav = () => within(screen.getByRole("navigation", { name: "Settings sections" }));
    await user.click(nav().getByRole("button", { name: "General" }));
    await user.click(nav().getByRole("button", { name: "Network" }));

    // The choice being saved, not the one it replaces, and no second
    // save to start meanwhile.
    expect(await screen.findByLabelText("Host")).toHaveValue("node.example.org");
    expect(screen.getByRole("radio", { name: /My own Electrum server/ })).toBeChecked();
    expect(screen.getByRole("button", { name: "Checking the certificate…" })).toHaveAttribute(
      "aria-busy",
      "true",
    );

    await act(async () =>
      slow.answer({ host: "node.example.org:50002", status: "unreachable", detail: "timed out" }),
    );
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(await screen.findByRole("button", { name: "Save backend" })).not.toHaveAttribute(
      "aria-busy",
    );
  });

  it("says on the way back why a save made while away was not stored", async () => {
    const slow = slowCheck();
    walletIpc({
      inspect_certificate: slow.check,
      set_backend: () => Promise.reject({ kind: "vault", message: "vault i/o error: disk full" }),
    });
    renderApp();
    const user = userEvent.setup();
    await fillElectrumForm(user);
    await user.click(screen.getByRole("button", { name: "Save backend" }));
    await user.click(sidebar().getByRole("button", { name: "Overview" }));
    await screen.findByText("Bitcoin price");
    await act(async () =>
      slow.answer({ host: "node.example.org:50002", status: "trusted" }),
    );
    // Said where the user is, then dismissed: the reason stays below.
    const notice = await screen.findByRole("dialog", { name: "Backend not saved" });
    await user.click(within(notice).getByRole("button", { name: "Dismiss" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

    await openSettings(user, "Network");
    expect(await screen.findByRole("alert")).toHaveTextContent("Vault i/o error: disk full.");
    // Beside the address it is about, not under the one still stored.
    expect(screen.getByLabelText("Host")).toHaveValue("node.example.org");

    // Typing in the form takes the line back: it no longer describes it.
    await user.type(screen.getByLabelText("Host"), "x");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  // A refusal that landed while the user was elsewhere used to wait under
  // a button nobody looked at: the old server stayed, and nothing said so.
  it("says over the page in view that a save refused meanwhile was not stored", async () => {
    const slow = slowCheck();
    walletIpc({
      inspect_certificate: slow.check,
      set_backend: () => Promise.reject({ kind: "vault", message: "vault i/o error: disk full" }),
    });
    renderApp();
    const user = userEvent.setup();
    await fillElectrumForm(user);
    await user.click(screen.getByRole("button", { name: "Save backend" }));
    await user.click(sidebar().getByRole("button", { name: "Receive" }));
    await act(async () => slow.answer({ host: "node.example.org:50002", status: "trusted" }));

    const notice = await screen.findByRole("dialog", { name: "Backend not saved" });
    expect(notice).toHaveTextContent("ssl://node.example.org:50002");
    expect(notice).toHaveTextContent("as the Signet backend. The one before it stays in use.");
    expect(within(notice).getByRole("alert")).toHaveTextContent("Vault i/o error: disk full.");

    await user.click(within(notice).getByRole("button", { name: "Open Network settings" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    // And it is still said under the button, beside its address.
    expect(await screen.findByRole("alert")).toHaveTextContent("Vault i/o error: disk full.");
    expect(screen.getByLabelText("Host")).toHaveValue("node.example.org");
  });

  // The shell asks over whatever is open: under another modal, the
  // question took the keyboard while staying out of sight, and an
  // Escape meant for the modal on top cancelled it unseen.
  it("asks about the certificate above another modal, with the keyboard", async () => {
    const slow = slowCheck();
    walletIpc({ inspect_certificate: slow.check, list_backups: () => [] });
    renderApp();
    const user = userEvent.setup();
    await fillElectrumForm(user);
    await user.click(screen.getByRole("button", { name: "Save backend" }));
    const nav = within(screen.getByRole("navigation", { name: "Settings sections" }));
    await user.click(nav.getByRole("button", { name: "Backup & sync" }));
    await user.click(within(screen.getByRole("main")).getByRole("button", { name: "Export…" }));
    const exporting = await screen.findByRole("dialog", { name: "Export a backup" });
    await act(async () => slow.answer(UNKNOWN));

    const ask = await screen.findByRole("dialog", { name: "This server signs its own certificate" });
    const z = (dialog: HTMLElement) => Number(dialog.parentElement!.style.zIndex);
    expect(z(ask)).toBeGreaterThan(z(exporting));
    expect(ask.contains(document.activeElement)).toBe(true);
  });

  it("names a public server picked from the list by its label in that notice", async () => {
    let refuse: () => void = () => {};
    walletIpc({
      public_servers: () => [
        { ...PUBLIC_SERVERS[0], id: "mempool-signet", label: "mempool.space signet" },
      ],
      set_backend: () =>
        new Promise((_, reject) => {
          refuse = () => reject({ kind: "vault", message: "vault i/o error: disk full" });
        }),
    });
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await openSettings(user, "Network");
    await user.click(await screen.findByRole("radio", { name: /Public API/ }));
    await choose(user, "Public server", "mempool.space signet");
    await user.click(screen.getByRole("button", { name: "Save backend" }));
    await user.click(sidebar().getByRole("button", { name: "Overview" }));
    await screen.findByText("Bitcoin price");
    await act(async () => refuse());

    const notice = await screen.findByRole("dialog", { name: "Backend not saved" });
    expect(notice).toHaveTextContent(
      "Gerfaut could not store mempool.space signet as the Signet backend.",
    );
  });

  it("says nothing over the page when the refused form is on screen", async () => {
    walletIpc({
      inspect_certificate: () => ({ host: "node.example.org:50002", status: "trusted" }),
      set_backend: () => Promise.reject({ kind: "vault", message: "vault i/o error: disk full" }),
    });
    renderApp();
    const user = userEvent.setup();
    await fillElectrumForm(user);
    await user.click(screen.getByRole("button", { name: "Save backend" }));

    expect(await screen.findByRole("alert")).toHaveTextContent("Vault i/o error: disk full.");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    // Leaving now is no news: the user saw it.
    await user.click(sidebar().getByRole("button", { name: "Overview" }));
    await screen.findByText("Bitcoin price");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  // Once accepted, the certificate and the backend are on their way and
  // cannot be called back: a Cancel that closed the dialog then would
  // say "nothing saved" while both still land.
  it("keeps Cancel, Escape and the close button off while an accept is on its way", async () => {
    let answer: () => void = () => {};
    const saved: unknown[] = [];
    walletIpc({
      inspect_certificate: () => UNKNOWN,
      set_backend_trusting: (args) =>
        new Promise<undefined>((resolve) => {
          answer = () => {
            saved.push(args.config);
            resolve(undefined);
          };
        }),
    });
    renderApp();
    const user = userEvent.setup();
    await fillElectrumForm(user);
    await user.click(screen.getByRole("button", { name: "Save backend" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Accept and save" }));

    expect(within(dialog).getByRole("button", { name: "Saving…" })).toHaveAttribute(
      "aria-busy",
      "true",
    );
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeDisabled();
    expect(within(dialog).getByRole("button", { name: "Close" })).toBeDisabled();
    await user.keyboard("{Escape}");
    expect(screen.getByRole("dialog")).toBe(dialog);

    await act(async () => answer());
    await waitFor(() => expect(saved).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("keeps Cancel off while a changed certificate is being trusted", async () => {
    let answer: () => void = () => {};
    walletIpc({
      inspect_certificate: () => ({
        host: "node.example.org:50002",
        status: "changed",
        stored: FINGERPRINT,
        presented: OTHER_FINGERPRINT,
      }),
      set_backend_trusting: () =>
        new Promise<undefined>((resolve) => {
          answer = () => resolve(undefined);
        }),
    });
    renderApp();
    const user = userEvent.setup();
    await fillElectrumForm(user);
    await user.click(screen.getByRole("button", { name: "Save backend" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Trust the new certificate" }));
    await user.click(
      within(dialog).getByRole("button", { name: "Yes, trust the new certificate" }),
    );

    expect(within(dialog).getByRole("button", { name: "Saving…" })).toHaveAttribute(
      "aria-busy",
      "true",
    );
    expect(within(dialog).getByRole("button", { name: "Cancel" })).toBeDisabled();
    await act(async () => answer());
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  /** The vault as the core keeps it: a backend and the certificates
      accepted, by host. `set_backend_trusting` writes both or, refused,
      neither; nothing else may touch them on the way. */
  function atomicVault(initial: Record<string, string>, refuse: boolean) {
    const certs = { ...initial };
    let backend: unknown = null;
    const calls: string[] = [];
    return {
      certs,
      backend: () => backend,
      calls,
      ipc: {
        get_settings: () => ({ ...SETTINGS, electrum_certs: { ...certs } }),
        set_backend_trusting: (args: Record<string, unknown>) => {
          calls.push("set_backend_trusting");
          if (refuse) return Promise.reject({ kind: "vault", message: "vault i/o error: disk full" });
          certs[String(args.url).replace(/^ssl:\/\//, "")] = String(args.fingerprint).toUpperCase();
          backend = args.config;
          return undefined;
        },
        trust_certificate: () => void calls.push("trust_certificate"),
        forget_certificate: () => void calls.push("forget_certificate"),
        set_backend: () => void calls.push("set_backend"),
        // A read, but one that follows only a write that went through.
        check_backend: () => {
          calls.push("check_backend");
          return coreCase("BackendCheck", "reached_electrum");
        },
      },
    };
  }

  async function accept(user: ReturnType<typeof userEvent.setup>) {
    await fillElectrumForm(user);
    await user.click(screen.getByRole("button", { name: "Save backend" }));
    const dialog = await screen.findByRole("dialog");
    const changed = within(dialog).queryByRole("button", { name: "Trust the new certificate" });
    if (changed) {
      await user.click(changed);
      await user.click(within(dialog).getByRole("button", { name: "Yes, trust the new certificate" }));
    } else {
      await user.click(within(dialog).getByRole("button", { name: "Accept and save" }));
    }
    return dialog;
  }

  // Cancel stores nothing, neither the certificate nor the backend: a
  // certificate trusted for a backend the core then refused used to stay.
  // The core makes the one write whole (its own tests); here, the app
  // asks for that write alone, and nothing beside it.
  it("asks one write and nothing else when the backend is refused, then cancelled", async () => {
    const vault = atomicVault({}, true);
    walletIpc({ inspect_certificate: () => UNKNOWN, ...vault.ipc });
    renderApp();
    const user = userEvent.setup();
    const dialog = await accept(user);
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Not saved: vault i/o error: disk full",
    );
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(vault.certs).toEqual({});
    expect(vault.backend()).toBeNull();
    // One write asked, and nothing written beside it.
    expect(vault.calls).toEqual(["set_backend_trusting"]);
  });

  it("asks one write and nothing else for a changed certificate refused, then cancelled", async () => {
    const vault = atomicVault({ "node.example.org:50002": FINGERPRINT }, true);
    walletIpc({
      inspect_certificate: () => ({
        host: "node.example.org:50002",
        status: "changed",
        stored: FINGERPRINT,
        presented: OTHER_FINGERPRINT,
      }),
      ...vault.ipc,
    });
    renderApp();
    const user = userEvent.setup();
    const dialog = await accept(user);
    expect(await within(dialog).findByRole("alert")).toHaveTextContent("vault i/o error: disk full");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(vault.certs).toEqual({ "node.example.org:50002": FINGERPRINT });
    expect(vault.calls).toEqual(["set_backend_trusting"]);
  });

  it("stores the backend and its certificate together once accepted", async () => {
    const vault = atomicVault({}, false);
    walletIpc({ inspect_certificate: () => UNKNOWN, ...vault.ipc });
    renderApp();
    await accept(userEvent.setup());
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(vault.certs).toEqual({ "node.example.org:50002": FINGERPRINT.toUpperCase() });
    expect(vault.backend()).toMatchObject({ type: "custom_electrum", url: "ssl://node.example.org:50002" });
    await waitFor(() => expect(vault.calls).toEqual(["set_backend_trusting", "check_backend"]));
  });

  it("keeps the certificate dialog open and says why when the backend is not stored", async () => {
    let attempts = 0;
    const saved: unknown[] = [];
    walletIpc({
      inspect_certificate: () => UNKNOWN,
      set_backend_trusting: (args) => {
        attempts += 1;
        if (attempts === 1)
          return Promise.reject({ kind: "vault", message: "vault i/o error: disk full" });
        saved.push(args.config);
        return undefined;
      },
    });
    renderApp();
    const user = userEvent.setup();
    await fillElectrumForm(user);
    await user.click(screen.getByRole("button", { name: "Save backend" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Accept and save" }));

    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Not saved: vault i/o error: disk full",
    );
    expect(screen.getByRole("dialog")).toBe(dialog);
    // Asked again, it goes through, and the dialog closes on the save.
    await user.click(within(dialog).getByRole("button", { name: "Accept and save" }));
    await waitFor(() => expect(saved).toHaveLength(1));
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("says which public servers sign their own certificate", async () => {
    walletIpc();
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await openSettings(user, "Network");
    await user.click(await screen.findByRole("combobox", { name: "Public server" }));
    const list = await screen.findByRole("listbox", { name: "Public server" });
    expect(
      within(list).getByRole("option", { name: /own\.example:50002 Electrum · signs its own certificate/ }),
    ).toBeInTheDocument();
    expect(
      within(list).getByRole("option", { name: /mempool\.space:60602 Electrum$/ }),
    ).toBeInTheDocument();
  });

  it("lists the certificates already accepted and forgets one on request", async () => {
    const forgotten: unknown[] = [];
    walletIpc({
      get_settings: () => ({
        ...SETTINGS,
        electrum_certs: { "node.example.org:50002": FINGERPRINT },
      }),
      forget_certificate: (args) => {
        forgotten.push(args.host);
        return undefined;
      },
    });
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await openSettings(user, "Network");

    expect(await screen.findByText("Trusted certificates")).toBeInTheDocument();
    expect(screen.getByText("node.example.org:50002")).toBeInTheDocument();
    await user.click(
      screen.getByRole("button", {
        name: "Forget the certificate accepted for node.example.org:50002",
      }),
    );
    const dialog = await screen.findByRole("dialog");
    // Nothing asks again on its own: the sync fails until the backend is
    // saved again.
    expect(
      within(dialog).getByText(
        "Syncs with node.example.org:50002 will fail until you press Save backend again and accept its certificate.",
      ),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Forget it" }));
    await waitFor(() => expect(forgotten).toEqual(["node.example.org:50002"]));
  });
});

describe("broadcast page", () => {
  it("previews a transaction, confirms, and follows it", async () => {
    const broadcastCalls: unknown[] = [];
    // The vault's list: the core keeps what the network took.
    let kept: unknown[] = [];
    walletIpc({
      preview_transaction: () => PREVIEW,
      broadcast_transaction: (args) => {
        broadcastCalls.push(args);
        const report = { txid: PREVIEW.txid, backend: "mempool.space", at: 1_755_000_000 };
        kept = [{ ...report, network: args.network, hex: args.hex }];
        return report;
      },
      recent_broadcasts: () => kept,
      transaction_status: () => ({
        txid: PREVIEW.txid,
        standing: "in_mempool",
        found: true,
        confirmed: false,
        block_height: null,
        confirmations: 0,
        backend: "mempool.space",
        at: 1_755_000_100,
      }),
    });
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: "Broadcast" }));

    const field = await screen.findByLabelText("Signed transaction");
    expect(screen.getByRole("button", { name: "Preview" })).toBeDisabled();
    await user.type(field, "cHNidP8BAH");
    await user.click(screen.getByRole("button", { name: "Preview" }));

    // What the transaction does, before anything leaves the machine.
    expect(await screen.findByText("Ready to broadcast")).toBeInTheDocument();
    expect(screen.getByText("PSBT")).toBeInTheDocument();
    expect(screen.getByText("Spends coins of Cold storage.")).toBeInTheDocument();
    // The diagram says which coins move, not only how many.
    const diagram = within(screen.getByRole("region", { name: "Transaction diagram" }));
    expect(diagram.getAllByRole("listitem")).toHaveLength(3);
    expect(screen.getByText("7.1 sat/vB")).toBeInTheDocument();
    expect(screen.getByText("Cold storage · change")).toBeInTheDocument();

    // Broadcasting asks first, then hands the hex to the backend.
    const main = within(screen.getByRole("main"));
    await user.click(main.getByRole("button", { name: "Broadcast" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/cannot be taken back/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Broadcast" }));
    await waitFor(() => expect(broadcastCalls).toHaveLength(1));
    expect(broadcastCalls[0]).toMatchObject({ network: "signet", hex: PREVIEW.hex });

    // The same page follows the transaction, in as few words as it takes.
    expect(await screen.findByText("In the mempool")).toBeInTheDocument();
    expect(screen.getByText("Waiting to be mined.")).toBeInTheDocument();
    expect(screen.queryByText(/checks again every 30 seconds/)).not.toBeInTheDocument();
    // Starting over is this screen's one action, so it wears the one
    // primary shape every other screen uses.
    expect(
      main.getByRole("button", { name: "Broadcast another transaction" }),
    ).toHaveClass("bg-primary");
    // Sent again from the top, it is a past broadcast, as the vault
    // says.
    await user.click(main.getByRole("button", { name: "Broadcast another transaction" }));
    const past = within(await screen.findByRole("region", { name: "Past broadcasts" }));
    expect(past.getByText(/Sent .* · mempool\.space/)).toBeInTheDocument();
  });

  it("keeps an unsigned transaction on the machine and shows the node's refusal verbatim", async () => {
    walletIpc({
      preview_transaction: (args) =>
        args.input === "unsigned"
          ? {
              ...PREVIEW,
              readiness: "unsigned",
              hex: null,
              inputs: [{ ...PREVIEW.inputs[0], signed: false }],
              warnings: [
                {
                  kind: "unsigned",
                  severity: "alert",
                  message: "The input carries no signature: the network will refuse this transaction.",
                  blocking: true,
                },
              ],
            }
          : PREVIEW,
      broadcast_transaction: () => {
        throw {
          kind: "broadcast",
          message: "mempool.space refused the transaction: bad-txns-inputs-missingorspent",
        };
      },
    });
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: "Broadcast" }));

    const field = await screen.findByLabelText("Signed transaction");
    await user.type(field, "unsigned");
    await user.click(screen.getByRole("button", { name: "Preview" }));
    expect(await screen.findByText("Not fully signed")).toBeInTheDocument();
    expect(screen.getByText(/carries no signature/)).toBeInTheDocument();
    const main = within(screen.getByRole("main"));
    expect(main.getByRole("button", { name: "Broadcast" })).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Start over" }));
    await user.type(await screen.findByLabelText("Signed transaction"), "signed");
    await user.click(screen.getByRole("button", { name: "Preview" }));
    await user.click(await main.findByRole("button", { name: "Broadcast" }));
    await user.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Broadcast" }));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("The network refused this transaction.");
    expect(alert).toHaveTextContent("bad-txns-inputs-missingorspent");
  });

  it.each([
    {
      name: "says a transaction nobody answered for may have been sent, never refused",
      error: {
        kind: "broadcast_unanswered",
        message:
          "mempool.space gave no verdict on the transaction: the server closed the connection",
      },
      said: [
        "This transaction may have been sent.",
        "No server confirmed that it took it. Sync before you pay again.",
        "Broadcasting this same transaction again is safe.",
        "the server closed the connection",
      ],
    },
    {
      name: "says a transaction no server got was not sent",
      error: {
        kind: "broadcast_unsent",
        message: "mempool.space did not take the transaction: host not found",
      },
      said: ["This transaction was not sent.", "host not found"],
    },
    {
      name: "says the same when there was no Tor to send it through",
      error: { kind: "tor", message: "tor: no Tor proxy answers at 127.0.0.1:9050" },
      said: ["This transaction was not sent.", "no Tor proxy answers"],
    },
  ])("$name", async ({ error, said }) => {
    walletIpc({
      preview_transaction: () => PREVIEW,
      broadcast_transaction: () => {
        throw error;
      },
    });
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: "Broadcast" }));
    await user.type(await screen.findByLabelText("Signed transaction"), "signed");
    await user.click(screen.getByRole("button", { name: "Preview" }));
    const main = within(screen.getByRole("main"));
    await user.click(await main.findByRole("button", { name: "Broadcast" }));
    await user.click(
      within(await screen.findByRole("dialog")).getByRole("button", { name: "Broadcast" }),
    );
    const alert = await screen.findByRole("alert");
    for (const words of said) expect(alert).toHaveTextContent(words);
    expect(alert).not.toHaveTextContent(/refused/);
    // It can be sent again from where it stands.
    expect(main.getByRole("button", { name: "Broadcast" })).toBeEnabled();
  });

  it("points a transaction pasted into the wallet import at the broadcast page", async () => {
    walletIpc({
      parse_input: () => {
        throw {
          kind: "invalid_input",
          message: "invalid transaction: this is a transaction, not a wallet to watch: the Broadcast page sends it",
        };
      },
    });
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    act(() => useUi.getState().setAddWalletOpen(true));
    await user.type(
      await screen.findByLabelText(/descriptor, extended public key/i),
      "cHNidP8BAH",
    );
    await user.click(screen.getByRole("button", { name: /continue/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(/Broadcast page/);
  });
});

describe("a page that could not be read", () => {
  it("says why and asks again, and the wallet comes back", async () => {
    let attempts = 0;
    walletIpc({
      // The startup sync, once over, reads the page again itself: held,
      // so the page stays the one the failure is said on.
      sync_all: () => new Promise(() => {}),
      wallet_snapshot: () => {
        attempts += 1;
        return attempts === 1
          ? Promise.reject({ kind: "vault", message: "the vault is busy" })
          : SNAPSHOT;
      },
    });
    renderApp();
    const user = userEvent.setup();

    const failure = await screen.findByRole("alert");
    expect(failure).toHaveTextContent("This wallet could not be loaded.");
    expect(failure).toHaveTextContent("The vault is busy.");
    await user.click(within(failure).getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("Bitcoin price")).toBeInTheDocument();
  });

  /** An empty table would say the wallet holds no coins. */
  it("never shows a failed list of UTXOs as an empty one", async () => {
    walletIpc({ utxos: () => Promise.reject({ kind: "vault", message: "the vault is busy" }) });
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: "UTXOs" }));

    expect(await screen.findByText("The UTXOs could not be loaded.")).toBeInTheDocument();
    expect(screen.queryByText("No unspent outputs")).not.toBeInTheDocument();
  });
});

describe("export page", () => {
  it("previews the selection and writes the file", async () => {
    const exported = vi.fn((_args: Record<string, unknown>) => undefined);
    walletIpc({
      // The save dialog is Rust's: the command answers with how many
      // rows the file holds, never where it went.
      export_transactions_csv: (args) => {
        exported(args);
        return 1;
      },
    });
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: "Export" }));

    expect(await screen.findByText(/1 of 1 transaction selected/)).toBeInTheDocument();

    // Filtering to outgoing leaves nothing: the export button locks.
    await user.click(screen.getByRole("radio", { name: "Sent" }));
    expect(await screen.findByText(/0 of 1 transaction selected/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /export csv/i })).toBeDisabled();

    await user.click(screen.getByRole("radio", { name: "All" }));
    await user.click(screen.getByRole("button", { name: /export csv/i }));
    await waitFor(() => expect(exported).toHaveBeenCalledTimes(1));
    const args = exported.mock.calls[0][0];
    // A name is suggested; no path ever leaves the page.
    expect(args.suggestedName).toBe("cold-storage-transactions.csv");
    expect(Object.keys(args)).not.toContain("path");
    expect((args.options as Record<string, unknown>).include_pending).toBe(true);
    expect(await screen.findByText("1 transaction exported")).toBeInTheDocument();
  });

  /** The history end to end, what the choices keep of it in full
      colour: the same rule as the count beside it. */
  it("shows on a ruler what the choices keep", async () => {
    const day = (n: number) => Date.UTC(2025, 0, n, 12) / 1000;
    const moved = (n: number, net_sats: number) => ({
      ...SNAPSHOT.txs[0],
      txid: String(n % 10).repeat(64),
      net_sats,
      status: { state: "confirmed" as const, height: 199_000 + n, timestamp: day(n) },
    });
    walletIpc({
      wallet_snapshot: () => ({
        ...SNAPSHOT,
        txs: [moved(21, 5_000), moved(11, -400), moved(1, 9_000)],
      }),
    });
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: "Export" }));
    await screen.findByText(/3 of 3 transactions selected/);
    const kept = () =>
      [...document.querySelectorAll("[data-range-scale] [data-mark]")].map((mark) =>
        [mark.getAttribute("data-mark"), mark.getAttribute("data-kept")].join(" "),
      );
    expect(kept()).toEqual(["received true", "sent true", "received true"]);
    expect(screen.getByText("2025-01-01")).toBeInTheDocument();
    expect(screen.getByText("2025-01-21")).toBeInTheDocument();
    expect(document.querySelector("[data-bound]")).toBeNull();

    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2025-01-05" } });
    await user.click(screen.getByRole("radio", { name: "Received" }));
    expect(await screen.findByText(/1 of 3 transactions selected/)).toBeInTheDocument();
    expect(kept()).toEqual(["received false", "sent false", "received true"]);
    expect(document.querySelectorAll("[data-bound='from']")).toHaveLength(1);
  });

  /** The bounds are whole UTC days, the days of the file's
      `date_utc` column, and the page says so beside the fields. */
  it("bounds the range by UTC days, and says so", async () => {
    const exported = vi.fn((_args: Record<string, unknown>) => undefined);
    walletIpc({
      export_transactions_csv: (args) => {
        exported(args);
        return 1;
      },
    });
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: "Export" }));
    expect(
      await screen.findByText(
        "Days in UTC, as the file dates each transaction. Leave empty to export the full history.",
      ),
    ).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("From"), { target: { value: "2025-01-01" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2025-12-31" } });
    await user.click(screen.getByRole("button", { name: /export csv/i }));
    await waitFor(() => expect(exported).toHaveBeenCalledTimes(1));
    const options = exported.mock.calls[0][0].options as Record<string, unknown>;
    expect(options.from).toBe(Date.UTC(2025, 0, 1) / 1000);
    expect(options.to).toBe(Date.UTC(2025, 11, 31) / 1000 + 86_399);
  });

  /** The days are typed, in the app's one language, never the system's
      date field; one that does not read is said, and nothing exports
      rather than a file of the whole history. */
  it("says a day it cannot read, and exports nothing", async () => {
    walletIpc();
    renderApp();
    await screen.findByText("Bitcoin price");
    await userEvent.setup().click(sidebar().getByRole("button", { name: "Export" }));
    const from = await screen.findByLabelText("From");
    expect(from).toHaveAttribute("type", "text");
    expect(from).toHaveAttribute("placeholder", "YYYY-MM-DD");

    fireEvent.change(from, { target: { value: "2026-02-31" } });
    expect(screen.getByRole("alert")).toHaveTextContent(
      "Write each day as YYYY-MM-DD, for example 2026-01-31.",
    );
    expect(from).toHaveAttribute("aria-invalid", "true");
    expect(screen.getByRole("button", { name: /export csv/i })).toBeDisabled();

    fireEvent.change(from, { target: { value: "2026-03-01" } });
    fireEvent.change(screen.getByLabelText("To"), { target: { value: "2026-02-01" } });
    expect(screen.getByRole("alert")).toHaveTextContent("The range ends before it starts.");

    fireEvent.change(screen.getByLabelText("To"), { target: { value: "" } });
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  /** A file that could not be written stays said under the button,
      not in a toast gone before it is read. */
  it("says under the button when the file was not written", async () => {
    walletIpc({
      export_transactions_csv: () => Promise.reject({ kind: "internal", message: "disk full" }),
    });
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: "Export" }));
    await screen.findByText(/1 of 1 transaction selected/);

    await user.click(screen.getByRole("button", { name: /export csv/i }));
    expect(await screen.findByRole("alert")).toHaveTextContent(
      "The file was not written: disk full",
    );
  });

  it("says nothing when the save dialog is closed on nothing", async () => {
    walletIpc({ export_transactions_csv: () => null });
    renderApp();
    const user = userEvent.setup();
    await screen.findByText("Bitcoin price");
    await user.click(sidebar().getByRole("button", { name: "Export" }));
    await screen.findByText(/1 of 1 transaction selected/);

    await user.click(screen.getByRole("button", { name: /export csv/i }));

    // No file, no count: the button simply comes back.
    expect(await screen.findByRole("button", { name: "Export CSV…" })).toBeEnabled();
    expect(screen.queryByText(/transactions? exported/)).not.toBeInTheDocument();
  });
});

describe("add wallet flow", () => {
  beforeEach(() => {
    const added: WalletMeta[] = [];
    mockIPC((cmd, args) => {
      switch (cmd) {
        case "get_settings":
          return SETTINGS;
        case "list_wallets":
          return added;
        case "parse_input":
          return PARSED_TPUB;
        case "add_wallet": {
          added.push(WALLET);
          return WALLET;
        }
        case "wallet_snapshot":
          return SNAPSHOT;
        case "utxos":
          return [];
        case "receive_addresses":
          return receiveEntries(0);
        case "fetch_price_history":
          return PRICE_HISTORY;
        case "price_table":
          return PRICE_TABLE;
        case "set_app_pref":
          return undefined;
        case "tor_status":
          return TOR_STATUS;
        case "sync_wallet":
          return {
            wallet_id: WALLET.id,
            new_tx_count: 0,
            balance: WALLET.cached.balance,
            tip_height: 200_000,
            took_ms: 10,
            backend: "mempool.space",
          };
        case "sync_all":
          return { reports: [], failures: [] };
        default:
          throw new Error(`unexpected command ${cmd} ${JSON.stringify(args)}`);
      }
    });
  });

  it("offers the derivation only for a key that leaves it open", async () => {
    const calls: unknown[] = [];
    mockIPC((cmd, args) => {
      switch (cmd) {
        case "get_settings":
          return SETTINGS;
        case "list_wallets":
          return [];
        case "parse_input": {
          calls.push(args);
          const paths = (args as { derivation?: { receive: string } | null })
            .derivation;
          if (paths?.receive === "0'/*") {
            return Promise.reject({
              kind: "invalid_input",
              message: "invalid derivation path: a hardened step cannot be derived",
            });
          }
          return paths
            ? {
                ...PARSED_TPUB,
                derivation: {
                  receive: paths.receive,
                  change:
                    (args as { derivation: { change: string | null } }).derivation
                      .change,
                  origin: null,
                },
                preview_address: "tb1qother0preview00000000000000000000000",
              }
            : PARSED_TPUB;
        }
        case "set_app_pref":
          return undefined;
        case "sync_all":
          return { reports: [], failures: [] };
        default:
          throw new Error(`unexpected command ${cmd}`);
      }
    });

    renderApp();
    const user = userEvent.setup();
    await user.click((await screen.findAllByRole("button", { name: /add a wallet/i }))[0]);
    await user.type(
      screen.getByLabelText(/descriptor, extended public key/i),
      "tpubDDnGNapGEY6...",
    );
    await user.click(screen.getByRole("button", { name: /continue/i }));
    await screen.findByText(/recognized as/i);

    await user.click(screen.getByRole("button", { name: /advanced/i }));
    const receive = screen.getByLabelText(/receive path/i);
    const change = screen.getByLabelText(/change path/i);
    expect(receive).toHaveValue("0/*");

    // An empty change branch means "do not track change", not "0/*".
    await user.clear(receive);
    await user.type(receive, "5/*");
    await user.clear(change);
    await user.click(screen.getByRole("button", { name: /^apply$/i }));

    await waitFor(() => {
      expect(screen.getByTestId("preview-address")).toHaveTextContent(
        "tb1qother0preview00000000000000000000000",
      );
    });
    const applied = calls.at(-1) as { derivation: { receive: string; change: null } };
    expect(applied.derivation.receive).toBe("5/*");
    expect(applied.derivation.change).toBeNull();

    // A path the core refuses is said under the fields, and the card
    // above keeps the parse that did work.
    await user.clear(screen.getByLabelText(/receive path/i));
    await user.type(screen.getByLabelText(/receive path/i), "0'/*");
    await user.click(screen.getByRole("button", { name: /^apply$/i }));
    expect(
      await screen.findByText(/a hardened step cannot be derived/i),
    ).toBeInTheDocument();
    expect(screen.getByTestId("preview-address")).toHaveTextContent(
      "tb1qother0preview00000000000000000000000",
    );
  });

  it("parses, confirms, and adds", async () => {
    renderApp();
    const user = userEvent.setup();
    await user.click((await screen.findAllByRole("button", { name: /add a wallet/i }))[0]);

    await user.type(
      screen.getByLabelText(/descriptor, extended public key/i),
      "tpubDDnGNapGEY6...",
    );
    await user.click(screen.getByRole("button", { name: /continue/i }));

    // Confirmation step: recognition is explicit, never silent.
    expect(await screen.findByText(/recognized as/i)).toBeInTheDocument();
    expect(screen.getByText(/carries no script type/i)).toBeInTheDocument();
    // A lone key leaves the script type open: the choice is offered,
    // preset on the core's default, next to the address it produces.
    expect(screen.getByRole("combobox", { name: "Script type" })).toHaveTextContent("Native SegWit");
    expect(screen.getByTestId("preview-address")).toHaveTextContent(
      PARSED_TPUB.preview_address as string,
    );

    await user.type(screen.getByLabelText(/^name$/i), "Cold storage");
    await user.click(screen.getByRole("button", { name: /^add wallet$/i }));

    await waitFor(() => {
      expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    });
    expect(await screen.findByText("0.00150000")).toBeInTheDocument();
  });

  it("rebuilds the descriptors through the core when the script type changes", async () => {
    const parseCalls: unknown[] = [];
    const addCalls: unknown[] = [];
    mockIPC((cmd, args) => {
      const payload = (args ?? {}) as Record<string, unknown>;
      switch (cmd) {
        case "get_settings":
          return SETTINGS;
        case "list_wallets":
          return [];
        case "parse_input":
          parseCalls.push(payload.script);
          return payload.script === "taproot" ? PARSED_TPUB_TAPROOT : PARSED_TPUB;
        case "add_wallet":
          addCalls.push(payload.parsed);
          return WALLET;
        case "set_app_pref":
        case "sync_wallet":
          return undefined;
        default:
          return undefined;
      }
    });
    renderApp();
    const user = userEvent.setup();
    await user.click((await screen.findAllByRole("button", { name: /add a wallet/i }))[0]);
    await user.type(screen.getByLabelText(/descriptor, extended public key/i), "tpubDDnGNapGEY6...");
    await user.click(screen.getByRole("button", { name: /continue/i }));

    await screen.findByRole("combobox", { name: "Script type" });
    await choose(user, "Script type", "Taproot");
    // The core answered with new descriptors and a new first address.
    await waitFor(() => {
      expect(screen.getByTestId("preview-address")).toHaveTextContent(
        PARSED_TPUB_TAPROOT.preview_address as string,
      );
    });
    expect(screen.getByRole("combobox", { name: "Script type" })).toHaveTextContent("Taproot");
    expect(screen.queryByText(/carries no script type/i)).not.toBeInTheDocument();
    expect(parseCalls).toEqual([null, "taproot"]);

    await user.type(screen.getByLabelText(/^name$/i), "Taproot cold");
    await user.click(screen.getByRole("button", { name: /^add wallet$/i }));
    await waitFor(() => expect(addCalls).toHaveLength(1));
    expect((addCalls[0] as ParsedInput).payload).toMatchObject({ script: "taproot" });
  });
});

describe("private material", () => {
  beforeEach(() => {
    mockIPC((cmd) => {
      switch (cmd) {
        case "get_settings":
          return SETTINGS;
        case "list_wallets":
          return [];
        case "parse_input":
          return Promise.reject({
            kind: "private_material",
            message: "input contains private key material and was rejected",
          });
        default:
          throw new Error(`unexpected command ${cmd}`);
      }
    });
  });

  it("refuses a private key with a clear message", async () => {
    renderApp();
    const user = userEvent.setup();
    await user.click((await screen.findAllByRole("button", { name: /add a wallet/i }))[0]);
    await user.type(
      screen.getByLabelText(/descriptor, extended public key/i),
      "xprv9s21ZrQH143K...",
    );
    await user.click(screen.getByRole("button", { name: /continue/i }));
    expect(
      await screen.findByText(
        "This holds a private key, and Gerfaut only watches: nothing was saved. Bring the public descriptor or extended public key instead.",
      ),
    ).toBeInTheDocument();
  });
});

vi.mock("./lib/links", () => ({
  openLink: vi.fn(),
}));

describe("the app lock", () => {
  const LOCKED: Settings = {
    ...SETTINGS,
    app_lock: { kind: "pin", biometric: false },
  };

  beforeEach(() => {
    useLock.setState({ lock: null, locked: false, seen: false });
    document.documentElement.removeAttribute("data-theme");
  });

  afterEach(() => {
    useLock.setState({ lock: null, locked: false, seen: false });
    useUi.setState({ theme: "light" });
    document.documentElement.removeAttribute("data-theme");
  });

  function mockLocked(
    verdicts: LockVerdict[],
    prefs?: Record<string, string>,
    seen?: string[],
  ) {
    const settings = prefs ? { ...LOCKED, app_prefs: prefs } : LOCKED;
    let attempt = 0;
    mockIPC((cmd) => {
      seen?.push(cmd);
      switch (cmd) {
        case "lock_app":
          return undefined;
        case "get_settings":
          return settings;
        case "app_lock":
          return settings.app_lock;
        case "verify_app_lock":
          return verdicts[Math.min(attempt++, verdicts.length - 1)];
        case "list_wallets":
          return [WALLET];
        case "wallet_snapshot":
          return SNAPSHOT;
        case "utxos":
          return [];
        case "receive_addresses":
          return receiveEntries(0);
        case "fetch_price_history":
          return PRICE_HISTORY;
        case "price_table":
          return PRICE_TABLE;
        case "set_app_pref":
          return undefined;
        case "sync_all":
          return { reports: [], failures: [] };
        default:
          throw new Error(`unexpected command ${cmd}`);
      }
    });
  }

  it("opens locked, with nothing of a wallet behind it", async () => {
    mockLocked([{ unlocked: false, failures: 1, retry_after_secs: 0 }]);
    renderApp();

    expect(await screen.findByText("Locked")).toBeInTheDocument();
    expect(screen.queryByRole("navigation", { name: "Navigation" })).not.toBeInTheDocument();
    expect(screen.queryByText(WALLET.name)).not.toBeInTheDocument();
  });

  // A Save backend whose certificate question was still open when the
  // vault locked: nothing of it shows on the lock screen, and the
  // question comes back once the vault is open, rather than the choice
  // being dropped without a word.
  it("keeps a certificate question behind the lock, and asks it after the unlock", async () => {
    mockLocked([{ unlocked: true, failures: 0, retry_after_secs: 0 }]);
    useBackendSave.setState({
      ask: {
        network: "signet",
        url: "ssl://node.example.org:50002",
        config: { type: "custom_electrum", url: "ssl://node.example.org:50002" },
        report: {
          host: "node.example.org:50002",
          status: "unknown",
          fingerprint: FINGERPRINT,
          reason: "self-signed",
          subject: null,
          expires: null,
        },
      },
    });
    renderApp();
    const user = userEvent.setup();

    await screen.findByText("Locked");
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(screen.queryByText(/node\.example\.org/)).not.toBeInTheDocument();

    await user.type(screen.getByLabelText("PIN"), "1234");
    await user.click(screen.getByRole("button", { name: /unlock/i }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/No public authority vouches/)).toBeInTheDocument();
  });

  it("syncs nothing while the curtain is drawn", async () => {
    // A sync behind the lock screen posts a *new* notification naming
    // a wallet and an amount over it. Locking cannot take back the ones
    // the system already showed — that is what masking is for — but it
    // must not add to them. The refresh is not dropped, only held back.
    let syncs = 0;
    mockIPC((cmd) => {
      switch (cmd) {
        case "get_settings":
          return LOCKED;
        case "app_lock":
          return LOCKED.app_lock;
        case "verify_app_lock":
          return { unlocked: true, failures: 0, retry_after_secs: 0 };
        case "list_wallets":
          return [WALLET];
        case "wallet_snapshot":
          return SNAPSHOT;
        case "utxos":
          return [];
        case "receive_addresses":
          return receiveEntries(0);
        case "fetch_price_history":
          return PRICE_HISTORY;
        case "price_table":
          return PRICE_TABLE;
        case "set_app_pref":
          return undefined;
        case "sync_all":
          syncs += 1;
          return { reports: [], failures: [] };
        default:
          throw new Error(`unexpected command ${cmd}`);
      }
    });
    renderApp();
    const user = userEvent.setup();

    await screen.findByText("Locked");
    expect(syncs).toBe(0);

    await user.type(screen.getByLabelText("PIN"), "1234");
    await user.click(screen.getByRole("button", { name: /unlock/i }));
    await screen.findByRole("navigation", { name: "Navigation" });

    await waitFor(() => expect(syncs).toBe(1));
  });

  /** Behind the lock the vault answers the theme alone. After the
      unlock the whole set of preferences comes back slower than the
      wallet list: the shell waits for it, and the balances never show
      for a frame with "Hide amounts" on. */
  it("keeps the amounts hidden from the first frame after the unlock", async () => {
    let unlocked = false;
    const pending: (() => void)[] = [];
    const seen: string[] = [];
    const full: Settings = {
      ...LOCKED,
      app_prefs: {},
      preferences: { ...PREFERENCES, masked: true },
    };
    mockIPC((cmd) => {
      seen.push(cmd);
      switch (cmd) {
        case "get_settings":
          if (!unlocked) return { ...LOCKED, app_prefs: {} };
          return new Promise((resolve) => pending.push(() => resolve(full)));
        case "app_lock":
          return LOCKED.app_lock;
        case "verify_app_lock":
          unlocked = true;
          return { unlocked: true, failures: 0, retry_after_secs: 0 };
        case "list_wallets":
          return [WALLET];
        case "wallet_snapshot":
          return SNAPSHOT;
        case "utxos":
          return [];
        case "receive_addresses":
          return receiveEntries(0);
        case "fetch_price_history":
          return PRICE_HISTORY;
        case "price_table":
          return PRICE_TABLE;
        case "set_app_pref":
          return undefined;
        case "sync_all":
          return { reports: [], failures: [] };
        default:
          throw new Error(`unexpected command ${cmd}`);
      }
    });
    renderApp();
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText("PIN"), "1234");
    await user.click(screen.getByRole("button", { name: /unlock/i }));
    await waitFor(() => expect(seen).toContain("list_wallets"));
    await waitFor(() => expect(pending.length).toBeGreaterThan(0));
    expect(screen.queryByRole("navigation", { name: "Navigation" })).not.toBeInTheDocument();
    expect(screen.queryByText(/0\.00150000/)).not.toBeInTheDocument();

    act(() => pending.forEach((release) => release()));
    await screen.findByRole("navigation", { name: "Navigation" });
    expect(screen.queryByText(/0\.00150000/)).not.toBeInTheDocument();
    expect(screen.getAllByText(/•••••/).length).toBeGreaterThan(0);
  });

  it("says a wrong PIN plainly and stays", async () => {
    mockLocked([{ unlocked: false, failures: 1, retry_after_secs: 0 }]);
    renderApp();
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText("PIN"), "9999");
    await user.click(screen.getByRole("button", { name: /unlock/i }));

    expect(await screen.findByText("Wrong PIN")).toBeInTheDocument();
    expect(screen.getByText("Locked")).toBeInTheDocument();
  });

  it("marks a refused PIN in Alerte until the next keystroke", async () => {
    mockLocked([{ unlocked: false, failures: 1, retry_after_secs: 0 }]);
    renderApp();
    const user = userEvent.setup();
    const field = await screen.findByLabelText("PIN");
    expect(field).not.toHaveAttribute("aria-invalid");
    expect(field).toHaveClass("border-border");

    await user.type(field, "9999");
    await user.click(screen.getByRole("button", { name: /unlock/i }));

    // Read out by the live line, which says it in Alerte, fading in on the spot.
    const status = screen.getByRole("status");
    await waitFor(() => expect(status).toHaveTextContent("Wrong PIN"));
    expect(status).toHaveClass("text-alert");
    expect(within(status).getByText("Wrong PIN")).toHaveClass("animate-swap");
    // The field takes an Alerte edge, focused as it is.
    expect(field).toHaveFocus();
    expect(field).toHaveAttribute("aria-invalid", "true");
    expect(field).toHaveClass("border-alert", "focus-visible:border-alert");
    expect(field).not.toHaveClass("border-border");

    // The next keystroke clears both.
    await user.keyboard("1");
    expect(field).not.toHaveAttribute("aria-invalid");
    expect(field).toHaveClass("border-border");
    expect(field).not.toHaveClass("border-alert");
    expect(status.textContent).toBe("");
  });

  it("counts down the wait the core imposes, and refuses to try meanwhile", async () => {
    mockLocked([{ unlocked: false, failures: 3, retry_after_secs: 5 }]);
    renderApp();
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText("PIN"), "0000");
    await user.click(screen.getByRole("button", { name: /unlock/i }));

    await waitFor(() => {
      expect(screen.getByRole("status")).toHaveTextContent(
        "Too many attempts. Try again in 5 s",
      );
    });
    expect(screen.getByRole("button", { name: /unlock/i })).toBeDisabled();
    expect(screen.getByLabelText("PIN")).toBeDisabled();
  });

  it("the right PIN opens the app", async () => {
    mockLocked([{ unlocked: true, failures: 0, retry_after_secs: 0 }]);
    renderApp();
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText("PIN"), "1234");
    await user.click(screen.getByRole("button", { name: /unlock/i }));

    expect(
      await screen.findByRole("navigation", { name: "Navigation" }),
    ).toBeInTheDocument();
    expect(screen.queryByText("Locked")).not.toBeInTheDocument();
  });

  it("Ctrl+L draws the curtain again", async () => {
    mockLocked([{ unlocked: true, failures: 0, retry_after_secs: 0 }]);
    renderApp();
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText("PIN"), "1234");
    await user.click(screen.getByRole("button", { name: /unlock/i }));
    await screen.findByRole("navigation", { name: "Navigation" });

    await user.keyboard("{Control>}l{/Control}");

    expect(await screen.findByText("Locked")).toBeInTheDocument();
    expect(screen.queryByText(WALLET.name)).not.toBeInTheDocument();
  });

  it("decides the lock before a wallet or a theme reaches the screen", async () => {
    // The frame that matters is the one where the vault answers with
    // the wallet list already in hand — a refetch, a remount, a slow
    // keychain. Everything is ready to be drawn, and the lock and the
    // theme both live in the answer that has only just landed. Read
    // from an ordinary effect they arrive a frame late, and the
    // sidebar, the wallet names and the light ramp are drawn once
    // before the lock screen takes their place.
    mockLocked([{ unlocked: false, failures: 1, retry_after_secs: 0 }], {
      "onboarding.seen": "1",
      "desktop.theme": "dark",
    });

    // One observer for the document and the theme alike, so what it
    // collects comes back in the order the screen actually changed.
    const drawn: string[] = [];
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        if (record.type === "attributes") {
          drawn.push(`theme:${document.documentElement.dataset.theme}`);
          continue;
        }
        for (const node of Array.from(record.addedNodes)) {
          const text = node.textContent ?? "";
          if (text.includes(WALLET.name)) drawn.push("wallet");
          else if (text.includes("Locked")) drawn.push("lock");
        }
      }
    });
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
      childList: true,
      subtree: true,
    });

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    client.setQueryData(["wallets", "signet"], [WALLET]);
    try {
      render(
        <QueryClientProvider client={client}>
          <App />
        </QueryClientProvider>,
      );
      await screen.findByText("Locked");
    } finally {
      observer.disconnect();
    }

    expect(drawn).not.toContain("wallet");
    expect(drawn).toContain("lock");
    // And the theme is the first thing the vault's answer changes, so
    // no frame is ever painted on the wrong ramp.
    expect(drawn[0]).toBe("theme:dark");
  });

  it("asks the vault for nothing of a wallet while it is shut", async () => {
    // The lock screen used to be a curtain in front of a cache the
    // vault had already filled: the wallet list, its balances, its
    // descriptors. Behind the curtain nothing is asked for at all.
    const seen: string[] = [];
    mockLocked([{ unlocked: true, failures: 0, retry_after_secs: 0 }], undefined, seen);
    renderApp();
    const user = userEvent.setup();

    await screen.findByText("Locked");
    expect(seen).not.toContain("list_wallets");

    await user.type(screen.getByLabelText("PIN"), "1234");
    await user.click(screen.getByRole("button", { name: /unlock/i }));
    await screen.findByRole("navigation", { name: "Navigation" });

    // And once a secret went through, the vault is read normally.
    expect(seen).toContain("list_wallets");
  });

  it("Ctrl+L shuts the vault and empties what it had answered", async () => {
    const seen: string[] = [];
    mockLocked([{ unlocked: true, failures: 0, retry_after_secs: 0 }], undefined, seen);
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <App />
      </QueryClientProvider>,
    );
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText("PIN"), "1234");
    await user.click(screen.getByRole("button", { name: /unlock/i }));
    await screen.findByRole("navigation", { name: "Navigation" });
    expect(client.getQueryData(["wallets", "signet"])).toBeDefined();
    const limits = coreCase<WatchLimitsChoice>("WatchLimitsChoice", "current");
    client.setQueryData(["price-table"], PRICE_TABLE);
    client.setQueryData(["live-limits"], limits);

    await user.keyboard("{Control>}l{/Control}");
    await screen.findByText("Locked");

    // The Rust side is told, so the commands stop answering there too.
    await waitFor(() => expect(seen).toContain("lock_app"));
    // And what it had already answered is gone from the webview.
    expect(client.getQueryData(["wallets", "signet"])).toBeUndefined();
    expect(client.getQueryData(["snapshot", WALLET.id])).toBeUndefined();
    const kept = client.getQueryData<Settings>(["settings"]);
    expect(kept?.app_lock).toEqual(LOCKED.app_lock);
    expect(kept?.electrum_certs).toEqual({});
    // The constants of the build stay: the currency and source menus,
    // the ranges of the price card, come back with the screen.
    expect(client.getQueryData(["price-table"])).toEqual(PRICE_TABLE);
    expect(client.getQueryData(["live-limits"])).toEqual(limits);
  });

  it("Ctrl+L keeps the startup answer, so the lock screen comes straight up", async () => {
    let asked = 0;
    mockIPC((cmd) => {
      switch (cmd) {
        case "startup_failure":
          asked += 1;
          return null;
        case "lock_app":
        case "set_app_pref":
          return undefined;
        case "get_settings":
          return LOCKED;
        case "app_lock":
          return LOCKED.app_lock;
        case "verify_app_lock":
          return { unlocked: true, failures: 0, retry_after_secs: 0 };
        case "list_wallets":
          return [WALLET];
        case "wallet_snapshot":
          return SNAPSHOT;
        case "utxos":
          return [];
        case "receive_addresses":
          return receiveEntries(0);
        case "fetch_price_history":
          return PRICE_HISTORY;
        case "price_table":
          return PRICE_TABLE;
        case "sync_all":
          return { reports: [], failures: [] };
        default:
          throw new Error(`unexpected command ${cmd}`);
      }
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <App />
      </QueryClientProvider>,
    );
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText("PIN"), "1234");
    await user.click(screen.getByRole("button", { name: /unlock/i }));
    await screen.findByRole("navigation", { name: "Navigation" });

    await user.keyboard("{Control>}l{/Control}");
    expect(screen.queryByText("Opening vault…")).not.toBeInTheDocument();
    await screen.findByText("Locked");
    expect(client.getQueryData(["startup"])).toBeNull();
    expect(asked).toBe(1);
  });

  it("asks the vault about its own network from the first read after an unlock", async () => {
    // The settings answered behind the lock carry the vault's network,
    // and that is what the first list and the first sync go out with.
    // Answered as the default instead, a signet vault was asked for
    // its mainnet wallets — none — and drawn empty, tour and all.
    const asked: { cmd: string; network: unknown }[] = [];
    mockIPC((cmd, args) => {
      const payload = (args ?? {}) as { network?: unknown };
      if (cmd === "list_wallets" || cmd === "sync_all") {
        asked.push({ cmd, network: payload.network });
      }
      switch (cmd) {
        case "get_settings":
          return LOCKED;
        case "app_lock":
          return LOCKED.app_lock;
        case "verify_app_lock":
          return { unlocked: true, failures: 0, retry_after_secs: 0 };
        case "list_wallets":
          return payload.network === "signet" ? [WALLET] : [];
        case "wallet_snapshot":
          return SNAPSHOT;
        case "utxos":
          return [];
        case "receive_addresses":
          return receiveEntries(0);
        case "fetch_price_history":
          return PRICE_HISTORY;
        case "price_table":
          return PRICE_TABLE;
        case "set_app_pref":
          return undefined;
        case "sync_all":
          return { reports: [], failures: [] };
        default:
          throw new Error(`unexpected command ${cmd}`);
      }
    });
    renderApp();
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText("PIN"), "1234");
    await user.click(screen.getByRole("button", { name: /unlock/i }));
    await screen.findAllByText(WALLET.name);
    await waitFor(() => expect(asked.some((call) => call.cmd === "sync_all")).toBe(true));

    // The read of every network's wallets names none, by design: it only
    // tells a first launch from a network without wallets.
    const scoped = asked.filter((call) => !(call.cmd === "list_wallets" && call.network === null));
    expect(scoped.length).toBeGreaterThan(0);
    for (const call of scoped) expect(call.network).toBe("signet");
    expect(screen.queryByText(/no wallets watched yet/i)).not.toBeInTheDocument();
  });

  it("reads a command refused by the lock as the lock, not a broken vault", async () => {
    // A read in flight when the curtain falls comes back refused. The
    // answer is the lock screen, not "the vault could not be opened".
    mockIPC((cmd) => {
      switch (cmd) {
        case "get_settings":
          return LOCKED;
        case "app_lock":
          return LOCKED.app_lock;
        case "lock_app":
          return undefined;
        case "list_wallets":
          throw { kind: "locked", message: "Gerfaut is locked." };
        default:
          return undefined;
      }
    });
    renderApp();

    expect(await screen.findByText("Locked")).toBeInTheDocument();
    expect(screen.queryByText(/vault could not be opened/i)).not.toBeInTheDocument();
  });

  it("a PIN field takes digits only", async () => {
    mockLocked([{ unlocked: false, failures: 1, retry_after_secs: 0 }]);
    renderApp();
    const user = userEvent.setup();

    const field = await screen.findByLabelText("PIN");
    await user.type(field, "12ab34");
    expect(field).toHaveValue("1234");
    expect(field).toHaveAttribute("inputmode", "numeric");
  });
});

describe("the welcome tour", () => {
  // Both stores live at module scope: a test that turned the tour off
  // would otherwise decide for the next one.
  beforeEach(() => {
    useUi.setState({ tour: "closed", tourDismissed: false });
    useLock.setState({ lock: null, locked: false, seen: false });
  });

  function mockEmptyVault(prefs: Record<string, string>) {
    mockIPC((cmd) => {
      switch (cmd) {
        case "get_settings":
          return { ...SETTINGS, app_prefs: prefs };
        case "list_wallets":
          return [];
        case "app_lock":
          return null;
        case "set_app_pref":
          return undefined;
        case "sync_all":
          return { reports: [], failures: [] };
        default:
          throw new Error(`unexpected command ${cmd}`);
      }
    });
  }

  it("introduces the app on a vault with nothing in it", async () => {
    mockEmptyVault({});
    renderApp();

    expect(await screen.findByText("Watch, never spend")).toBeInTheDocument();
  });

  it("is not shown again once seen", async () => {
    mockEmptyVault({ "onboarding.seen": "1" });
    renderApp();

    expect(await screen.findByText(/no wallets watched yet/i)).toBeInTheDocument();
    expect(screen.queryByText("Watch, never spend")).not.toBeInTheDocument();
  });

  it("never greets a vault that holds wallets, not even across a lock", async () => {
    // The tour stands in front of an empty vault and nothing else. A
    // vault that holds wallets and never wrote the flag used to be
    // greeted at every launch and every unlock, because the list was
    // read as empty for the frame before it was read at all — and an
    // unlock always starts from that frame, the curtain having emptied
    // the cache.
    const LOCKED: Settings = {
      ...SETTINGS,
      app_prefs: {},
      app_lock: { kind: "pin", biometric: false },
    };
    mockIPC((cmd) => {
      switch (cmd) {
        case "get_settings":
          return LOCKED;
        case "app_lock":
          return LOCKED.app_lock;
        case "lock_app":
          return undefined;
        case "verify_app_lock":
          return { unlocked: true, failures: 0, retry_after_secs: 0 };
        case "list_wallets":
          return [WALLET];
        case "wallet_snapshot":
          return SNAPSHOT;
        case "utxos":
          return [];
        case "receive_addresses":
          return receiveEntries(0);
        case "fetch_price_history":
          return PRICE_HISTORY;
        case "price_table":
          return PRICE_TABLE;
        case "set_app_pref":
          return undefined;
        case "sync_all":
          return { reports: [], failures: [] };
        default:
          throw new Error(`unexpected command ${cmd}`);
      }
    });
    renderApp();
    const user = userEvent.setup();

    await user.type(await screen.findByLabelText("PIN"), "1234");
    await user.click(screen.getByRole("button", { name: /unlock/i }));
    await screen.findByRole("navigation", { name: "Navigation" });
    await screen.findAllByText(WALLET.name);
    expect(screen.queryByText("Watch, never spend")).not.toBeInTheDocument();

    await user.keyboard("{Control>}l{/Control}");
    await screen.findByText("Locked");
    await user.type(screen.getByLabelText("PIN"), "1234");
    await user.click(screen.getByRole("button", { name: /unlock/i }));
    await screen.findByRole("navigation", { name: "Navigation" });
    await screen.findAllByText(WALLET.name);

    expect(screen.queryByText("Watch, never spend")).not.toBeInTheDocument();
  });

  it("walking to the end remembers it", async () => {
    const prefs: Record<string, string> = {};
    mockIPC((cmd, args) => {
      switch (cmd) {
        case "get_settings":
          return { ...SETTINGS, app_prefs: prefs };
        case "list_wallets":
          return [];
        case "app_lock":
          return null;
        case "set_app_pref": {
          const { key, value } = args as { key: string; value: string };
          prefs[key] = value;
          return undefined;
        }
        case "sync_all":
          return { reports: [], failures: [] };
        default:
          throw new Error(`unexpected command ${cmd}`);
      }
    });
    renderApp();
    const user = userEvent.setup();

    await screen.findByText("Watch, never spend");
    for (let step = 0; step < 3; step++) {
      await user.click(screen.getByRole("button", { name: /^next$/i }));
    }
    expect(screen.getByText("Keep it yours")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /get started/i }));

    await waitFor(() => {
      expect(prefs["onboarding.seen"]).toBe("1");
    });
    expect(screen.queryByText("Keep it yours")).not.toBeInTheDocument();
  });

  it("is taken down by the lock, and a replay does not come back behind it", async () => {
    const LOCKED: Settings = {
      ...SETTINGS,
      app_lock: { kind: "pin", biometric: false },
    };
    mockIPC((cmd) => {
      switch (cmd) {
        case "get_settings":
          return LOCKED;
        case "app_lock":
          return LOCKED.app_lock;
        case "lock_app":
          return undefined;
        case "verify_app_lock":
          return { unlocked: true, failures: 0, retry_after_secs: 0 };
        case "list_wallets":
          return [];
        case "set_app_pref":
          return undefined;
        case "sync_all":
          return { reports: [], failures: [] };
        default:
          throw new Error(`unexpected command ${cmd}`);
      }
    });
    renderApp();
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText("PIN"), "1234");
    await user.click(screen.getByRole("button", { name: /unlock/i }));
    await screen.findByRole("navigation", { name: "Navigation" });

    await openSettings(user, "About");
    await user.click(screen.getByRole("button", { name: "Show the welcome tour" }));
    expect(await screen.findByText("Watch, never spend")).toBeInTheDocument();

    await user.keyboard("{Control>}l{/Control}");
    await screen.findByText("Locked");
    await user.type(screen.getByLabelText("PIN"), "1234");
    await user.click(screen.getByRole("button", { name: /unlock/i }));
    await screen.findByRole("navigation", { name: "Navigation" });

    expect(screen.queryByText("Watch, never spend")).not.toBeInTheDocument();
  });

  it("is one tour, replayed from About and retired for good on Skip", async () => {
    const prefs: Record<string, string> = { "onboarding.seen": "1" };
    const written: string[] = [];
    mockIPC((cmd, args) => {
      switch (cmd) {
        case "get_settings":
          return { ...SETTINGS, app_prefs: prefs };
        case "list_wallets":
          return [];
        case "app_lock":
          return null;
        case "set_app_pref": {
          const { key, value } = args as { key: string; value: string };
          written.push(`${key}=${value}`);
          prefs[key] = value;
          return undefined;
        }
        case "sync_all":
          return { reports: [], failures: [] };
        default:
          throw new Error(`unexpected command ${cmd}`);
      }
    });
    renderApp();
    const user = userEvent.setup();
    expect(await screen.findByText(/no wallets watched yet/i)).toBeInTheDocument();
    expect(screen.queryByText("Watch, never spend")).not.toBeInTheDocument();

    await openSettings(user, "About");
    await user.click(screen.getByRole("button", { name: "Show the welcome tour" }));
    expect(await screen.findAllByText("Watch, never spend")).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: "Skip" }));
    await waitFor(() => {
      expect(screen.queryByText("Watch, never spend")).not.toBeInTheDocument();
    });
    expect(written).toEqual(["onboarding.seen=1"]);
  });
});

describe("restoring a backup", () => {
  /** A desktop on mainnet restores the phone's backup, all signet: the
      workspace follows the wallets, and what the backup's settings put
      in place shows at once, not at the next launch. */
  it("lands the wallets of another network in sight, with the settings applied", async () => {
    let settings: Settings = { ...SETTINGS, active_network: "mainnet" };
    let wallets: WalletMeta[] = [];
    const calls: string[] = [];
    walletIpc({
      get_settings: () => settings,
      list_wallets: (args) =>
        wallets.filter((wallet) => args.network == null || wallet.network === args.network),
      pick_backup_file: () => ({ name: "phone.gerfaut", data: "R0ZCQUNLVVA=" }),
      preview_backup: () => ({
        created_at: 1_755_000_000,
        has_settings: true,
        wallets: [
          {
            index: 0,
            name: "Cold storage",
            network: "signet",
            kind: WALLET.kind,
            already_watched: false,
            refused: null,
          },
        ],
        backends: [{ network: "signet", backend: "node.example.org" }],
        electrum_hosts: [],
      }),
      import_backup: () => {
        calls.push("import_backup");
        wallets = [WALLET];
        settings = {
          ...settings,
          gap_limit: 50,
          backends: { signet: { type: "custom_electrum", url: "ssl://node.example.org:50002" } },
        };
        return { added: [WALLET], skipped: 0, settings_applied: true };
      },
      set_active_network: (args) => {
        calls.push("set_active_network");
        settings = { ...settings, active_network: args.network as Settings["active_network"] };
        return undefined;
      },
      // The sync that follows is still running: its own toast would
      // take the restore's place.
      sync_all: (args) => {
        calls.push(`sync_all ${String(args.network)}`);
        return new Promise(() => {});
      },
    });
    renderApp();
    const user = userEvent.setup();
    expect(await screen.findByText("No wallets watched yet")).toBeInTheDocument();

    await openSettings(user, "Backup & sync");
    await user.click(screen.getByRole("button", { name: "Restore…" }));
    await user.click(await screen.findByRole("button", { name: /open a file/i }));
    await user.type(await screen.findByLabelText("Password"), "correct horse");
    await user.click(screen.getByRole("button", { name: "Open backup" }));
    await user.click(await screen.findByRole("switch", { name: /apply node settings/i }));
    await user.click(screen.getByRole("button", { name: "Restore 1 wallet" }));

    expect(await screen.findByText("1 wallet restored · settings applied")).toBeInTheDocument();
    expect(calls.slice(0, 2)).toEqual(["import_backup", "set_active_network"]);
    // The first wallets of a fresh desktop also start the launch sync:
    // every sync goes to the network they are on.
    expect(calls.slice(2)).not.toHaveLength(0);
    expect(calls.slice(2).every((call) => call === "sync_all signet")).toBe(true);
    // The settings shown are the vault's, read again: the network the
    // wallets are on, and the backend and gap limit the backup brought.
    await openSettings(user, "Network");
    expect(await screen.findByRole("button", { name: /^Signet/, pressed: true })).toBeInTheDocument();
    expect(screen.getByLabelText("Host")).toHaveValue("node.example.org");
    await openSettings(user, "Wallets");
    expect(screen.getByLabelText("Gap limit")).toHaveValue("50");
    // And the wallet is in sight, not filed under a network nobody shows.
    await user.click(sidebar().getByRole("button", { name: "Overview" }));
    expect(await screen.findByRole("heading", { name: "Cold storage" })).toBeInTheDocument();
  });
});

describe("tor", () => {
  it("says which Tor a build carries, and refuses the one it does not", async () => {
    mockIPC((cmd) => {
      switch (cmd) {
        case "get_settings":
          return SETTINGS;
        case "list_wallets":
          return [WALLET];
        case "tor_status":
          return TOR_STATUS;
        case "wallet_snapshot":
          return SNAPSHOT;
        case "utxos":
          return [];
        case "receive_addresses":
          return receiveEntries(0);
        case "fetch_price_history":
          return PRICE_HISTORY;
        case "price_table":
          return PRICE_TABLE;
        case "set_app_pref":
          return undefined;
        case "sync_all":
          return { reports: [], failures: [] };
        default:
          throw new Error(`unexpected command ${cmd}`);
      }
    });
    renderApp();
    const user = userEvent.setup();
    // The sidebar only exists once the vault and its wallets are in.
    await screen.findByRole("navigation", { name: "Navigation" });
    await openSettings(user, "Network");

    // No built-in client here: the option is shown, not offered, and
    // the copy says why rather than failing later.
    expect(
      await screen.findByText(/this build has no tor of its own/i),
    ).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Built-in" })).toBeDisabled();
    // The address is configurable: a Tor Browser listens on 9150.
    expect(screen.getByLabelText(/socks address/i)).toBeInTheDocument();
  });

  it("stores the mode the user picks", async () => {
    let sent: unknown = null;
    mockIPC((cmd, args) => {
      switch (cmd) {
        case "get_settings":
          return SETTINGS;
        case "list_wallets":
          return [WALLET];
        case "tor_status":
          return { ...TOR_STATUS, embedded_available: true };
        case "set_tor_settings":
          sent = args;
          return undefined;
        case "wallet_snapshot":
          return SNAPSHOT;
        case "utxos":
          return [];
        case "receive_addresses":
          return receiveEntries(0);
        case "fetch_price_history":
          return PRICE_HISTORY;
        case "price_table":
          return PRICE_TABLE;
        case "set_app_pref":
          return undefined;
        case "sync_all":
          return { reports: [], failures: [] };
        default:
          throw new Error(`unexpected command ${cmd}`);
      }
    });
    renderApp();
    const user = userEvent.setup();
    await screen.findByRole("navigation", { name: "Navigation" });
    await openSettings(user, "Network");

    await user.click(await screen.findByRole("radio", { name: "Built-in" }));
    await waitFor(() => {
      expect(sent).not.toBeNull();
    });
    expect((sent as { settings: { mode: string } }).settings.mode).toBe("embedded");
  });

  it("reads the built-in Tor's start in steps of ten", async () => {
    mockIPC((cmd) => {
      switch (cmd) {
        case "get_settings":
          return SETTINGS;
        case "list_wallets":
          return [WALLET];
        case "tor_status":
          return {
            ...TOR_STATUS,
            embedded_available: true,
            running: true,
            bootstrap_percent: 35,
          };
        case "tor_connect":
          // Still starting: the answer never comes within the test.
          return new Promise(() => undefined);
        case "wallet_snapshot":
          return SNAPSHOT;
        case "utxos":
          return [];
        case "receive_addresses":
          return receiveEntries(0);
        case "fetch_price_history":
          return PRICE_HISTORY;
        case "price_table":
          return PRICE_TABLE;
        case "set_app_pref":
          return undefined;
        case "sync_all":
          return { reports: [], failures: [] };
        default:
          throw new Error(`unexpected command ${cmd}`);
      }
    });
    renderApp();
    const user = userEvent.setup();
    await screen.findByRole("navigation", { name: "Navigation" });
    await openSettings(user, "Network");

    await user.click(await screen.findByRole("button", { name: "Test the connection" }));
    const line = await screen.findByText(/starting the built-in tor/i);
    expect(line).toHaveAttribute("role", "status");
    // Announced at a coarse step, English spacing, no per-second chatter.
    expect(line).toHaveTextContent(/Starting the built-in Tor… 30%$/);
    expect(line).not.toHaveTextContent("35");
  });
});

describe("the date of the last sync", () => {
  /** A wallet synced `minutes` ago by the real clock: these lines are
      dated by it. Half a minute more, so a line drawn by a clock that
      last beat a few seconds ago still reads the same minute. */
  function syncedAgo(minutes: number, base: WalletMeta = WALLET): WalletMeta {
    return {
      ...base,
      last_sync: { ...WALLET.last_sync!, at: Math.floor(Date.now() / 1000) - minutes * 60 - 30 },
    };
  }

  function withWallets(list: WalletMeta[], overrides: Parameters<typeof walletIpc>[0] = {}) {
    walletIpc({
      list_wallets: () => list,
      wallet_snapshot: (args) => {
        const meta = list.find((wallet) => wallet.id === args.id)!;
        return { ...SNAPSHOT, meta };
      },
      ...overrides,
    });
  }

  function syncLine() {
    return screen.getByRole("navigation", { name: "Navigation" }).querySelector<HTMLElement>(
      "[data-sync-line]",
    );
  }

  /** The startup sync has answered: the row is back to "Sync all". */
  async function synced() {
    const nav = within(await screen.findByRole("navigation", { name: "Navigation" }));
    expect(await nav.findByRole("button", { name: "Sync all" })).toBeEnabled();
  }

  /** The sidebar, once the shell is up. */
  async function rail() {
    return within(await screen.findByRole("navigation", { name: "Navigation" }));
  }

  const other: WalletMeta = { ...WALLET, id: "w-2", name: "Spending" };

  it("dates the wallets in the sidebar, quietly, and leaves the backend to the Overview", async () => {
    withWallets([syncedAgo(2)]);
    renderApp();
    await synced();
    expect(sidebar().getByText(line("Synced 2 min ago"))).toBeInTheDocument();
    expect(syncLine()).toHaveClass("text-muted");
    expect(syncLine()!.querySelector("[data-glyph]")).toBe(null);
    expect(sidebar().queryByText(/mempool\.space/)).not.toBeInTheDocument();
    // Text, not a second control.
    expect(within(syncLine()!).queryByRole("button")).not.toBeInTheDocument();
  });

  /** The page's own line announces a sync on Transactions and UTXOs:
      the sidebar's would say it twice, at every refresh. It is read
      where it stands, with its date. */
  it("keeps the sidebar's line out of what is announced", async () => {
    withWallets([syncedAgo(2)], { sync_all: () => new Promise(() => {}) });
    renderApp();
    expect(await (await rail()).findByRole("button", { name: "Syncing…" })).toBeInTheDocument();
    expect(syncLine()!.closest("[aria-live]")).toBe(null);
    expect(syncLine()!.querySelector("[aria-live]")).toBe(null);
    const date = sidebar().getByText("last sync 2 min ago");
    expect(date.closest("[aria-hidden='true']")).toBe(null);
  });

  /** Back after an hour: the sync ends before the figures it fetched
      are read back. Meanwhile the old date is on its way out, and is
      not said old for that moment. */
  it("does not flash amber between the end of a sync and the figures read back", async () => {
    const old = syncedAgo(60);
    const fresh = syncedAgo(0);
    let release: () => void = () => {};
    const back = new Promise<void>((resolve) => {
      release = resolve;
    });
    // Read before the sync, the old date; after it, the new one, once
    // let through.
    let afterSync = false;
    walletIpc({
      sync_all: () => {
        afterSync = true;
        return { reports: [], failures: [] };
      },
      list_wallets: () => (afterSync ? back.then(() => [fresh]) : [old]),
      wallet_snapshot: () =>
        afterSync ? back.then(() => ({ ...SNAPSHOT, meta: fresh })) : { ...SNAPSHOT, meta: old },
    });
    renderApp();
    await synced();
    const status = within(screen.getByRole("region", { name: "Watch status" }));
    expect(sidebar().getByText(line("Synced 1 h ago"))).toBeInTheDocument();
    expect(syncLine()).toHaveClass("text-muted");
    expect(syncLine()!.querySelector("[data-glyph]")).toBe(null);
    expect(status.getByText("1 h ago").closest(".text-pending")).toBe(null);

    await act(async () => release());
    expect(await sidebar().findByText(line("Synced just now"))).toBeInTheDocument();
    expect(syncLine()).toHaveClass("text-muted");
  });

  it("dates the least fresh wallet, in amber behind a clock past half an hour", async () => {
    withWallets([syncedAgo(2), syncedAgo(45, other)]);
    renderApp();
    await synced();
    expect(sidebar().getByText(line("Synced 45 min ago"))).toBeInTheDocument();
    expect(syncLine()).toHaveClass("text-pending");
    expect(syncLine()!.querySelector("[data-glyph='clock-alert']")).not.toBe(null);
  });

  it("says a failure, and the date the figures on screen are from, not why", async () => {
    const why = "sync failed via mempool.space: timed out";
    useUi.setState({ syncErrors: { [other.id]: why } });
    withWallets([syncedAgo(4), syncedAgo(1, other)]);
    renderApp();
    await synced();
    expect(sidebar().getByText("Sync failed")).toBeInTheDocument();
    expect(sidebar().getByText("last sync 4 min ago")).toBeInTheDocument();
    expect(syncLine()).toHaveClass("text-pending");
    expect(syncLine()!.querySelector("[data-glyph='alert-triangle']")).not.toBe(null);
    expect(sidebar().queryByText(why)).not.toBeInTheDocument();
  });

  /** The failure the sync of every wallet hands back is on screen the
      moment it lands, a fresh date or not. */
  it("says at once a failure the sync of every wallet answers", async () => {
    withWallets([syncedAgo(2)], {
      sync_all: () => ({
        reports: [],
        failures: [{ wallet_id: WALLET.id, kind: "sync", message: "timed out" }],
      }),
    });
    renderApp();
    expect(await (await rail()).findByText("Sync failed")).toBeInTheDocument();
    const status = within(screen.getByRole("region", { name: "Watch status" }));
    expect(status.getByText("Sync failed")).toBeInTheDocument();
  });

  it("keeps the date before a sync that runs", async () => {
    withWallets([syncedAgo(4)], { sync_all: () => new Promise(() => {}) });
    renderApp();
    expect(await (await rail()).findByRole("button", { name: "Syncing…" })).toBeInTheDocument();
    expect(sidebar().getByText("last sync 4 min ago")).toBeInTheDocument();
    expect(syncLine()).toHaveClass("text-muted");
  });

  /** The row already says it: the line adds no date it has not got,
      and never "Never synced". */
  it("says nothing more than a sync that runs before the first one answers", async () => {
    withWallets([{ ...WALLET, last_sync: null }], { sync_all: () => new Promise(() => {}) });
    renderApp();
    expect(await (await rail()).findByRole("button", { name: "Syncing…" })).toBeInTheDocument();
    expect(syncLine()).toHaveTextContent(/^$/);
    expect(sidebar().queryByText("Never synced")).not.toBeInTheDocument();
  });

  it("says a network whose wallets never synced so", async () => {
    withWallets([{ ...WALLET, last_sync: null }]);
    renderApp();
    expect(await (await rail()).findByText("Never synced")).toBeInTheDocument();
  });

  it("has no line without a wallet", async () => {
    withWallets([]);
    renderApp();
    expect(await screen.findByText("No wallets watched yet")).toBeInTheDocument();
    expect(syncLine()).toBe(null);
  });

  describe("in the folded rail", () => {
    async function fold() {
      const user = userEvent.setup();
      await synced();
      await user.click(sidebar().getByRole("button", { name: "Collapse sidebar" }));
    }

    /** In sight in the tooltip; to a screen reader, once: the row is
        named by its label and described by the line. */
    it("puts the date in the tooltip of the row", async () => {
      withWallets([syncedAgo(2)]);
      renderApp();
      await fold();
      const row = sidebar().getByRole("button", { name: "Sync all" });
      expect(row).toHaveAttribute("title", "Sync all · Synced 2 min ago");
      expect(row).toHaveAccessibleDescription("Synced 2 min ago");
      expect(row.querySelector("[data-mark]")).toBe(null);
    });

    it("keeps an old sync in sight with a mark on the icon", async () => {
      withWallets([syncedAgo(45)]);
      renderApp();
      await fold();
      const row = sidebar().getByRole("button", { name: "Sync all" });
      expect(row).toHaveAttribute("title", "Sync all · Synced 45 min ago");
      const mark = row.querySelector("[data-mark='stale']");
      expect(mark).toHaveClass("text-pending");
      expect(mark!.querySelector("[data-glyph='clock-alert']")).not.toBe(null);
    });

    it("keeps a failure in sight with a mark on the icon", async () => {
      useUi.setState({ syncErrors: { [WALLET.id]: "timed out" } });
      withWallets([syncedAgo(4)]);
      renderApp();
      await fold();
      const row = sidebar().getByRole("button", { name: "Sync all" });
      expect(row).toHaveAttribute("title", "Sync all · Sync failed · last sync 4 min ago");
      expect(row.querySelector("[data-mark='failed'] [data-glyph='alert-triangle']")).not.toBe(null);
    });
  });

  describe("in Watch status", () => {
    it("dates a recent sync in the text colour", async () => {
      withWallets([syncedAgo(2)]);
      renderApp();
      const status = within(await screen.findByRole("region", { name: "Watch status" }));
      const value = status.getByText("2 min ago");
      expect(value.closest(".text-pending")).toBe(null);
    });

    it("says in amber behind a clock a sync half an hour old", async () => {
      withWallets([syncedAgo(45)]);
      renderApp();
      const status = within(await screen.findByRole("region", { name: "Watch status" }));
      await synced();
      const value = status.getByText("45 min ago").parentElement!;
      expect(value).toHaveClass("text-pending");
      expect(value.querySelector("[data-glyph='clock-alert']")).not.toBe(null);
    });

    /** The value of the "Last sync" row, read with its label. */
    async function lastSync() {
      const status = within(await screen.findByRole("region", { name: "Watch status" }));
      return status.getByText("Last sync").nextElementSibling as HTMLElement;
    }

    /** Read with its label, "Last sync: 4 min ago · Sync failed": the
        age is the last good sync's, before the failure, on the row
        itself, with the reason under it as before. */
    it("dates the last good sync before a failure, in the row", async () => {
      const why = "sync failed via mempool.space: timed out";
      useUi.setState({ syncErrors: { [WALLET.id]: why } });
      withWallets([syncedAgo(4)]);
      renderApp();
      const value = await lastSync();
      expect(value).toHaveTextContent(/^4 min ago · Sync failed$/);
      expect(within(value).getByText(/4 min ago/).closest(".text-pending")).toBe(null);
      const failed = within(value).getByText("Sync failed");
      expect(failed).toHaveClass("text-pending");
      expect(value.querySelector("[data-glyph='alert-triangle']")).not.toBe(null);
      const status = within(screen.getByRole("region", { name: "Watch status" }));
      expect(status.getByText(sentence(why))).toBeInTheDocument();
      expect(status.queryByText(/^Last synced/)).not.toBeInTheDocument();
    });

    it("says a failure alone when no sync ever got through", async () => {
      useUi.setState({ syncErrors: { [WALLET.id]: "timed out" } });
      withWallets([{ ...WALLET, last_sync: null }]);
      renderApp();
      const value = await lastSync();
      expect(value).toHaveTextContent(/^Sync failed$/);
      expect(value.querySelector("[data-glyph='alert-triangle']")).not.toBe(null);
    });
  });

  /** The startup sync and the refresh look in the same moment: one
      sync, not two. */
  it("syncs once at startup, however old the last sync", async () => {
    let syncs = 0;
    withWallets([syncedAgo(60)], {
      sync_all: () => {
        syncs += 1;
        return { reports: [], failures: [] };
      },
    });
    renderApp();
    await synced();
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(syncs).toBe(1);
  });
});
