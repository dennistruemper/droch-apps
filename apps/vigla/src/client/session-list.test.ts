import { describe, expect, it } from "vitest";
import type { Session } from "../domain/index.ts";
import { sessionDetail, sessionPage, sessionPageSize } from "./session-list.ts";

const sessions = Array.from({ length: 30 }, (_, index): Session => ({
  id: `s${index}`,
  startedAt: `2026-11-${String(30 - index).padStart(2, "0")}T18:00:00+01:00`,
  timeKnown: true,
  finishedAt: null,
  notes: null,
  focusTrackIds: [],
  setIds: [],
}));

describe("session paging", () => {
  it("reaches every session, older pages after the newest", () => {
    expect(sessionPage(sessions, 1)).toMatchObject({ older: 30 - sessionPageSize });
    expect(sessionPage(sessions, 1).shown.at(-1)?.id).toBe(`s${sessionPageSize - 1}`);
    expect(sessionPage(sessions, 2).older).toBe(30 - 2 * sessionPageSize);

    const last = sessionPage(sessions, 3);
    expect(last).toMatchObject({ older: 0 });
    expect(last.shown.map((session) => session.id)).toEqual(sessions.map((session) => session.id));
  });
});

describe("session names", () => {
  const clock = (occurredAt: string) => occurredAt.slice(11, 16);

  it("tells sessions of one day apart without inventing a start time", () => {
    const day = (id: string, time: string, timeKnown: boolean): Session => ({
      ...sessions[0]!,
      id,
      startedAt: `2026-12-07T${time}:00+01:00`,
      timeKnown,
    });

    const backfilled = [day("a", "12:00", false), day("b", "12:00", false)];
    const names = backfilled.map((session) => sessionDetail(session, backfilled, clock));

    expect(names).toEqual(["session 1 of 2", "session 2 of 2"]);
    expect(names.join()).not.toContain("12:00");
    expect(sessionDetail(day("c", "07:30", true), [day("c", "07:30", true)], clock)).toBe("07:30");
  });
});
