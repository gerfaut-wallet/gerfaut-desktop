import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { mockIPC } from "@tauri-apps/api/mocks";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import type { TorActivity, TorMode, TorStatus } from "../../lib/ipc";
import { TorSection } from "./TorSection";

const STATUS: TorStatus = {
  mode: "auto",
  socks_proxy: "127.0.0.1:9050",
  via: null,
  socks: null,
  running: false,
  bootstrapped: false,
  bootstrap_percent: 0,
  error: null,
  embedded_available: true,
  system_socks_owner: null,
};

/** The section, with a vault whose answer to a new mode the test gives
    when it wants. */
function mount(status: Partial<TorStatus> = {}) {
  let settle: { resolve: () => void; reject: (error: unknown) => void } | null = null;
  mockIPC((cmd) => {
    if (cmd === "tor_status") return { ...STATUS, ...status };
    if (cmd === "set_tor_settings") {
      return new Promise<void>((resolve, reject) => {
        settle = { resolve, reject };
      });
    }
    return undefined;
  });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const view = render(
    <QueryClientProvider client={client}>
      <TorSection tor={{ mode: status.mode ?? "auto", socks_proxy: null }} />
    </QueryClientProvider>,
  );
  return { user: userEvent.setup(), settle: () => settle!, unmount: view.unmount };
}

const radio = (name: string) => screen.getByRole("radio", { name });

describe("the Tor card", () => {
  /** The price is one more request that follows the syncs. */
  it("says the price goes through Tor too", () => {
    mount();
    expect(
      screen.getByText(
        /When a backend goes through Tor, the price does too, or is not fetched while Tor is out of reach\./,
      ),
    ).toBeInTheDocument();
  });
});

/** Whether the connections go through Tor is the transport's answer,
    not the client's: the built-in Tor stays up once started, after the
    backend has left it for the clear. The person must not read "Tor"
    while the syncs go out without it. */
