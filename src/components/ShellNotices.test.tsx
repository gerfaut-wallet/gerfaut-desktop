import { mockIPC } from "@tauri-apps/api/mocks";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it } from "vitest";
import { useBroadcastPage } from "../state/broadcastPage";
import { useUi } from "../state/store";
import { PREFERENCES } from "../test/fixtures";
import { ShellNotices } from "./ShellNotices";

const UNSAVED = "Amounts are hidden until Gerfaut closes.";

beforeEach(() => {
  useUi.setState({ masked: false, maskUnsaved: false, view: "home" });
  useBroadcastPage.setState(useBroadcastPage.getInitialState());
});

/** A vault that answers each write as the test decides. */
function vault() {
  const answers: { masked: unknown; take: () => void; refuse: () => void }[] = [];
  mockIPC((cmd, payload) => {
    if (cmd !== "set_preferences") return undefined;
    const { change } = payload as { change: { masked?: boolean } };
    return new Promise((resolve, reject) =>
      answers.push({
        masked: change.masked,
        take: () => resolve({ ...PREFERENCES, ...change }),
        refuse: () => reject({ kind: "vault", message: "vault: disk full" }),
      }),
    );
  });
  return answers;
}

describe("amounts hidden that the vault would not keep hidden", () => {
  it("says so, and Try again writes the choice", async () => {
    const answers = vault();
    render(<ShellNotices activeNetwork="signet" />);

    act(() => useUi.getState().toggleMasked());
    await waitFor(() => expect(answers).toHaveLength(1));
    expect(screen.queryByText(UNSAVED)).not.toBeInTheDocument();
    act(() => answers[0].refuse());
    expect(await screen.findByRole("alert")).toHaveTextContent(UNSAVED);
    expect(useUi.getState().masked).toBe(true);

    await userEvent.setup().click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(answers).toHaveLength(2));
    expect(answers[1].masked).toBe(true);
    act(() => answers[1].take());
    await waitFor(() => expect(screen.queryByText(UNSAVED)).not.toBeInTheDocument());
    expect(useUi.getState().masked).toBe(true);
  });

  it("goes with the amounts shown again, and a refusal of that says nothing", async () => {
    const answers = vault();
    render(<ShellNotices activeNetwork="signet" />);
    act(() => useUi.getState().toggleMasked());
    await waitFor(() => expect(answers).toHaveLength(1));
    act(() => answers[0].refuse());
    await screen.findByText(UNSAVED);

    act(() => useUi.getState().toggleMasked());
    expect(screen.queryByText(UNSAVED)).not.toBeInTheDocument();
    await waitFor(() => expect(answers).toHaveLength(2));
    act(() => answers[1].refuse());
    await act(async () => {});
    expect(useUi.getState().maskUnsaved).toBe(false);
  });

  it("follows the last choice only, whatever an older write answers", async () => {
    const answers = vault();
    render(<ShellNotices activeNetwork="signet" />);
    act(() => useUi.getState().toggleMasked());
    act(() => useUi.getState().toggleMasked());
    act(() => useUi.getState().toggleMasked());
    await waitFor(() => expect(answers).toHaveLength(1));
    act(() => answers[0].refuse());
    await waitFor(() => expect(answers).toHaveLength(2));
    expect(screen.queryByText(UNSAVED)).not.toBeInTheDocument();
    act(() => answers[1].take());
    await waitFor(() => expect(answers).toHaveLength(3));
    act(() => answers[2].take());
    await act(async () => {});
    expect(screen.queryByText(UNSAVED)).not.toBeInTheDocument();
  });
});
