import { afterEach, describe, expect, it, vi } from "vitest";
import { execute as account } from "./commands.ts";
import type { Command as AccountCommand } from "./model.ts";
import { lastSignOut } from "./sign-out.ts";

const signal = () => new AbortController().signal;

afterEach(() => vi.unstubAllGlobals());

describe("account response validation", () => {
  it.each<AccountCommand>([
    { kind: "load-session", id: 8 },
    { kind: "send-code", id: 8, email: "a@example.test" },
    { kind: "verify", id: 8, email: "a@example.test", code: "9999", name: "A" },
  ])("rejects malformed successful responses for $kind", async (command) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ unexpected: true })));
    await expect(account(command, signal())).rejects.toMatchObject({ name: "ValiError" });
  });

  it("does not report verification success without a user", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ user: null })));
    await expect(
      account(
        { kind: "verify", id: 8, email: "a@example.test", code: "9999", name: "A" },
        signal(),
      ),
    ).rejects.toThrow("Could not sign you in");
  });

  it("announces a sign-out to the other apps only when the server confirms it", async () => {
    const entries = new Map<string, string>();

    vi.stubGlobal("localStorage", {
      getItem: (key: string) => entries.get(key) ?? null,
      setItem: (key: string, value: string) => void entries.set(key, value),
    });

    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(Response.json({ error: "Unavailable" }, { status: 503 })),
    );

    await expect(account({ kind: "sign-out", id: 8 }, signal())).rejects.toMatchObject({
      status: 503,
    });

    expect(lastSignOut(localStorage)).toBeNull();

    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ ok: true })));
    await expect(account({ kind: "sign-out", id: 9 }, signal())).resolves.toEqual({
      kind: "signed-out",
      id: 9,
    });

    expect(lastSignOut(localStorage)).toBeGreaterThan(0);
  });
});

describe("offline session lookup", () => {
  it.each([
    ["a network failure", () => Promise.reject(new Error("private transport detail"))],
    ["a server failure", () => Promise.resolve(Response.json({ error: "Down" }, { status: 503 }))],
  ])("reports %s as unreachable rather than signed out", async (_name, response) => {
    vi.stubGlobal("fetch", vi.fn(response));
    await expect(account({ kind: "load-session", id: 3 }, signal())).resolves.toMatchObject({
      kind: "unreachable",
      id: 3,
    });
  });

  it("keeps an explicit signed-out answer and rejected requests distinct", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ user: null })));
    await expect(account({ kind: "load-session", id: 3 }, signal())).resolves.toEqual({
      kind: "session-loaded",
      id: 3,
      user: null,
    });
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(Response.json({ error: "Forbidden" }, { status: 403 })),
    );
    await expect(account({ kind: "load-session", id: 3 }, signal())).rejects.toMatchObject({
      status: 403,
    });
  });
});
