import * as v from "valibot";
import { describe, expect, it } from "vitest";
import {
  compareHlc,
  formatHlc,
  hlcSchema,
  maxClockAheadMs,
  maxHlcWall,
  parseHlc,
  receive,
  tick,
  type Hlc,
} from "./hlc.ts";

const device = "devicea1";

describe("hybrid logical clock", () => {
  it("stays strictly increasing when the wall clock stalls or moves backwards", () => {
    let state = { wall: 0, counter: 0 };
    const ids: Hlc[] = [];

    for (const now of [1000, 1000, 999, 500, 1001, 1001]) {
      state = tick(state, now);
      ids.push(formatHlc(state.wall, state.counter, device));
    }

    expect(ids).toEqual([...ids].sort(compareHlc));
    expect(new Set(ids).size).toBe(ids.length);
    expect(parseHlc(ids[3]!)).toEqual({ wall: 1000, counter: 3, deviceId: device });
  });

  it("moves into the next millisecond when the four-digit counter is exhausted", () => {
    const full = tick({ wall: 5000, counter: 9999 }, 5000);
    expect(full).toEqual({ wall: 5001, counter: 0 });
    expect(formatHlc(5000, 9999, device) < formatHlc(full.wall, full.counter, device)).toBe(true);
  });

  it("sorts as a string in the same order as (wall, counter, device)", () => {
    const ids = [
      formatHlc(1_700_000_000_000, 2, "bbbbbbbb"),
      formatHlc(999, 9999, "zzzzzzzz"),
      formatHlc(1_700_000_000_000, 2, "aaaaaaaa"),
      formatHlc(1_700_000_000_000, 10, "aaaaaaaa"),
    ];

    expect([...ids].sort(compareHlc).map((id) => parseHlc(id))).toEqual([
      { wall: 999, counter: 9999, deviceId: "zzzzzzzz" },
      { wall: 1_700_000_000_000, counter: 2, deviceId: "aaaaaaaa" },
      { wall: 1_700_000_000_000, counter: 2, deviceId: "bbbbbbbb" },
      { wall: 1_700_000_000_000, counter: 10, deviceId: "aaaaaaaa" },
    ]);
  });

  it("orders local events after received ones even when this device's clock is behind", () => {
    const remote = formatHlc(9000, 7, "remote01");
    const merged = receive({ wall: 1000, counter: 3 }, remote, 1000);
    const next = tick(merged, 1000);
    expect(formatHlc(next.wall, next.counter, device) > remote).toBe(true);
    expect(receive(merged, formatHlc(10, 0, "remote01"), 1000)).toBe(merged);
    expect(receive(merged, "garbage:x:y", 1000)).toBe(merged);
  });

  it("ignores a remote clock more than a day ahead, so it cannot drag this device forward", () => {
    const now = 1_800_000_000_000;
    const state = { wall: now, counter: 0 };
    const dayAhead = now + maxClockAheadMs;

    expect(receive(state, formatHlc(dayAhead, 1, "remote01"), now)).toEqual({
      wall: dayAhead,
      counter: 1,
    });
    expect(receive(state, formatHlc(dayAhead + 1, 0, "remote01"), now)).toBe(state);
  });

  it("refuses HLC wall times beyond 2100, far below the 13-digit ceiling", () => {
    expect(v.safeParse(hlcSchema, formatHlc(maxHlcWall, 0, device)).success).toBe(true);
    expect(v.safeParse(hlcSchema, formatHlc(maxHlcWall + 1, 0, device)).success).toBe(false);
    expect(v.safeParse(hlcSchema, "9999999999999:9999:device01").success).toBe(false);
  });

  it("rejects malformed identifiers", () => {
    for (const id of ["1:0001:device01", "0000000001000:1:device01", "0000000001000:0001:UPPER123"])
      expect(parseHlc(id)).toBeNull();
  });
});
