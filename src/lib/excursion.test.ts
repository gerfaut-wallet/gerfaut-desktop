import { describe, expect, it } from "vitest";
import { OPENS_A_WINDOW } from "./ipc";

const files = import.meta.glob(["../../src-tauri/src/lib.rs"], {
  query: "?raw",
  import: "default",
  eager: true,
}) as Record<string, string>;
const lib = Object.values(files)[0];

/** The commands of the Rust side whose body opens a file dialog. A
    command's body runs from its `fn` to the first brace closing at the
    start of a line. */
function commandsOpeningADialog(source: string): string[] {
  const found: string[] = [];
  const command = /#\[tauri::command\][^]*?\bfn (\w+)\b([^]*?)\n\}/g;
  for (const [, name, body] of source.matchAll(command)) {
    if (/\bfile_dialog\(/.test(body)) found.push(name);
  }
  return found.sort();
}

describe("the windows Gerfaut opens itself", () => {
  it("calls every command that opens a dialog as an excursion", () => {
    // A new one left out would lock the window behind its own dialog
    // under "Immediately", and count the time spent in it as away.
    expect(commandsOpeningADialog(lib)).toEqual([...OPENS_A_WINDOW].sort());
  });
});
