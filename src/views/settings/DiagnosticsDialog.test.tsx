import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { coreFixtures } from "../../test/core";
import { useUi } from "../../state/store";
import { AboutSection } from "./AboutSection";

vi.mock("../../lib/links", () => ({ openLink: vi.fn() }));

/** The text the core writes for a vault with no wallet, as it is. */
const TEXT = (coreFixtures.get("Diagnostic") as { no_wallet: { text: string } }).no_wallet.text;

/** The bridge, answering the diagnostics with `answer` and anything else
    with nothing; the languages it was asked in. */
function bridge(answer: () => unknown) {
  const asked: unknown[] = [];
  mockIPC((cmd, args) => {
    if (cmd === "diagnostic") {
      asked.push((args as { language: string }).language);
      return answer();
    }
    return null;
  });
  return asked;
}

function renderAbout() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const user = userEvent.setup();
  render(
    <QueryClientProvider client={client}>
      <AboutSection />
    </QueryClientProvider>,
  );
  return user;
}

const opener = () => screen.getByRole("button", { name: "Copy diagnostics" });

beforeEach(() => {
  useUi.setState({ toast: null });
});

afterEach(() => {
  clearMocks();
  vi.restoreAllMocks();
});

describe("the diagnostics", () => {
  it("show the core's text exactly, and copy exactly that", async () => {
    const asked = bridge(() => ({ text: TEXT }));
    const user = renderAbout();

    await user.click(opener());
    const dialog = await screen.findByRole("dialog", { name: "Diagnostics" });
    expect(dialog).toHaveTextContent("Nothing is sent. Paste it into your report.");
    const shown = await screen.findByText(/^Gerfaut diagnostics/);
    expect(shown.tagName).toBe("PRE");
    expect(shown.textContent).toBe(TEXT);
    expect(asked).toEqual([navigator.language]);

    await user.click(screen.getByRole("button", { name: "Copy" }));
    expect(await navigator.clipboard.readText()).toBe(TEXT);
    expect(useUi.getState().toast).toBe("Copied");
  });

  it("say so when the clipboard refuses the copy", async () => {
    bridge(() => ({ text: TEXT }));
    const user = renderAbout();
    await user.click(opener());
    await screen.findByText(/^Gerfaut diagnostics/);
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("refused"));

    await user.click(screen.getByRole("button", { name: "Copy" }));

    expect(
      await screen.findByText("Not copied: select the text and copy it yourself."),
    ).toBeInTheDocument();
    expect(useUi.getState().toast).toBeNull();
  });

  it("say they are being read until the core answers", async () => {
    let answer: (value: unknown) => void = () => {};
    bridge(() => new Promise((resolve) => (answer = resolve)));
    const user = renderAbout();

    await user.click(opener());
    expect(await screen.findByRole("status")).toHaveTextContent("Loading…");
    expect(screen.getByRole("button", { name: "Copy" })).toBeDisabled();

    answer({ text: TEXT });
    expect((await screen.findByText(/^Gerfaut diagnostics/)).textContent).toBe(TEXT);
    expect(screen.queryByText("Loading…")).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copy" })).toBeEnabled();
  });

  it("say so when they cannot be read, and read again on asking", async () => {
    let fail = true;
    bridge(() =>
      fail ? Promise.reject({ kind: "internal", message: "no answer" }) : { text: TEXT },
    );
    const user = renderAbout();

    await user.click(opener());
    expect(await screen.findByRole("alert")).toHaveTextContent("The diagnostics could not be loaded.");
    expect(screen.getByRole("button", { name: "Copy" })).toBeDisabled();
    // The core's message is not shown: it is not part of the diagnostics.
    expect(screen.queryByText(/no answer/)).not.toBeInTheDocument();

    fail = false;
    await user.click(screen.getByRole("button", { name: "Try again" }));
    expect((await screen.findByText(/^Gerfaut diagnostics/)).textContent).toBe(TEXT);
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("take the focus, close on Escape, and hand the focus back", async () => {
    bridge(() => ({ text: TEXT }));
    const user = renderAbout();

    opener().focus();
    await user.keyboard("{Enter}");
    const dialog = await screen.findByRole("dialog", { name: "Diagnostics" });
    await screen.findByText(/^Gerfaut diagnostics/);
    expect(dialog).toContainElement(document.activeElement as HTMLElement);

    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    await waitFor(() => expect(opener()).toHaveFocus());
  });

  it("close on Close", async () => {
    bridge(() => ({ text: TEXT }));
    const user = renderAbout();

    await user.click(opener());
    await screen.findByText(/^Gerfaut diagnostics/);
    // The header's icon button is named Close too: the footer's is the last.
    const closes = screen.getAllByRole("button", { name: "Close" });
    await user.click(closes[closes.length - 1]);
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });
});
