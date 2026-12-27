import * as v from "valibot";
import { createHash, randomBytes } from "node:crypto";
import { and, asc, count, desc, eq, gt, inArray } from "drizzle-orm";
import type { connectDatabase } from "@repo/shared/database";
import {
  canonicalJson,
  envelopeSchema,
  maxClockAheadMs,
  parseHlc,
  readPayload,
  upcast,
  type Envelope,
} from "../domain/index.ts";
import {
  storedEventSchema,
  syncLimits,
  type RejectionReason,
  type StoredEvent,
} from "../contracts/index.ts";
import { events, serverLog, weeklyMails } from "./schema.ts";

type Database = ReturnType<typeof connectDatabase>["db"];

function eventDigest(event: Envelope) {
  return createHash("sha256").update(canonicalJson(event)).digest("hex");
}

/** A stored row that no longer parses, for the route's log line. */
export type UnreadableRow = { serverSeq: number; type: string; version: number };

/**
 * A stored row as it goes out in a sync response, or null when it no longer parses
 * (for example after a schema bound tightened). The caller skips and reports such a
 * row, so one unreadable event cannot fail every sync of its user.
 */
function storedEvent(row: typeof events.$inferSelect): StoredEvent | null {
  let payload: unknown;

  try {
    payload = JSON.parse(row.payload);
  } catch {
    payload = undefined;
  }

  const parsed = v.safeParse(storedEventSchema, {
    event: {
      id: row.id,
      type: row.type,
      version: row.version,
      actorId: row.actorId,
      occurredAt: row.occurredAt,
      payload,
    },
    serverSeq: row.serverSeq,
  });

  return parsed.success && payload !== undefined ? parsed.output : null;
}

const unreadableRow = (row: typeof events.$inferSelect): UnreadableRow => ({
  serverSeq: row.serverSeq,
  type: row.type,
  version: row.version,
});

export type PushOutcome = {
  acknowledged: { id: string; serverSeq: number }[];
  rejected: { id: string; reason: RejectionReason }[];
  conflicts: StoredEvent[];
  /** Events accepted with a wall clock far from the server time. */
  skewed: number;
  /** Stored conflict winners that no longer parse and were left out. */
  unreadable: UnreadableRow[];
};

export type WeeklyMailSetting = {
  userId: string;
  enabled: boolean;
  /** When the server received the choice. */
  receivedAt: number;
  request: { id: string; receivedAt: number } | null;
};

const skewLimit = 10 * 60 * 1000;

/** A new log identity in the migration's format: 32 lowercase hex characters. */
function randomLogId() {
  return randomBytes(16).toString("hex");
}

