import { describe, expect, it } from "vitest";
import type { Session } from "../domain/index.ts";
import { sessionPage, sessionPageSize } from "./session-list.ts";

const sessions = Array.from({ length: 30 }, (_, index): Session => ({
  id: `s${index}`,
  startedAt: `2026-11-${String(30 - index).padStart(2, "0")}T18:00:00+01:00`,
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
