import {
  assertValidDrafts,
  canonicalJson,
  formatHlc,
  InvalidEventError,
  parseHlc,
  project,
  receive,
  recoveryDevicePrefix,
  stampEvents,
  upcast,
  type DomainEvent,
  type Envelope,
  type EventDraft,
  type HlcState,
} from "../domain/index.ts";
import {
  isFinalRejection,
  syncLimits,
  type FinalRejection,
  type RejectionReason,
  type StoredEvent,
} from "../contracts/index.ts";

/**
 * A device record. Only `event` is immutable; `serverSeq` is set on
 * acknowledgement and `tags`/`rejected` are derived and can be rebuilt.
 * `rejected` holds only final reasons (older records may hold others, which
 * count as pending).
 */
export type StoredRecord = {
  event: Envelope;
  tags: string[];
  serverSeq?: number;
  rejected?: RejectionReason;
};

type Conflict = {
  key: string;
  record: StoredRecord;
  status: "pending" | "refused" | "retried";
};

/**
 * Only a separate set can be replayed automatically. Keep its logical time and
 * set ID so later corrections or voids still apply.
 */
function recoverSet(
  original: Envelope,
  confirmed: readonly Envelope[],
  current: ReturnType<typeof project>,
  setIds: ReadonlySet<string>,
): { event: Envelope; setId: string } | null {
  const logged = upcast(original);
  const clock = parseHlc(original.id);

  if (logged?.type !== "training.set-logged" || !clock) return null;

  const { sessionId, exerciseId, setId } = logged.payload;
  const session = current.sessions.get(sessionId);

  if (!session || session.finishedAt === session.startedAt || setIds.has(setId)) return null;

  const random = crypto.randomUUID().replaceAll("-", "");
  const deviceId = `${recoveryDevicePrefix}${random.slice(0, 32 - recoveryDevicePrefix.length)}`;
  const id = formatHlc(clock.wall, clock.counter, deviceId);
  const before = project(confirmed.filter((event) => event.id < original.id && event.id < id));

  if (!before.sessions.has(sessionId) || !before.exercises.has(exerciseId)) return null;

  return { event: { ...original, id }, setId };
}

/** One sync round as `applySync` stores it. */
export type SyncRound = {
  acknowledged: readonly { id: string; serverSeq: number }[];
  rejected: readonly { id: string; reason: FinalRejection }[];
  pulled: readonly StoredEvent[];
  cursor: number;
  /** Caught up: retry archived conflicts that can be replayed safely. */
  recover?: boolean;
  now: number;
};

/** The record without its acknowledgement, so it is pushed again. */
function unacknowledged(record: StoredRecord): StoredRecord {
  return {
    event: record.event,
    tags: record.tags,
    ...(record.rejected ? { rejected: record.rejected } : {}),
  };
}

/** Not yet on the server and still to be pushed. */
export function isPending(record: StoredRecord) {
  return record.serverSeq === undefined && !isFinalRejection(record.rejected);
}

/** Refused for good by the server; hidden from the projection, listed as not synced. */
export function isFinallyRejected(record: StoredRecord) {
  return isFinalRejection(record.rejected);
}

/** Every stored event fits the server's per-event limit, measured in UTF-8 bytes. */
export function assertStorableSize(events: readonly Envelope[]) {
  const encoder = new TextEncoder();

  for (const event of events)
    if (encoder.encode(JSON.stringify(event)).length > syncLimits.eventBytes)
      throw new InvalidEventError(event.type, "too large");
}

type Meta = {
  deviceId: string;
  hlc: HlcState;
  cursor: number;
  logId: string | null;
  /** Advances when records read by the UI change, in the same transaction. */
  revision: number;
};

const metaKey = "device";

function promised<T>(request: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("IndexedDB request failed"));
  });
}

function completed(transaction: IDBTransaction) {
  return new Promise<void>((resolve, reject) => {
    transaction.oncomplete = () => resolve();
    transaction.onabort = () => reject(transaction.error ?? new Error("Transaction aborted"));
    transaction.onerror = () => reject(transaction.error ?? new Error("Transaction failed"));
  });
}

function newDeviceId() {
  const bytes = crypto.getRandomValues(new Uint8Array(8));

  return Array.from(bytes, (byte) => byte.toString(36).padStart(2, "0"))
    .join("")
    .slice(0, 12);
}

function isMeta(value: unknown): value is Pick<Meta, "deviceId" | "cursor" | "hlc"> {
  return (
    !!value &&
    typeof value === "object" &&
    "deviceId" in value &&
    typeof value.deviceId === "string" &&
    "cursor" in value &&
    typeof value.cursor === "number" &&
    "hlc" in value &&
    !!value.hlc &&
    typeof value.hlc === "object"
  );
}

export function databaseName(userId: string) {
  return `droch-vigla-${userId}`;
}

