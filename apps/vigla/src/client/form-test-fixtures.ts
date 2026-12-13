import { presetEvents, project, stampEvents, type EventDraft } from "../domain/index.ts";
import type { SetRow } from "./set-events.ts";

/** Shared inputs of the form builder tests. */
export const row = (extra: Partial<SetRow> = {}): SetRow => ({
  key: "a",
  exerciseId: "e1",
  amount: "12",
  load: "",
  rpe: "",
  note: "",
  ...extra,
});

/** "e1" counts reps, "h1" is a timed hold; anything else is unknown. */
export const unitOf = (exerciseId: string) =>
  exerciseId === "e1" ? "reps" : exerciseId === "h1" ? "seconds" : null;

export const pushUps = "preset:push-up-standard";

/** A log seeded with the presets, stamped on one device. */
export function seeded(extra: EventDraft[] = []) {
  return project(
    stampEvents(
      {
        state: { wall: 0, counter: 0 },
        deviceId: "phone001",
        now: 1_800_000_000_000,
        occurredAt: "2026-12-10T09:00:00+01:00",
      },
      "7d1f3c1e-2a5e-4f63-8b0c-3c4b2f9d6a11",
      [...presetEvents(), ...extra],
    ).events,
  );
}

export const presetProjection = seeded();
