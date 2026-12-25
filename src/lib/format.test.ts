import { describe, expect, it } from "vitest";
import {
  durationWords,
  formatBlocks,
  formatBtc,
  formatBtcSigned,
  formatCurrency,
  formatDate,
  formatFiat,
  formatDuration,
  formatLocktime,
  formatSats,
  formatTimestamp,
  groupThousands,
  locktimeIsTime,
  maskFigures,
  relativeTime,
  sumSats,
  truncateMiddle,
} from "./format";

describe("formatDate", () => {
  it("names the day in the voice of the timestamps, without a time", () => {
    // A local date, not a UTC one: UTC noon is already the next day in
    // UTC+13 and UTC+14, and what is under test is the wording.
    const at = new Date(2030, 2, 7, 12, 0).getTime() / 1000;
    expect(formatDate(at)).toBe("Mar 07, 2030");
  });
});

describe("formatDuration", () => {
  const DAY = 86_400;

  it("rounds to the unit a person would say", () => {
    expect(formatDuration(1_432 * 600)).toBe("about 10 days");
    expect(formatDuration(3 * 3_600)).toBe("about 3 hours");
    expect(formatDuration(52_560 * 600)).toBe("about 1 year");
    expect(formatDuration(425 * DAY)).toBe("about 1 year 2 months");
  });

  it("floors minutes and says so under a minute", () => {
    expect(formatDuration(5 * 60 + 59)).toBe("about 5 minutes");
    expect(formatDuration(59)).toBe("under a minute");
    expect(durationWords(59)).toBe("under a minute");
  });

  it("never shows a third unit or a rounded-up twelfth month", () => {
    expect(durationWords(2 * 365 * DAY + 3 * 30 * DAY + 5 * 3_600)).toBe("2 years 3 months");
    expect(durationWords(365 * DAY + 360 * DAY)).toBe("2 years");
    expect(durationWords(23.6 * 3_600)).toBe("1 day");
    expect(durationWords(364.6 * DAY)).toBe("1 year");
  });

  it("keeps the singular", () => {
    expect(durationWords(60)).toBe("1 minute");
    expect(durationWords(3_600)).toBe("1 hour");
    expect(durationWords(DAY)).toBe("1 day");
    expect(durationWords(142 * DAY)).toBe("142 days");
  });
});

describe("formatBlocks", () => {
  it("counts blocks with the app's own thousands separator", () => {
    expect(formatBlocks(1)).toBe("1 block");
    expect(formatBlocks(144)).toBe("144 blocks");
    expect(formatBlocks(1_432)).toBe(`${groupThousands("1432")} blocks`);
    expect(formatBlocks(52_560)).toMatch(/^52.560 blocks$/);
  });
});

describe("formatTimestamp", () => {
  // Local dates, not UTC ones: a UTC moment falls on another day in the
  // zones far from it, and what is under test is the wording.
  it("prints one language, whatever the host speaks", () => {
    const at = new Date(2026, 7, 28, 18, 56).getTime() / 1000;
    expect(formatTimestamp(at)).toBe("Aug 28, 2026, 18:56");
  });

  it("keeps a 24-hour clock and pads the day", () => {
    const at = new Date(2026, 0, 5, 9, 5).getTime() / 1000;
    expect(formatTimestamp(at)).toBe("Jan 05, 2026, 09:05");
  });
});

describe("formatBtc", () => {
  it("keeps all 8 decimals", () => {
    expect(formatBtc(0)).toBe("0.00000000");
    expect(formatBtc(1)).toBe("0.00000001");
    expect(formatBtc(123_456)).toBe("0.00123456");
    expect(formatBtc(100_000_000)).toBe("1.00000000");
  });

  it("groups whole bitcoins", () => {
    expect(formatBtc(2_100_000_000_000_000)).toBe("21 000 000.00000000");
  });

  it("signs explicitly", () => {
    expect(formatBtcSigned(123_456)).toBe("+0.00123456");
    expect(formatBtcSigned(-123_456)).toBe("-0.00123456");
  });
});

describe("formatSats", () => {
  it("groups thousands with a no-break space", () => {
    expect(formatSats(1_234_567)).toBe("1 234 567 sats");
    expect(formatSats(-500)).toBe("-500 sats");
  });
});

describe("maskFigures", () => {
  it.each([
    [
      "node2.example:50002 refused the transaction: min relay fee not met, 0 < 11",
      "node2.example:50002 refused the transaction: min relay fee not met, ••••• < •••••",
    ],
    [
      "bad-txns-in-belowout, value in (0.0001) < value out (0.0002)",
      "bad-txns-in-belowout, value in (•••••) < value out (•••••)",
    ],
    ["non-BIP68-final", "non-BIP68-final"],
    [
      "rejecting replacement 0a1b2c3d4e; new feerate 0.00001000 BTC/kvB <= old feerate 0.00002000 BTC/kvB",
      "rejecting replacement 0a1b2c3d4e; new feerate ••••• BTC/kvB <= old feerate ••••• BTC/kvB",
    ],
    [
      "node2.example:50002 refused the transaction: no answer within 20 s",
      "node2.example:50002 refused the transaction: no answer within 20 s",
    ],
    [
      "mempool.space refused the transaction: HTTP 503: service unavailable, fee 1000",
      "mempool.space refused the transaction: HTTP 503: service unavailable, fee •••••",
    ],
    [
      "node2.example:50002 refused the transaction: Connection refused (os error 111)",
      "node2.example:50002 refused the transaction: Connection refused (os error 111)",
    ],
    [
      "node2.example:50002 gave no verdict on the transaction: timed out after 20 s",
      "node2.example:50002 gave no verdict on the transaction: timed out after 20 s",
    ],
    [
      "node2.example gave no verdict on the transaction: node2.example: timed out after 20 s; node3.example: min relay fee not met, 0 < 11",
      "node2.example gave no verdict on the transaction: node2.example: timed out after 20 s; node3.example: min relay fee not met, ••••• < •••••",
    ],
    [
      "node2.example:50002 did not take the transaction: HTTP 429: rate limited",
      "node2.example:50002 did not take the transaction: HTTP 429: rate limited",
    ],
  ])("hides what %s tells of an amount", (refusal, masked) => {
    expect(maskFigures(refusal)).toBe(masked);
  });
});

