import { emit } from "@tauri-apps/api/event";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { act, renderHook } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  CLIPBOARD_NOT_CLEARED,
  NOT_CLEARED,
  NOT_COPIED,
  UNGUARDED,
  copiedWords,
  stayWords,
  useClipboard,
  useClipboardEvents,
} from "./clipboard";
import { useLock } from "./lock";
import { useUi } from "./store";

/** The commands the copies sent, with what they carried. */
function rust(answer: () => unknown) {
  const sent: unknown[] = [];
  mockIPC((cmd, args) => {
    if (cmd !== "copy_sensitive") throw new Error(`unexpected command ${cmd}`);
    sent.push((args as { text: string }).text);
    return answer();
  });
  return sent;
}

beforeEach(() => {
  // user-event's stand-in for the webview's clipboard.
  userEvent.setup();
  useUi.setState({ toast: null });
  useLock.setState({ locked: false });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("copying", () => {
  it("sends a secret to the Rust side and says how long it stays", async () => {
    const sent = rust(() => 60);
    const write = vi.spyOn(navigator.clipboard, "writeText");
    const { result } = renderHook(() => useClipboard({ sensitive: true, toast: "Descriptor copied" }));

    let copied: unknown;
    await act(async () => {
      copied = await result.current.copy("wpkh([d34db33f/84h/0h/0h]xpub/0/*)");
    });
    expect(copied).toEqual({ kept: false, seconds: 60 });
    expect(sent).toEqual(["wpkh([d34db33f/84h/0h/0h]xpub/0/*)"]);
    // Never the webview's clipboard as well: it would keep the secret.
    expect(write).not.toHaveBeenCalled();
    expect(result.current.copied).toBe(true);
    expect(useUi.getState().toast).toBe("Descriptor copied for 1 minute");
  });

  /** The Rust side could not open the clipboard: the plain clipboard
      takes the secret, and the toast says plainly that nothing will
      clear it, for longer than a toast usually stays. */
  it("copies a secret the Rust side refuses, and says nothing will clear it", async () => {
    rust(() => Promise.reject({ kind: "internal", message: "no clipboard" }));
    const { result } = renderHook(() => useClipboard({ sensitive: true, toast: null }));

    let copied: unknown;
    await act(async () => {
      copied = await result.current.copy("wpkh([d34db33f/84h/0h/0h]xpub/1/*)");
    });
    expect(copied).toEqual({ kept: true, unguarded: true });
    expect(await navigator.clipboard.readText()).toBe("wpkh([d34db33f/84h/0h/0h]xpub/1/*)");
    expect(result.current.copied).toBe(true);
    // Said even to a caller that keeps its own toast.
    expect(useUi.getState().toast).toBe(UNGUARDED);
  });

  /** The lock fell while the copy waited its turn: the secret goes to
      no clipboard at all. */
  it("copies no secret once the lock has fallen", async () => {
    rust(() => Promise.reject({ kind: "locked", message: "Gerfaut is locked." }));
    const { result } = renderHook(() => useClipboard({ sensitive: true }));

    let copied: unknown;
    await act(async () => {
      copied = await result.current.copy("wpkh([d34db33f/84h/0h/0h]xpub/1/*)");
    });
    expect(copied).toBeNull();
    expect(await navigator.clipboard.readText()).toBe("");
  });

  /** The curtain falls in this window before the Rust side hears of it:
      a copy that failed there for another reason is not handed to the
      plain clipboard behind it. */
  it("copies no secret behind the curtain, whatever the Rust side answers", async () => {
    rust(() => {
      useLock.setState({ locked: true });
      return Promise.reject({ kind: "internal", message: "no clipboard" });
    });
    const { result } = renderHook(() => useClipboard({ sensitive: true }));

    let copied: unknown;
    await act(async () => {
      copied = await result.current.copy("wpkh([d34db33f/84h/0h/0h]xpub/1/*)");
    });
    expect(copied).toBeNull();
    expect(await navigator.clipboard.readText()).toBe("");
  });

  it("says a secret no clipboard took was not copied", async () => {
    rust(() => Promise.reject({ kind: "internal", message: "no clipboard" }));
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    const { result } = renderHook(() => useClipboard({ sensitive: true }));

    let copied: unknown;
    await act(async () => {
      copied = await result.current.copy("wpkh([d34db33f/84h/0h/0h]xpub/1/*)");
    });
    expect(copied).toBeNull();
    expect(result.current.failed).toBe(true);
    expect(useUi.getState().toast).toBe(NOT_COPIED);
  });

  it("keeps what is on the chain on the plain clipboard", async () => {
    const sent = rust(() => 60);
    const { result } = renderHook(() => useClipboard());

    await act(async () => {
      await result.current.copy("tb1qexampleaddress0");
    });
    expect(sent).toEqual([]);
    expect(await navigator.clipboard.readText()).toBe("tb1qexampleaddress0");
    expect(useUi.getState().toast).toBe("Copied");
  });

  it("says nothing in a toast when the plain clipboard refuses", async () => {
    vi.spyOn(navigator.clipboard, "writeText").mockRejectedValue(new Error("denied"));
    const { result } = renderHook(() => useClipboard());

    let copied: unknown;
    await act(async () => {
      copied = await result.current.copy("abcd");
    });
    expect(copied).toBeNull();
    expect(result.current.failed).toBe(true);
    expect(result.current.copied).toBe(false);
    expect(useUi.getState().toast).toBeNull();
  });

  it("can leave the toast to the caller", async () => {
    rust(() => 60);
    const { result } = renderHook(() => useClipboard({ sensitive: true, toast: null }));
    await act(async () => {
      await result.current.copy("abcd");
    });
    expect(useUi.getState().toast).toBeNull();
  });
});

describe("the words", () => {
  it("says the stay in minutes when it is whole minutes", () => {
    expect(stayWords(60)).toBe("1 minute");
    expect(stayWords(120)).toBe("2 minutes");
    expect(stayWords(45)).toBe("45 seconds");
  });

  it("adds the stay only to a copy that will be cleared", () => {
    expect(copiedWords("Copied", { kept: true })).toBe("Copied");
    expect(copiedWords("Copied", { kept: true, unguarded: true })).toBe(UNGUARDED);
    expect(copiedWords("Descriptor copied", { kept: false, seconds: 60 })).toBe(
      "Descriptor copied for 1 minute",
    );
  });
});

describe("a secret the clearing gave up on", () => {
  beforeEach(() => {
    mockIPC(() => undefined, { shouldMockEvents: true });
  });
  afterEach(() => clearMocks());

  /** The Rust side kept a copy on the clipboard after every try: the
      person is told, and the toast stays long enough to read. */
  it("is said in a toast the moment the Rust side reports it", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      renderHook(() => useClipboardEvents());
      // Listening is asynchronous: give the listener a turn.
      await act(() => vi.advanceTimersByTimeAsync(20));
      expect(useUi.getState().toast).toBeNull();

      await act(() => emit(CLIPBOARD_NOT_CLEARED, null));
      await act(() => vi.advanceTimersByTimeAsync(20));
      expect(useUi.getState().toast).toBe(NOT_CLEARED);
      expect(NOT_CLEARED).toBe("Could not clear the clipboard. Copy something else over it.");
      // Past a usual toast, still there.
      await act(() => vi.advanceTimersByTimeAsync(5000));
      expect(useUi.getState().toast).toBe(NOT_CLEARED);
      await act(() => vi.advanceTimersByTimeAsync(2500));
      expect(useUi.getState().toast).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("says nothing once the window stopped listening", async () => {
    const { unmount } = renderHook(() => useClipboardEvents());
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    unmount();
    await act(() => emit(CLIPBOARD_NOT_CLEARED, null));
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(useUi.getState().toast).toBeNull();
  });
});
