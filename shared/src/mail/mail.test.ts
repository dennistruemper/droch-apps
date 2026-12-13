import { afterEach, describe, expect, it, vi } from "vitest";

afterEach(() => vi.restoreAllMocks());

import { createMailSender, skipDomains } from "./index.ts";

describe("Mailtrap transport", () => {
  it("sends to the fixed Mailtrap endpoint with an injected transport", async () => {
    let captured: Request | undefined;

    const send = createMailSender({
      token: "private-test-token",
      from: "sender@example.test",
      fetch: async (input, init) => {
        captured = new Request(input, init);

        return new Response("{}", { status: 200 });
      },
    });

    await send({ to: "a@example.test", subject: "Sign in", text: "Example" });
    expect(captured!.url).toBe("https://send.api.mailtrap.io/api/send");
    expect(captured!.headers.get("Authorization")).toBe("Bearer private-test-token");
    expect(await captured!.json()).toMatchObject({ to: [{ email: "a@example.test" }] });
  });
  it("uses the sandbox endpoint and redacts failures", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    const send = createMailSender({
      token: "secret",
      from: "sender@example.test",
      sandboxId: "123",
      fetch: async (input) => {
        expect(new Request(input).url).toBe("https://sandbox.api.mailtrap.io/api/send/123");

        return new Response("secret provider detail", { status: 403 });
      },
    });

    await expect(
      send({ to: "a@example.test", subject: "Sign in", text: "Example" }),
    ).rejects.toThrow("Email delivery failed");
    expect(log).toHaveBeenCalledExactlyOnceWith("Mailtrap delivery failed", {
      transport: "sandbox",
      status: 403,
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain("secret");
  });

  it.each([401, 422, 429, 500])(
    "logs HTTP %s without exposing message contents or credentials",
    async (status) => {
      const log = vi.spyOn(console, "error").mockImplementation(() => {});

      const send = createMailSender({
        token: "private-token",
        from: "sender@example.test",
        fetch: async () =>
          new Response("recipient@example.test code=123456 private-token", { status }),
      });

      await expect(
        send({ to: "recipient@example.test", subject: "Sign in", text: "code=123456" }),
      ).rejects.toThrow("Email delivery failed");
      expect(log.mock.calls).toEqual([
        ["Mailtrap delivery failed", { transport: "sending", status }],
      ]);
    },
  );

  it.each(["TimeoutError", "TypeError"])(
    "reports %s safely when the transport throws",
    async (name) => {
      const log = vi.spyOn(console, "error").mockImplementation(() => {});

      const send = createMailSender({
        token: "private-token",
        from: "sender@example.test",
        fetch: async () => {
          const error = new Error("private-token recipient@example.test code=123456");
          error.name = name;
          throw error;
        },
      });

      await expect(
        send({ to: "recipient@example.test", subject: "Sign in", text: "code=123456" }),
      ).rejects.toThrow("Email delivery failed");
      expect(log.mock.calls).toEqual([
        [
          "Mailtrap delivery failed",
          { transport: "sending", reason: name === "TimeoutError" ? "timeout" : "connection" },
        ],
      ]);
    },
  );
});

it("honors shutdown cancellation of an in-flight provider request", async () => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const controller = new AbortController();
  let started!: () => void;

  const entered = new Promise<void>((resolve) => {
    started = resolve;
  });

  const send = createMailSender({
    token: "secret",
    from: "sender@example.test",
    fetch: async (_url, init) => {
      started();
      await new Promise<void>((_resolve, reject) =>
        init!.signal!.addEventListener("abort", () => reject(new Error("aborted")), { once: true }),
      );

      return new Response("{}");
    },
  });

  const sending = send(
    { to: "recipient@example.test", subject: "Update", text: "Example" },
    controller.signal,
  );

  await entered;
  controller.abort();
  await expect(sending).rejects.toThrow("Email delivery failed");
});

it.each([200, 403])("cancels the unused provider body for HTTP %s", async (status) => {
  vi.spyOn(console, "error").mockImplementation(() => {});
  const cancel = vi.fn<() => void>();

  const send = createMailSender({
    token: "synthetic-token",
    from: "sender@example.test",
    fetch: async () => new Response(new ReadableStream({ cancel }), { status }),
  });

  const sending = send({ to: "recipient@example.test", subject: "Test", text: "Local only" });

  expect(
    await sending.then(
      () => "accepted",
      (error: Error) => error.message,
    ),
  ).toBe(status === 200 ? "accepted" : "Email delivery failed");
  expect(cancel).toHaveBeenCalledOnce();
});

it.each([200, 403])(
  "preserves HTTP %s delivery semantics if body cancellation rejects",
  async (status) => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});

    const cancel = vi.fn<() => Promise<void>>(async () => {
      throw new Error("private provider details");
    });

    const send = createMailSender({
      token: "synthetic-token",
      from: "sender@example.test",
      fetch: async () => new Response(new ReadableStream({ cancel }), { status }),
    });

    const sending = send({ to: "recipient@example.test", subject: "Test", text: "Local only" });

    expect(
      await sending.then(
        () => "accepted",
        (error: Error) => error.message,
      ),
    ).toBe(status === 200 ? "accepted" : "Email delivery failed");
    expect(cancel).toHaveBeenCalledOnce();
    expect(JSON.stringify(log.mock.calls)).not.toContain("private provider details");
  },
);

describe("skipped domains", () => {
  it("delivers other addresses and skips the listed domains in any letter case", async () => {
    vi.spyOn(console, "info").mockImplementation(() => {});
    const delivered: string[] = [];

    const send = skipDomains(
      async (mail) => {
        delivered.push(mail.to);
      },
      ["droch.dev"],
    );

    await send({ to: "vigla.overdue@droch.dev", subject: "Code", text: "9999" });
    await send({ to: "Someone@DROCH.DEV", subject: "Code", text: "9999" });
    await send({ to: "person@droch.dev.example", subject: "Code", text: "9999" });

    expect(delivered).toEqual(["person@droch.dev.example"]);
  });
});
