import type { Projection, Session } from "../domain/index.ts";

/** Sessions listed per page in Training; "Show older sessions" adds the next page. */
export const sessionPageSize = 12;

/** Sessions with at least one set that is not voided, newest first. */
export function trainedSessions(projection: Projection): Session[] {
  return [...projection.sessions.values()]
    .filter((session) => session.setIds.some((id) => !projection.sets.get(id)?.voided))
    .sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1));
}

/** The first `pages` pages of sessions and how many older ones are not shown yet. */
export function sessionPage(sessions: readonly Session[], pages: number) {
  const shown = sessions.slice(0, Math.max(1, pages) * sessionPageSize);

  return { shown, older: sessions.length - shown.length };
}
