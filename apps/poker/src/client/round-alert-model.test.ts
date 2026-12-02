import { expect, it } from "vitest";
import type { RoomSnapshot } from "../contracts/index.ts";
import { update } from "./round-alert-model.ts";

it("keeps a newer live round when a preference save returns out of order", () => {
  const first: RoomSnapshot = {
    id: "room",
    title: "Planning",
    version: 1,
    round: 1,
    revealed: false,
    participants: [],
    you: {
      id: "guest",
      isCreator: false,
      vote: null,
      roundAlerts: { desktopNotifications: true, shuffleSound: true },
    },
  };

  const initial = update({ status: "waiting" }, { kind: "snapshot", room: first, hidden: true });
  expect(initial.command).toBeUndefined();

  const saving = update(initial.model, {
    kind: "change",
    change: { preference: "shuffleSound", enabled: false },
  });

  const saved = {
    ...first,
    version: 2,
    you: { ...first.you, roundAlerts: { desktopNotifications: true, shuffleSound: false } },
  };

  const live = { ...saved, version: 3, round: 2 };
  const next = update(saving.model, { kind: "snapshot", room: live, hidden: true });
  expect(next.command).toMatchObject({
    kind: "alert",
    room: { round: 2 },
    preferences: { desktopNotifications: true, shuffleSound: false },
  });
  const completed = update(next.model, { kind: "saved", room: saved, hidden: true });
  expect(completed).toEqual({ model: { status: "joined", room: live, save: { status: "idle" } } });
  expect(update(completed.model, { kind: "snapshot", room: live, hidden: true })).toEqual(
    completed,
  );

  const expired = update(saving.model, { kind: "expired" });
  expect(update(expired.model, { kind: "saved", room: saved, hidden: true })).toEqual(expired);
});