/** IndexedDB adapter; one database per user, without a library. */
export async function openEventStore(userId: string) {
  const open = indexedDB.open(databaseName(userId), 2);

  open.onupgradeneeded = ({ oldVersion }) => {
    const db = open.result;
    const conflicts = db.createObjectStore("conflicts", { keyPath: "key" });
    conflicts.createIndex("status", "status");

    if (oldVersion === 0) {
      const events = db.createObjectStore("events", { keyPath: "event.id" });
      events.createIndex("serverSeq", "serverSeq", { unique: true });
      db.createObjectStore("meta");

      return;
    }

    // Version 1 could mark a losing event refused yet advance past the winner.
    // Send it once more so the server can return the winner outside the pull page.
    const request = open.transaction!.objectStore("events").openCursor();
    request.onsuccess = () => {
      const cursor = request.result;

      if (!cursor) return;

      const record: StoredRecord = cursor.value;

      if (record.rejected === "id-conflict")
        cursor.update({ event: record.event, tags: record.tags } satisfies StoredRecord);

      cursor.continue();
    };
  };

  const db = await promised(open);

  // Another tab upgrading the schema closes this connection instead of blocking it.
  db.onversionchange = () => db.close();

  async function readMeta(store: IDBObjectStore): Promise<Meta> {
    const value: unknown = await promised(store.get(metaKey));

    if (!isMeta(value))
      return {
        deviceId: newDeviceId(),
        hlc: { wall: 0, counter: 0 },
        cursor: 0,
        logId: null,
        revision: 0,
      };

    return {
      ...value,
      logId: "logId" in value && typeof value.logId === "string" ? value.logId : null,
      revision: "revision" in value && typeof value.revision === "number" ? value.revision : 0,
    };
  }

  async function readRecords(transaction: IDBTransaction): Promise<StoredRecord[]> {
    const conflicts = transaction.objectStore("conflicts").index("status");

    const [records, pending, refused]: [StoredRecord[], Conflict[], Conflict[]] = await Promise.all(
      [
        promised(transaction.objectStore("events").getAll()),
        promised(conflicts.getAll("pending")),
        promised(conflicts.getAll("refused")),
      ],
    );

    return [
      ...records,
      ...pending.map((entry) => entry.record),
      ...refused.map((entry) => entry.record),
    ];
  }

  return {
    async deviceId() {
      const transaction = db.transaction("meta", "readwrite");
      const meta = await readMeta(transaction.objectStore("meta"));
      transaction.objectStore("meta").put(meta, metaKey);
      await completed(transaction);

      return meta.deviceId;
    },
    all: () => readRecords(db.transaction(["events", "conflicts"])),
    /** Read the revision and, if needed, its records in one consistent snapshot. */
    async changesSince(previousRevision: number | null) {
      const transaction = db.transaction(["meta", "events", "conflicts"]);
      const { revision } = await readMeta(transaction.objectStore("meta"));

      if (revision === previousRevision) return null;

      return { revision, records: await readRecords(transaction) };
    },
    /**
     * The pull cursor and the ID of this device's event at it, so the server can
     * notice a file restored from an older copy (it lacks that event).
     */
    async position(): Promise<{ cursor: number; cursorId: string | null }> {
      const transaction = db.transaction(["meta", "events"]);
      const { cursor } = await readMeta(transaction.objectStore("meta"));

      const record: StoredRecord | undefined = cursor
        ? await promised(transaction.objectStore("events").index("serverSeq").get(cursor))
        : undefined;

      return { cursor, cursorId: record?.event.id ?? null };
    },
    /** The server log this device last synced with; null before the first sync. */
    async logId() {
      return (await readMeta(db.transaction("meta").objectStore("meta"))).logId;
    },
    /**
     * Remember the server's log ID. When it replaces a known one, the server file was
     * reset or restored: forget every acknowledgement and the cursor so all events are
     * pushed and pulled again (pushes are idempotent).
     */
    async adoptLog(logId: string, reset: boolean) {
      const transaction = db.transaction(["events", "meta"], "readwrite");
      const metaStore = transaction.objectStore("meta");
      const meta = await readMeta(metaStore);
      let changed = false;

      if (reset) {
        const events = transaction.objectStore("events");
        const records: StoredRecord[] = await promised(events.getAll());

        for (const record of records) {
          if (record.serverSeq === undefined) continue;

          events.put(unacknowledged(record));
          changed = true;
        }
      }

      metaStore.put(
        {
          ...meta,
          logId,
          cursor: reset ? 0 : meta.cursor,
          revision: meta.revision + (changed ? 1 : 0),
        },
        metaKey,
      );
      await completed(transaction);
    },
    /**
     * Advance the HLC and write the new events in one readwrite transaction, which
     * also serialises appends across tabs.
     */
    async append(actorId: string, drafts: readonly EventDraft[], now: number, occurredAt: string) {
      // Invalid drafts are a bug: refuse them before anything is written.
      assertValidDrafts(drafts);
      const transaction = db.transaction(["events", "meta"], "readwrite");
      const metaStore = transaction.objectStore("meta");
      const meta = await readMeta(metaStore);

      let stamped: ReturnType<typeof stampEvents>;

      try {
        stamped = stampEvents(
          { state: meta.hlc, deviceId: meta.deviceId, now, occurredAt },
          actorId,
          drafts,
        );
        assertStorableSize(stamped.events);
      } catch (error) {
        transaction.abort();
        throw error;
      }

      metaStore.put(
        { ...meta, hlc: stamped.state, revision: meta.revision + (stamped.events.length ? 1 : 0) },
        metaKey,
      );

      for (const event of stamped.events)
        transaction.objectStore("events").add({ event, tags: [] } satisfies StoredRecord);
      await completed(transaction);

      return stamped.events satisfies DomainEvent[];
    },
    /** The oldest pending events, without those this sync round already holds back. */
    async pending(limit: number, skip: ReadonlySet<string> = new Set()): Promise<Envelope[]> {
      const records: StoredRecord[] = await promised(
        db.transaction("events").objectStore("events").getAll(),
      );

      return records
        .filter((record) => isPending(record) && !skip.has(record.event.id))
        .map((record) => record.event)
        .sort((a, b) => (a.id < b.id ? -1 : 1))
        .slice(0, limit);
    },
    /**
     * Store one sync round: acknowledgements, rejections, pulled events and the new
     * cursor in one transaction. Conflicting originals are archived verbatim before
     * the accepted event takes their place in the active log. Remote HLCs more than a
     * day ahead of `now` do not move the local clock.
     */
    async applySync(round: SyncRound) {
      const { acknowledged, rejected, pulled, cursor, recover = false, now } = round;
      const transaction = db.transaction(["events", "meta", "conflicts"], "readwrite");
      const events = transaction.objectStore("events");
      const conflicts = transaction.objectStore("conflicts");
      const metaStore = transaction.objectStore("meta");
      const meta = await readMeta(metaStore);
      let added = 0;
      let hlc = meta.hlc;
      let changed = false;

      /**
       * Free a server sequence number another record still holds. That stale
       * acknowledgement came from a server copy that numbered events differently (a
       * restored file); the record is pushed again and the server deduplicates it.
       * Without this, the unique index would abort every later sync.
       */
      const claim = async (serverSeq: number, id: string) => {
        const holder: StoredRecord | undefined = await promised(
          events.index("serverSeq").get(serverSeq),
        );

        if (!holder || holder.event.id === id) return;
        events.put(unacknowledged(holder));
        changed = true;
      };

      const update = async (id: string, patch: Pick<StoredRecord, "rejected" | "serverSeq">) => {
        const record: StoredRecord | undefined = await promised(events.get(id));

        if (!record) return;

        const next = { ...record, ...patch };

        if (next.rejected === record.rejected && next.serverSeq === record.serverSeq) return;

        if (next.serverSeq !== undefined) await claim(next.serverSeq, id);
        events.put(next);
        changed = true;
      };

      for (const ack of acknowledged) await update(ack.id, { serverSeq: ack.serverSeq });

      for (const rejection of rejected) await update(rejection.id, { rejected: rejection.reason });

      for (const stored of pulled) {
        const existing: StoredRecord | undefined = await promised(events.get(stored.event.id));

        if (!existing || canonicalJson(existing.event) !== canonicalJson(stored.event)) {
          if (existing) {
            const key = canonicalJson(existing.event);

            if (!(await promised(conflicts.getKey(key))))
              conflicts.add({
                key,
                record: { event: existing.event, tags: existing.tags, rejected: "id-conflict" },
                status: "pending",
              } satisfies Conflict);
          }

          await claim(stored.serverSeq, stored.event.id);
          events.put({
            event: stored.event,
            tags: [],
            serverSeq: stored.serverSeq,
          } satisfies StoredRecord);
          added++;
        } else if (existing.serverSeq !== stored.serverSeq || existing.rejected) {
          await claim(stored.serverSeq, stored.event.id);
          events.put({
            event: existing.event,
            tags: existing.tags,
            serverSeq: stored.serverSeq,
          } satisfies StoredRecord);
          changed = true;
        }

        hlc = receive(hlc, stored.event.id, now);
      }

      let retried = 0;

      // A late pull page can contain the set or session discard that makes a replay unsafe.
      const pending: Conflict[] = recover
        ? await promised(conflicts.index("status").getAll("pending"))
        : [];

      if (pending.length) {
        const records: StoredRecord[] = await promised(events.getAll());

        const confirmed = records
          .filter((record) => record.serverSeq !== undefined && !isFinallyRejected(record))
          .map((record) => record.event);

        const current = project(confirmed);
        const setIds = new Set(current.sets.keys());

        for (const entry of pending) {
          const retry = recoverSet(entry.record.event, confirmed, current, setIds);

          if (!retry || (await promised(events.getKey(retry.event.id))) !== undefined) {
            conflicts.put({ ...entry, status: "refused" } satisfies Conflict);

            continue;
          }

          events.add({ event: retry.event, tags: [] } satisfies StoredRecord);
          setIds.add(retry.setId);
          retried++;
          conflicts.put({ ...entry, status: "retried" } satisfies Conflict);
        }
      }

      const revision = meta.revision + (changed || added || retried ? 1 : 0);

      metaStore.put({ ...meta, hlc, cursor, revision }, metaKey);
      await completed(transaction);

      return { added, retried };
    },
    close: () => db.close(),
  };
}

export type EventStore = Awaited<ReturnType<typeof openEventStore>>;