export function createEventStore(
  db: Database,
  options: { now?: () => number; newLogId?: () => string } = {},
) {
  const now = options.now ?? Date.now;
  const newLogId = options.newLogId ?? randomLogId;
  const readLogId = () => db.select({ logId: serverLog.logId }).from(serverLog).get()?.logId;

  return {
    /**
     * Validate and store pushed events in one transaction. Retries are idempotent.
     * Events more than a day ahead of server time wait as `clock-ahead`, and new events
     * beyond the per-user limit wait as `quota`; both stay pending on the device.
     */
    push(
      userId: string,
      pushed: readonly unknown[],
      recoverConflicts = false,
      limit: number = syncLimits.eventsPerUser,
    ): PushOutcome {
      const outcome: PushOutcome = {
        acknowledged: [],
        rejected: [],
        conflicts: [],
        skewed: 0,
        unreadable: [],
      };

      db.transaction((tx) => {
        let stored = pushed.length
          ? (tx.select({ total: count() }).from(events).where(eq(events.actorId, userId)).get()
              ?.total ?? 0)
          : 0;

        for (const raw of pushed) {
          const rawId =
            raw && typeof raw === "object" && "id" in raw && typeof raw.id === "string"
              ? raw.id.slice(0, 80)
              : "";

          if (Buffer.byteLength(JSON.stringify(raw ?? null)) > syncLimits.eventBytes) {
            outcome.rejected.push({ id: rawId, reason: "too-large" });
            continue;
          }

          const envelope = v.safeParse(envelopeSchema, raw);

          if (!envelope.success) {
            outcome.rejected.push({ id: rawId, reason: "invalid" });
            continue;
          }

          const event = envelope.output;

          if (event.actorId !== userId) {
            outcome.rejected.push({ id: event.id, reason: "actor-mismatch" });
            continue;
          }

          const payload = readPayload(event.type, event.version, event.payload);

          if (!payload.ok) {
            outcome.rejected.push({ id: event.id, reason: payload.reason });
            continue;
          }

          const digest = eventDigest(event);

          const existing = tx.select().from(events).where(eq(events.id, event.id)).get();

          if (existing) {
            if (existing.digest === digest)
              outcome.acknowledged.push({ id: event.id, serverSeq: existing.serverSeq });
            else {
              outcome.rejected.push({ id: event.id, reason: "id-conflict" });

              if (recoverConflicts && existing.actorId === userId) {
                const accepted = storedEvent(existing);

                if (accepted) outcome.conflicts.push(accepted);
                else outcome.unreadable.push(unreadableRow(existing));
              }
            }

            continue;
          }

          const receivedAt = now();
          const wall = parseHlc(event.id)?.wall ?? receivedAt;

          // A wrong clock far ahead would win every last-edit-wins merge and drag
          // every device's HLC forward; the event waits until that time is reached.
          if (wall > receivedAt + maxClockAheadMs) {
            outcome.rejected.push({ id: event.id, reason: "clock-ahead" });
            continue;
          }

          if (stored >= limit) {
            outcome.rejected.push({ id: event.id, reason: "quota" });
            continue;
          }

          if (Math.abs(wall - receivedAt) > skewLimit) outcome.skewed++;

          const inserted = tx
            .insert(events)
            .values({
              id: event.id,
              actorId: event.actorId,
              type: event.type,
              version: event.version,
              occurredAt: event.occurredAt,
              payload: JSON.stringify(event.payload),
              digest,
              receivedAt,
            })
            .returning({ serverSeq: events.serverSeq })
            .get();

          outcome.acknowledged.push({ id: event.id, serverSeq: inserted.serverSeq });
          stored++;
        }
      });

      return outcome;
    },
    /**
     * Whether the user's event at `cursor` is the one the device names. A file
     * restored from an older copy lacks it or numbers another event there, and the
     * device must then push and pull everything again.
     */
    knowsCursor(userId: string, cursor: number, cursorId: string) {
      const row = db
        .select({ id: events.id, actorId: events.actorId })
        .from(events)
        .where(eq(events.serverSeq, cursor))
        .get();

      return row?.id === cursorId && row.actorId === userId;
    },
    /**
     * Everything this user stored after the cursor, in server order. Rows that no
     * longer parse are left out and listed in `unreadable`.
     */
    pull(userId: string, cursor: number, limit: number = syncLimits.pullEvents) {
      const rows = db
        .select()
        .from(events)
        .where(and(eq(events.actorId, userId), gt(events.serverSeq, cursor)))
        .orderBy(asc(events.serverSeq))
        .limit(limit + 1)
        .all();

      const page = rows.slice(0, limit);

      const unreadable: UnreadableRow[] = [];

      const pulled = page.flatMap((row) => {
        const stored = storedEvent(row);

        if (!stored) unreadable.push(unreadableRow(row));

        return stored ?? [];
      });

      return {
        events: pulled,
        cursor: page.at(-1)?.serverSeq ?? cursor,
        hasMore: rows.length > limit,
        unreadable,
      };
    },
    /**
     * The random identity of this log file. The migration creates it; when the row is
     * gone (a new or reset file), the next request creates a new one, so every device
     * pushes all its events again. Concurrent requests insert
     * only if absent and then read, so they all see the same identity.
     */
    logId() {
      const existing = readLogId();

      if (existing) return existing;

      db.insert(serverLog).values({ key: 1, logId: newLogId() }).onConflictDoNothing().run();
      const created = readLogId();

      if (!created) throw new Error("The Vigla log identity could not be created.");

      return created;
    },
    /** Every readable event of a user, for the weekly email's projection. */
    all(userId: string): Envelope[] {
      return db
        .select()
        .from(events)
        .where(eq(events.actorId, userId))
        .orderBy(asc(events.serverSeq))
        .all()
        .flatMap((row) => storedEvent(row)?.event ?? []);
    },
    /** The user's last event in HLC order. */
    lastEventId(userId: string) {
      return (
        db
          .select({ id: events.id })
          .from(events)
          .where(eq(events.actorId, userId))
          .orderBy(desc(events.id))
          .limit(1)
          .get()?.id ?? null
      );
    },
    /**
     * Each user's current weekly email choice (the last by HLC) with the time it arrived,
     * and their last request to send last week's email now.
     */
    weeklyMailSettings() {
      const rows = db
        .select()
        .from(events)
        .where(inArray(events.type, ["mail.weekly-set", "mail.last-week-requested"]))
        .orderBy(asc(events.id))
        .all();

      const settings = new Map<string, WeeklyMailSetting>();

      for (const row of rows) {
        const stored = storedEvent(row);
        const event = stored && upcast(stored.event);

        const current = settings.get(row.actorId) ?? {
          userId: row.actorId,
          enabled: false,
          receivedAt: row.receivedAt,
          request: null,
        };

        if (event?.type === "mail.weekly-set")
          settings.set(row.actorId, {
            ...current,
            enabled: event.payload.enabled,
            receivedAt: row.receivedAt,
          });
        else if (event?.type === "mail.last-week-requested")
          settings.set(row.actorId, {
            ...current,
            request: { id: event.id, receivedAt: row.receivedAt },
          });
      }

      return [...settings.values()];
    },
    /** Erasure removes all of a user's rows; sequence numbers are never reused. */
    erase(userId: string) {
      db.delete(weeklyMails).where(eq(weeklyMails.userId, userId)).run();

      return db
        .delete(events)
        .where(eq(events.actorId, userId))
        .returning({ serverSeq: events.serverSeq })
        .all().length;
    },
  };
}

export type EventStore = ReturnType<typeof createEventStore>;