describe("groupThousands", () => {
  it("leaves short numbers alone", () => {
    expect(groupThousands("999")).toBe("999");
  });
});

describe("truncateMiddle", () => {
  it("keeps both ends", () => {
    expect(truncateMiddle("bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4")).toBe(
      "bc1qw5…f3t4",
    );
  });
  it("never lengthens", () => {
    expect(truncateMiddle("short")).toBe("short");
  });
  // The cut costs one character, so a value one longer than its two
  // ends together loses nothing by being shown whole.
  it("keeps whole a value that the cut would not shorten", () => {
    expect(truncateMiddle("abcdefXghij", 6, 4)).toBe("abcdefXghij");
  });
  it("cuts the next one with a single ellipsis character", () => {
    expect(truncateMiddle("abcdefXYghij", 6, 4)).toBe("abcdef…ghij");
  });
});

describe("formatLocktime", () => {
  it("says none when nothing locks the transaction", () => {
    expect(formatLocktime(0)).toBe("none");
  });

  it("reads a small value as the block height it is", () => {
    expect(formatLocktime(840_000)).toBe(`block ${groupThousands("840000")}`);
    expect(formatLocktime(840_000)).toMatch(/^block 840.000$/);
    expect(formatLocktime(499_999_999)).toMatch(/^block 499.999.999$/);
  });

  it("reads a large value as the moment it is, never as a block", () => {
    // 1735689600 is 2025-01-01T00:00:00Z: printed raw it would read as
    // a block height a thousand centuries out of reach.
    expect(formatLocktime(1_735_689_600)).toBe(formatTimestamp(1_735_689_600));
    expect(formatLocktime(1_735_689_600)).not.toMatch(/block/);
  });

  it("names which side of the threshold a value falls on", () => {
    expect(locktimeIsTime(499_999_999)).toBe(false);
    expect(locktimeIsTime(500_000_000)).toBe(true);
  });
});

describe("sumSats", () => {
  it("adds what is known", () => {
    expect(sumSats([1, 2, 3])).toBe(6);
    expect(sumSats([])).toBe(0);
  });

  it("refuses a total one unknown value would make wrong", () => {
    expect(sumSats([1, null, 3])).toBeNull();
  });
});

describe("relativeTime", () => {
  const now = 1_755_000_000_000;
  it("reads naturally", () => {
    expect(relativeTime(now / 1000 - 10, now)).toBe("just now");
    expect(relativeTime(now / 1000 - 120, now)).toBe("2 min ago");
    expect(relativeTime(now / 1000 - 7200, now)).toBe("2 h ago");
    expect(relativeTime(now / 1000 - 172_800, now)).toBe("2 d ago");
  });
});

/** Every number on screen groups its thousands the same way, with a
    no-break space: a fiat value too, beside amounts in sats. */
describe("fiat values", () => {
  const NBSP = " ";

  it("group their thousands with no-break spaces, not commas", () => {
    expect(formatCurrency(74_074.07, "eur")).toBe(`€74${NBSP}074.07`);
    expect(formatCurrency(1_234_567.5, "usd")).toBe(`$1${NBSP}234${NBSP}567.50`);
    expect(formatCurrency(61_250, "eur", { maximumFractionDigits: 0 })).toBe(`€61${NBSP}250`);
    expect(formatFiat(123_456_789, 60_000, "eur", "mainnet")).toBe(`€74${NBSP}074.07`);
    expect(formatFiat(123_456_789, 60_000, "eur", "mainnet")).not.toContain(",");
  });

  it("keep each currency's own precision, and small sums readable", () => {
    expect(formatCurrency(1_500_000, "jpy")).toBe(`¥1${NBSP}500${NBSP}000`);
    expect(formatFiat(1_000, 60_000, "eur", "mainnet")).toBe("€0.60");
    expect(formatFiat(20, 60_000, "eur", "mainnet")).toBe("€0.012");
    expect(formatFiat(-150_000, 60_000, "eur", "mainnet")).toBe("-€90.00");
  });

  /** A test coin is worth nothing: whatever the amount and the rate,
      its value is zero in the chosen currency, written the way that
      currency writes any other sum. */
  it("are zero on a test network, in the chosen currency", () => {
    for (const network of ["signet", "testnet4", "regtest"] as const) {
      expect(formatFiat(123_456_789, 60_000, "eur", network)).toBe("€0.00");
      expect(formatFiat(123_456_789, 60_000, "usd", network)).toBe("$0.00");
      expect(formatFiat(123_456_789, 9_000_000, "jpy", network)).toBe("¥0");
    }
    expect(formatFiat(123_456_789, 60_000, "eur", "mainnet")).not.toBe("€0.00");
  });

  it("are a plain zero for a payment out on a test network, with no sign", () => {
    expect(formatFiat(-150_000, 60_000, "eur", "signet")).toBe("€0.00");
    expect(formatFiat(0, 60_000, "eur", "mainnet")).toBe("€0.00");
  });
});
