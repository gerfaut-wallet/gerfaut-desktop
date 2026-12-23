import { describe, expect, it } from "vitest";
import type { TxSummary } from "./ipc";
import { calendarOf, ledgerOf, spreadOf } from "./ledger";

function tx(net_sats: number, minedAt: Date | null): TxSummary {
  return {
    txid: String(Math.abs(net_sats)).padStart(64, "a"),
    net_sats,
    fee_sats: 141,
    status: minedAt
      ? { state: "confirmed", height: 200_000, timestamp: minedAt.getTime() / 1000 }
      : { state: "pending" },
    confirmations: minedAt ? 10 : 0,
  };
}

describe("ledgerOf", () => {
  it("opens each month on its first row, with the days that moved", () => {
    const rows = ledgerOf([
      tx(1_000, new Date(2030, 2, 17, 12)),
      tx(-400, new Date(2030, 2, 17, 9)),
      tx(-300, new Date(2030, 2, 2)),
      tx(9_000, new Date(2030, 1, 28)),
      tx(5_000, null),
    ]);
    // What waits comes first and has no month.
    expect(rows.map((row) => row.month?.label ?? null)).toEqual([
      null,
      "March 2030",
      null,
      null,
      "February 2030",
    ]);
    expect(rows[1].month).toMatchObject({
      days: 31,
      marks: [
        { day: 2, received: false, sent: true },
        { day: 17, received: true, sent: true },
      ],
    });
    expect(rows[4].month).toMatchObject({
      days: 28,
      marks: [{ day: 28, received: true, sent: false }],
    });
  });

  it("has no landmark for a history that holds in one month", () => {
    const rows = ledgerOf([tx(1_000, new Date(2030, 2, 17)), tx(2_000, new Date(2030, 2, 2))]);
    expect(rows.every((row) => row.month === null)).toBe(true);
  });
});

describe("calendarOf", () => {
  const utc = (year: number, month: number, day: number) => Date.UTC(year, month - 1, day) / 1000;
  /** The notches as days, each with the name it carries. */
  const read = (start: number, end: number) =>
    calendarOf(start, end).map(({ at, name }) => [
      new Date(Math.round(start + at * (end - start)) * 1000).toISOString().slice(0, 10),
      name,
    ]);

  it("counts a few weeks in days, and names the months that open", () => {
    const notches = read(utc(2030, 1, 30), utc(2030, 3, 2));
    expect(notches).toHaveLength(2 + 28 + 2);
    expect(notches.filter(([, name]) => name)).toEqual([
      ["2030-02-01", "Feb"],
      ["2030-03-01", "Mar"],
    ]);
  });

  it("takes every fifth day over a year", () => {
    const notches = read(utc(2030, 1, 1), utc(2030, 8, 1));
    expect(notches.slice(0, 7)).toEqual([
      ["2030-01-01", "Jan"],
      ["2030-01-06", null],
      ["2030-01-11", null],
      ["2030-01-16", null],
      ["2030-01-21", null],
      ["2030-01-26", null],
      ["2030-02-01", "Feb"],
    ]);
  });

  it("counts years past that, by the month then by the quarter", () => {
    expect(read(utc(2029, 11, 15), utc(2032, 1, 2)).slice(0, 3)).toEqual([
      ["2029-12-01", null],
      ["2030-01-01", "2030"],
      ["2030-02-01", null],
    ]);
    expect(read(utc(2020, 2, 1), utc(2032, 1, 2)).slice(0, 4)).toEqual([
      ["2020-04-01", null],
      ["2020-07-01", null],
      ["2020-10-01", null],
      ["2021-01-01", "2021"],
    ]);
  });
});

describe("spreadOf", () => {
  const first = tx(5_000, new Date(2030, 0, 1));
  const middle = tx(-400, new Date(2030, 0, 11));
  const last = tx(1_000, new Date(2030, 0, 21));

  it("places each transaction on the way from the first to the last", () => {
    const spread = spreadOf([last, middle, first, tx(9, null)], (other) => other !== middle);
    expect(spread).toEqual({
      start: new Date(2030, 0, 1).getTime() / 1000,
      end: new Date(2030, 0, 21).getTime() / 1000,
      marks: [
        { at: 0, received: "kept", sent: null },
        { at: 0.5, received: null, sent: "left" },
        { at: 1, received: "kept", sent: null },
      ],
    });
  });

  it("keeps a mark two transactions share as soon as one of them is kept", () => {
    const twin = tx(700, new Date(2030, 0, 21));
    const spread = spreadOf([twin, last, first], (other) => other === last);
    expect(spread?.marks.at(-1)).toEqual({ at: 1, received: "kept", sent: null });
  });

  it("is nothing without a length: no date, or a single moment", () => {
    expect(spreadOf([tx(9, null)], () => true)).toBeNull();
    expect(spreadOf([first], () => true)).toBeNull();
  });
});