describe("what goes through Tor now", () => {
  const STILL_UP: Partial<TorStatus> = {
    running: true,
    bootstrapped: true,
    bootstrap_percent: 100,
    via: "embedded",
  };

  function mountWith(activity: TorActivity) {
    mockIPC((cmd) => {
      if (cmd === "tor_status") return { ...STATUS, ...STILL_UP };
      if (cmd === "tor_activity") return activity;
      return undefined;
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <TorSection tor={{ mode: "auto", socks_proxy: null }} />
      </QueryClientProvider>,
    );
  }

  it("says the server is reached without Tor while the built-in one still runs", async () => {
    mountWith({ state: "off" });
    expect(
      await screen.findByText("Your server is reached directly, without Tor."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/through the built-in Tor/)).not.toBeInTheDocument();
  });

  /** The test's failure comes with the core's prefix, the transport's
      without: the same failure is said once. */
  it("says a failed test once", async () => {
    mockIPC((cmd) => {
      if (cmd === "tor_status") return { ...STATUS, mode: "system" };
      if (cmd === "tor_activity")
        return { state: "failed", error: "no Tor proxy answers at 127.0.0.1:9050" };
      if (cmd === "tor_connect")
        return Promise.reject({ kind: "tor", message: "tor: no Tor proxy answers at 127.0.0.1:9050" });
      return undefined;
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <TorSection tor={{ mode: "system", socks_proxy: null }} />
      </QueryClientProvider>,
    );
    await screen.findByText("No Tor proxy answers at 127.0.0.1:9050.");

    await userEvent.setup().click(screen.getByRole("button", { name: "Test the connection" }));
    await screen.findByRole("alert");
    expect(screen.getAllByText(/no Tor proxy answers/i)).toHaveLength(1);
  });

  it("says the connections go through the built-in Tor when they do", async () => {
    mountWith({ state: "on", via: "embedded" });
    expect(
      await screen.findByText("Connections go through the built-in Tor."),
    ).toBeInTheDocument();
    expect(screen.queryByText(/without Tor/)).not.toBeInTheDocument();
  });
});

describe("the Tor mode", () => {
  /** The vault answers once the live watch has taken the new route, a
      second or more on a remote server: the choice does not wait. */
  it("shows the mode chosen before the vault answers", async () => {
    const { user, settle } = mount();
    await waitFor(() => expect(radio("Built-in")).toBeEnabled());

    await user.click(radio("Built-in"));
    expect(radio("Built-in")).toHaveAttribute("aria-checked", "true");
    expect(radio("Automatic")).toHaveAttribute("aria-checked", "false");
    expect(screen.getByText(/^Only the built-in Tor\./)).toBeInTheDocument();
    expect(screen.queryByLabelText("SOCKS address")).not.toBeInTheDocument();
    settle().resolve();
  });

  it("puts the vault's mode back when it refuses the new one", async () => {
    const { user, settle } = mount();
    await waitFor(() => expect(radio("System Tor")).toBeEnabled());

    await user.click(radio("System Tor"));
    expect(radio("System Tor")).toHaveAttribute("aria-checked", "true");
    settle().reject({ kind: "internal", message: "the vault could not be written" });
    await screen.findByText("The vault could not be written.");
    expect(radio("Automatic")).toHaveAttribute("aria-checked", "true");
  });
});

describe("the SOCKS address", () => {
  /** Leaving the field saves it, and the mode clicked at once saves
      again before the vault has answered the first: the second carries
      the address the field shows too. */
  it("goes with a mode chosen right after it was typed", async () => {
    const sent: unknown[] = [];
    mockIPC((cmd, payload) => {
      if (cmd === "tor_status") return STATUS;
      if (cmd === "set_tor_settings") {
        sent.push((payload as { settings: unknown }).settings);
        return new Promise<void>(() => {});
      }
      return undefined;
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <TorSection tor={{ mode: "auto", socks_proxy: null }} />
      </QueryClientProvider>,
    );
    const user = userEvent.setup();
    await waitFor(() => expect(radio("System Tor")).toBeEnabled());

    await user.type(screen.getByLabelText("SOCKS address"), "127.0.0.1:9150");
    await user.click(radio("System Tor"));

    expect(sent).toEqual([
      { mode: "auto", socks_proxy: "127.0.0.1:9150" },
      { mode: "system", socks_proxy: "127.0.0.1:9150" },
    ]);
  });
});

describe("a SOCKS address the core refuses", () => {
  const REFUSED = "This is an onion address, not the address of a Tor proxy.";

  function mountRefusing(error: unknown, mode: TorMode = "auto") {
    mockIPC((cmd) => {
      if (cmd === "tor_status") return STATUS;
      if (cmd === "set_tor_settings") return Promise.reject(error);
      return undefined;
    });
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <TorSection tor={{ mode, socks_proxy: null }} />
      </QueryClientProvider>,
    );
    return userEvent.setup();
  }

  it("says why under the field and tied to it, until the address changes", async () => {
    const user = mountRefusing({ kind: "invalid_input", message: REFUSED });
    const field = screen.getByLabelText("SOCKS address");
    expect(field).not.toHaveAttribute("aria-invalid");
    await user.type(field, "abcdef.onion");
    await user.tab();

    const said = await screen.findByText(REFUSED);
    expect(field).toBeInvalid();
    expect(field).toHaveAccessibleDescription(new RegExp(REFUSED));
    expect(said).toHaveClass("text-alert");
    expect(field.nextElementSibling).toBe(said);

    await user.type(field, "x");
    expect(screen.queryByText(REFUSED)).not.toBeInTheDocument();
    expect(field).not.toHaveAttribute("aria-invalid");
  });

  it("says it at the foot of the card when no field shows it", async () => {
    // Back to the built-in Tor, which has no address to type.
    const user = mountRefusing({ kind: "invalid_input", message: REFUSED }, "embedded");
    await waitFor(() => expect(radio("System Tor")).toBeEnabled());
    await user.click(radio("System Tor"));
    expect(await screen.findByText(REFUSED)).toBeInTheDocument();
    expect(screen.queryByLabelText("SOCKS address")).not.toBeInTheDocument();
  });

  it("leaves a mode the vault would not store at the foot of the card", async () => {
    const user = mountRefusing({ kind: "vault", message: "the disk is full" });
    await waitFor(() => expect(radio("System Tor")).toBeEnabled());
    await user.click(radio("System Tor"));
    const said = await screen.findByText("The disk is full.");
    expect(said).not.toHaveClass("text-alert");
    expect(screen.getByLabelText("SOCKS address")).not.toHaveAttribute("aria-invalid");
  });
});

/** A proxy on a loopback address that another account runs is not
    taken for the person's own Tor. The card says why, with the way
    out, and what it says follows what is at stake: amber when Gerfaut
    has already moved to its own Tor, red when the traffic does go
    through someone else's proxy. */
describe("the proxy of another account", () => {
  const AUTO_OTHER =
    "Another account on this computer runs the proxy at 127.0.0.1:9050, so Gerfaut uses its built-in Tor. If that proxy is yours, choose System Tor.";

  it("is said in Automatic, in amber, with the choice that overrides it", async () => {
    mount({ system_socks_owner: "other_account" });
    const note = await screen.findByText(AUTO_OTHER);
    expect(note.closest("div.rounded-md")).toHaveClass("text-pending");
  });

  it("says Gerfaut cannot tell, when it could not read who runs the proxy", async () => {
    mount({ system_socks_owner: "unknown" });
    const note = await screen.findByText(
      "Gerfaut can't tell which account runs the proxy at 127.0.0.1:9050, so it uses its built-in Tor. If that proxy is yours, choose System Tor.",
    );
    expect(note.closest("div.rounded-md")).toHaveClass("text-pending");
  });

  it("is said in System Tor, in red, because the traffic goes through it", async () => {
    mount({ mode: "system", system_socks_owner: "other_account" });
    const note = await screen.findByText(
      "Another account on this computer runs this proxy. It can see which servers Gerfaut reaches.",
    );
    expect(note.closest("div.rounded-md")).toHaveClass("text-alert");
  });

  /** A warning is a panel of its own: the card it is about does not
      hold it. */
  it("is a panel under the card, not a line inside it", async () => {
    mount({ system_socks_owner: "other_account" });
    const note = await screen.findByText(/Another account on this computer runs the proxy/);
    const panel = note.closest("div.rounded-md")!;
    expect(panel.closest("section")).toBeNull();
    expect(screen.getByText("Test the connection").closest("section")).not.toBeNull();
  });

  it("is said in the line under Automatic that the Tor must also be the person's own", async () => {
    mount();
    expect(
      await screen.findByText(
        "The Tor on this machine if it answers and is yours, the built-in one otherwise.",
      ),
    ).toBeInTheDocument();
  });

  it("says nothing for a proxy of this account or the system, or when there is none to read", async () => {
    for (const owner of ["this_account", "system", null] as const) {
      const { unmount } = mount({ system_socks_owner: owner });
      // The status has been read once the built-in choice opens.
      await waitFor(() => expect(radio("Built-in")).toBeEnabled());
      expect(screen.queryByText(/Another account|can't tell which account/)).not.toBeInTheDocument();
      unmount();
    }
    // System Tor on a proxy nobody could be read for: no claim either.
    mount({ mode: "system", system_socks_owner: "unknown" });
    await waitFor(() => expect(radio("Built-in")).toBeEnabled());
    expect(screen.queryByText(/Another account|can't tell which account/)).not.toBeInTheDocument();
  });
});
