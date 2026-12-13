import { afterEach, describe, expect, it, vi } from "vitest";
import { ApiError, request } from "./api.ts";

afterEach(() => vi.unstubAllGlobals());

const respond = (status: number, body: string) =>
  vi.stubGlobal(
    "fetch",
    vi.fn(async () => new Response(body, { status })),
  );

describe("Kunludo requests", () => {
  it("returns the response body unchecked on success", async () => {
    respond(200, '{"any":1}');
    expect(await request("/x", new AbortController().signal)).toEqual({ any: 1 });
  });

  it.each([
    ['{"error":"Team nicht gefunden.","extra":1}', "Team nicht gefunden."],
    ['{"error":""}', ""],
    ['{"error":42}', "Anfrage fehlgeschlagen. Bitte erneut versuchen."],
    ["[]", "Anfrage fehlgeschlagen. Bitte erneut versuchen."],
    ["not json", "Anfrage fehlgeschlagen. Bitte erneut versuchen."],
  ])("reports the server's error text from %s", async (body, message) => {
    respond(400, body);
    const failure = request("/x", new AbortController().signal, {});
    await expect(failure).rejects.toEqual(new ApiError(message, 400));
    await expect(failure).rejects.toMatchObject({ status: 400 });
  });
});
