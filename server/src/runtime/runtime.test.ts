import { describe, expect, it } from "vitest";
import { bunRequestHandler, probeReady } from "./index.ts";

function recordingServer() {
  const timeouts: number[] = [];

  return { timeouts, timeout: (_request: Request, seconds: number) => timeouts.push(seconds) };
}

describe("Bun request handler", () => {
  it("keeps event streams open past Bun's idle timeout", async () => {
    const server = recordingServer();

    const handle = bunRequestHandler(
      () => new Response("", { headers: { "content-type": "text/event-stream; charset=utf-8" } }),
    );

    const response = await handle(new Request("http://localhost/poker/events"), server);

    expect(server.timeouts).toEqual([0]);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
  });

  it("leaves ordinary responses on the default timeout", async () => {
    const server = recordingServer();
    const handle = bunRequestHandler(() => Response.json({ ok: true }));

    const response = await handle(new Request("http://localhost/health/ready"), server);

    expect(server.timeouts).toEqual([]);
    expect(await response.json()).toEqual({ ok: true });
  });
});

describe("readiness probe", () => {
  it("reports ready only for a successful response", async () => {
    const urls: string[] = [];

    const ready = await probeReady("3000", async (url) => {
      urls.push(url);

      return new Response(null, { status: 200 });
    });

    expect(ready).toBe(true);
    expect(urls).toEqual(["http://127.0.0.1:3000/health/ready"]);
    expect(await probeReady("3000", async () => new Response(null, { status: 503 }))).toBe(false);
  });

  it("reports not ready when the server is unreachable", async () => {
    expect(
      await probeReady("3000", () => Promise.reject(new TypeError("connection refused"))),
    ).toBe(false);
  });
});
