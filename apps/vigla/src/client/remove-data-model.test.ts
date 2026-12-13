import { describe, expect, it } from "vitest";
import {
  init,
  update,
  type Command,
  type Facts,
  type Model,
  type Message,
} from "./remove-data-model.ts";

function run(messages: Message[], start: Model = init()) {
  let model = start;
  const commands: Command[] = [];

  for (const message of messages) {
    const next = update(model, message);
    model = next.model;
    commands.push(...next.commands);
  }

  return { model, commands };
}

const safe: Facts = { pending: 0, connected: true };

describe("signing out and removing this device's data", () => {
  it("refuses while changes are unsynced or the server cannot be reached", () => {
    for (const facts of [
      { pending: 2, connected: true },
      { pending: 0, connected: false },
    ]) {
      const refused = run([{ kind: "ask" }, { kind: "confirm", facts }]);
      expect(refused.commands).toEqual([]);
      expect(refused.model.kind).toBe("failed");
    }

    expect(
      run([{ kind: "ask" }, { kind: "confirm", facts: { pending: 1, connected: false } }]),
    ).toMatchObject({ model: { error: expect.stringMatching(/^1 change has not reached/) } });
  });

  it("signs out once, only after the user confirmed", () => {
    expect(run([{ kind: "confirm", facts: safe }]).commands).toEqual([]);

    const removing = run([
      { kind: "ask" },
      { kind: "confirm", facts: safe },
      { kind: "confirm", facts: safe },
      { kind: "cancel" },
    ]);

    expect(removing.commands).toEqual([{ kind: "sign-out-and-remove" }]);
    // A started sign-out cannot be cancelled into an idle screen.
    expect(removing.model).toEqual({ kind: "removing" });
  });

  it("reports a failed sign-out and can try again", () => {
    const failed = run([
      { kind: "ask" },
      { kind: "confirm", facts: safe },
      { kind: "sign-out-failed" },
    ]);

    expect(failed.model).toMatchObject({
      kind: "failed",
      error: expect.stringMatching(/nothing was removed/),
    });
    expect(run([{ kind: "ask" }, { kind: "confirm", facts: safe }], failed.model).commands).toEqual(
      [{ kind: "sign-out-and-remove" }],
    );

    // A late failure after the user moved on changes nothing.
    expect(update(init(), { kind: "sign-out-failed" }).model).toEqual(init());
  });
});
