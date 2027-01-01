export type Objection = { email: string; objects: boolean };

export type Model =
  | { kind: "idle" }
  | { kind: "saving" }
  | { kind: "saved"; objects: boolean }
  | { kind: "failed"; message: string };

export type Message =
  | { kind: "submit"; objection: Objection }
  | { kind: "saved"; objects: boolean }
  | { kind: "failed"; message: string };

export type Transition = { model: Model; save?: Objection };

export function update(model: Model, message: Message): Transition {
  if (message.kind !== "submit") return { model: message };

  // One request at a time, so a double tap cannot send two.
  return model.kind === "saving"
    ? { model }
    : { model: { kind: "saving" }, save: message.objection };
}
