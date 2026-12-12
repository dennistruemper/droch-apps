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

/**
 * What tells a session apart in its accessible name: its start time when it was
 * known, and "session 2 of 3" when several sessions share its day.
 */
export function sessionDetail(
  session: Session,
  sessions: readonly Session[],
  clock: (occurredAt: string) => string,
) {
  const day = session.startedAt.slice(0, 10);

  const sameDay = sessions
    .filter((other) => other.startedAt.slice(0, 10) === day)
    .sort((a, b) =>
      a.startedAt < b.startedAt ? -1 : a.startedAt > b.startedAt ? 1 : a.id < b.id ? -1 : 1,
    );

  const parts = [
    ...(session.timeKnown ? [clock(session.startedAt)] : []),
    ...(sameDay.length > 1
      ? [
          `session ${sameDay.findIndex((other) => other.id === session.id) + 1} of ${sameDay.length}`,
        ]
      : []),
  ];

  return parts.join(", ");
}
