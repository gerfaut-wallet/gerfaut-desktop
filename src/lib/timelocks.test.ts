import { describe, expect, it } from "vitest";
import { coreCase } from "../test/core";
import { formatDate, timeLeftWords } from "./format";
import type { MutedUntil, TimelockAlert, TimelockAlerts, WalletTimelockAlerts } from "./ipc";
import {
  DEFAULT_TIMELOCK_ALERTS,
  FOLLOWS_THE_SETTINGS,
  THRESHOLD_MAX,
  alertWords,
  alertsSummary,
  markWords,
  mutedWords,
  noteWords,
  parseThreshold,
  remindersOffered,
  thresholdIn,
  timelockAlertsOf,
} from "./timelocks";

const DAY = 86_400;
const CLOSING = coreCase<TimelockAlert>("TimelockAlert", "closing");
const OPEN = coreCase<TimelockAlert>("TimelockAlert", "open");
const STALE = coreCase<TimelockAlert>("TimelockAlert", "stale");

const closingIn = (seconds: number | null): TimelockAlert => ({
  ...CLOSING,
  standing: {
    kind: "closing",
    until: { remaining_blocks: null, remaining_seconds: seconds, unlocks_at_unix: null },
  },
});

describe("the defaults", () => {
  it("are the core's: everything off, thirty days", () => {
    expect(DEFAULT_TIMELOCK_ALERTS).toEqual(coreCase<TimelockAlerts>("TimelockAlerts", "default"));
    expect(FOLLOWS_THE_SETTINGS).toEqual(
      coreCase<WalletTimelockAlerts>("WalletTimelockAlerts", "default"),
    );
  });

  it("stand in for settings that carry no alerts", () => {
    expect(timelockAlertsOf({})).toBe(DEFAULT_TIMELOCK_ALERTS);
    const chosen = coreCase<TimelockAlerts>("TimelockAlerts", "chosen");
    expect(timelockAlertsOf({ timelock_alerts: chosen })).toBe(chosen);
  });
});

describe("the time left", () => {
  // The rounding of `in_words` in the core's notices, whose tests hold
  // the same figures.
  it("rounds days and hours, floors minutes, and never leaves days for years", () => {
    expect(timeLeftWords(59)).toBe("under a minute");
    expect(timeLeftWords(119)).toBe("1 minute");
    expect(timeLeftWords(5_400)).toBe("2 hours");
    expect(timeLeftWords(DAY - 60)).toBe("1 day");
    expect(timeLeftWords(1.49 * DAY)).toBe("1 day");
    expect(timeLeftWords(1.5 * DAY)).toBe("2 days");
    expect(timeLeftWords(365 * DAY)).toBe("365 days");
    expect(timeLeftWords(700 * DAY)).toBe("700 days");
  });
});

describe("an alert in words", () => {
  it("says a path on its way", () => {
    expect(markWords(CLOSING)).toBe("≈ 12 days");
    expect(alertWords(CLOSING)).toBe("Recovery opens in about 12 days");
    expect(noteWords(CLOSING)).toBe("Recovery opens in about 12 days for 1 of 2 coins.");
  });

  it("says an open one", () => {
    expect(markWords(OPEN)).toBe("Open");
    expect(alertWords(OPEN)).toBe("Recovery is open");
    // True of every coin: there is nothing to count.
    expect(noteWords(OPEN)).toBe("Recovery is open.");
    expect(noteWords({ ...OPEN, of: 2 })).toBe("Recovery is open for 1 of 2 coins.");
  });

  it("dates one read from an old sync", () => {
    const day = formatDate(STALE.as_of);
    expect(alertWords(STALE)).toBe(`Recovery opens in about 12 days, last synced ${day}`);
    expect(noteWords(STALE)).toBe(
      `Recovery opens in about 12 days for 1 of 2 coins, last synced ${day}.`,
    );
    expect(alertWords({ ...OPEN, stale: true })).toBe(
      `Recovery is open, last synced ${formatDate(OPEN.as_of)}`,
    );
  });

  it("puts no second estimate on the last minute", () => {
    for (const alert of [closingIn(20), closingIn(null)]) {
      expect(markWords(alert)).toBe("Under a minute");
      expect(alertWords(alert)).toBe("Recovery opens in under a minute");
    }
  });

  it("says what brings a muted one back", () => {
    const until = (name: string) => mutedWords(coreCase<MutedUntil>("MutedUntil", name));
    expect(until("reminder")).toBe("Muted until the reminder 7 days before it opens.");
    expect(mutedWords({ kind: "reminder", days: 1 })).toBe(
      "Muted until the reminder 1 day before it opens.",
    );
    expect(until("opening")).toBe("Muted until the path opens.");
    expect(until("another_coin")).toBe("Muted until another coin gets near.");
  });
});

