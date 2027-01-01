import { describe, expect, it } from "vitest";
import type { Statistics } from "../contracts/index.ts";
import { createRoutes } from "./index.ts";

const statistics: Statistics = { apps: [], accounts: { total: 3, active: 1 }, combinations: [] };

describe("statistics route", () => {
  const user = { id: "0b5a4f62-4c1e-4a8e-9a43-0f4d2b9c8e11", name: "Owner" };

  function routes(options: { ready?: boolean; admin?: boolean }) {
    return createRoutes({
      cookieName: "test",
      ready: () => options.ready ?? true,
      resolveUser: (token) => (token === "valid" ? user : null),
      isAdmin: () => options.admin ?? false,
      statistics: () => statistics,
    });
  }

  const signedIn = { headers: { Cookie: "test_auth=valid" } };

  it("shows the statistics only to administrators", async () => {
    expect((await routes({}).request("/statistics")).status).toBe(401);
    expect((await routes({}).request("/statistics", signedIn)).status).toBe(403);

    const response = await routes({ admin: true }).request("/statistics", signedIn);

    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    expect(await response.json()).toEqual(statistics);
  });

  it("waits for pending migrations", async () => {
    expect(
      (await routes({ ready: false, admin: true }).request("/statistics", signedIn)).status,
    ).toBe(503);
  });

  it("has no routes without options", async () => {
    expect((await createRoutes().request("/statistics")).status).toBe(404);
  });
});
