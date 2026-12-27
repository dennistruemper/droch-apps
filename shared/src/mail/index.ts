export type Mail = {
  to: string;
  subject: string;
  text: string;
  html?: string;
  headers?: Record<string, string>;
};

export type SendMail = (mail: Mail, signal?: AbortSignal) => Promise<void>;

export function createMailSender(options: {
  token?: string;
  from?: string;
  sandboxId?: string;
  fetch?: typeof fetch;
}): SendMail {
  return async (mail, signal) => {
    if (!options.token || !options.from) throw new Error("Email delivery is not configured");

    const endpoint = options.sandboxId
      ? `https://sandbox.api.mailtrap.io/api/send/${options.sandboxId}`
      : "https://send.api.mailtrap.io/api/send";

    const transport = options.sandboxId ? "sandbox" : "sending";
    let response: Response;

    try {
      response = await (options.fetch ?? fetch)(endpoint, {
        method: "POST",
        headers: { Authorization: `Bearer ${options.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          from: { email: options.from, name: "Droch apps" },
          to: [{ email: mail.to }],
          subject: mail.subject,
          text: mail.text,
          ...(mail.html ? { html: mail.html } : {}),
          ...(mail.headers ? { headers: mail.headers } : {}),
        }),
        signal: signal
          ? AbortSignal.any([signal, AbortSignal.timeout(10000)])
          : AbortSignal.timeout(10000),
      });
    } catch (error) {
      console.error("Mailtrap delivery failed", {
        transport,
        reason: error instanceof Error && error.name === "TimeoutError" ? "timeout" : "connection",
      });
      throw new Error("Email delivery failed");
    }

    // The provider body is unused. Release it without buffering private/unbounded text.
    // Cleanup failure must not turn an accepted send into a duplicate-producing retry.
    await response.body?.cancel().catch(() => {});

    if (!response.ok) {
      // Provider responses may contain addresses or message contents; log only metadata.
      console.error("Mailtrap delivery failed", { transport, status: response.status });
      throw new Error("Email delivery failed");
    }
  };
}

// Local test implementation deliberately performs no I/O.
export function createTestMailSender(): SendMail {
  return async () => {};
}

/** Skip delivery to the given domains, such as test accounts that sign in with a fixed code. */
export function skipDomains(send: SendMail, domains: readonly string[]): SendMail {
  return async (mail, signal) => {
    const domain = mail.to.slice(mail.to.lastIndexOf("@") + 1).toLowerCase();

    if (domains.includes(domain)) {
      console.info("Email skipped for a test account domain", { domain });

      return;
    }

    await send(mail, signal);
  };
}