describe("the threshold", () => {
  it("takes one day to two years, in either unit", () => {
    expect(THRESHOLD_MAX).toEqual({ days: 730, blocks: 105_120 });
    expect(parseThreshold("1", "days")).toEqual({ unit: "days", value: 1 });
    expect(parseThreshold("730", "days")).toEqual({ unit: "days", value: 730 });
    expect(parseThreshold("105120", "blocks")).toEqual({ unit: "blocks", value: 105_120 });
    for (const [text, unit] of [
      ["0", "days"],
      ["731", "days"],
      ["", "days"],
      ["0", "blocks"],
      ["105121", "blocks"],
    ] as const) {
      expect(parseThreshold(text, unit), `${text} ${unit}`).toBeNull();
    }
  });

  it("means the same in the other unit, and stays within bounds", () => {
    expect(thresholdIn({ unit: "days", value: 30 }, "blocks")).toEqual({ unit: "blocks", value: 4_320 });
    expect(thresholdIn({ unit: "blocks", value: 1_008 }, "days")).toEqual({ unit: "days", value: 7 });
    expect(thresholdIn({ unit: "blocks", value: 10 }, "days")).toEqual({ unit: "days", value: 1 });
    expect(thresholdIn({ unit: "days", value: 730 }, "blocks").value).toBe(THRESHOLD_MAX.blocks);
  });
});

describe("the reminders offered", () => {
  const under = (threshold: TimelockAlerts["threshold"], reminders: number[] = []) =>
    remindersOffered({ ...DEFAULT_TIMELOCK_ALERTS, threshold, reminders });

  it("reach as far as the furthest threshold a wallet uses", () => {
    const beside = (...own: WalletTimelockAlerts[]) =>
      remindersOffered(
        DEFAULT_TIMELOCK_ALERTS,
        own.map((timelock_alerts) => ({ timelock_alerts })),
      );
    expect(beside({ enabled: true, threshold: { unit: "days", value: 120 } })).toEqual([
      90, 30, 14, 7, 3, 1,
    ]);
    expect(beside({ enabled: true, threshold: { unit: "blocks", value: 60 * 144 } })).toEqual([
      30, 14, 7, 3, 1,
    ]);
    // Nearer than the settings', its own changes nothing, and neither
    // does one of a wallet that is off or follows the settings.
    for (const own of [
      { enabled: true, threshold: { unit: "days", value: 5 } },
      { enabled: false, threshold: { unit: "days", value: 120 } },
      FOLLOWS_THE_SETTINGS,
    ] satisfies WalletTimelockAlerts[]) {
      expect(beside(own)).toEqual([14, 7, 3, 1]);
    }
  });

  it("are the ones under the threshold, furthest first", () => {
    expect(under({ unit: "days", value: 30 })).toEqual([14, 7, 3, 1]);
    expect(under({ unit: "days", value: 120 })).toEqual([90, 30, 14, 7, 3, 1]);
    expect(under({ unit: "blocks", value: 1_009 })).toEqual([7, 3, 1]);
    expect(under({ unit: "blocks", value: 1_008 })).toEqual([3, 1]);
    expect(under({ unit: "days", value: 1 })).toEqual([]);
  });

  it("include any other already set", () => {
    expect(under({ unit: "days", value: 30 }, [45, 10, 7])).toEqual([14, 10, 7, 3, 1]);
  });
});

describe("the alerts of a backup in a line", () => {
  it("say what near means, then what is on", () => {
    expect(alertsSummary(coreCase<TimelockAlerts>("TimelockAlerts", "chosen"))).toBe(
      "under 60 days · recovery only · marked in the wallet list · moved to the top · reminders at 30, 7, and 1 days",
    );
    expect(
      alertsSummary({ ...DEFAULT_TIMELOCK_ALERTS, threshold: { unit: "blocks", value: 1_008 } }),
    ).toBe("under 1\u00A0008 blocks · all paths");
    expect(alertsSummary({ ...DEFAULT_TIMELOCK_ALERTS, reminders: [3] })).toBe(
      "under 30 days · all paths · a reminder at 3 days",
    );
  });
});
