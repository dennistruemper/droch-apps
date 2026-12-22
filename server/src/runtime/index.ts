/** The part of Bun's server that a request handler can use. */
export type RequestServer = { timeout(request: Request, seconds: number): void };

/**
 * Wrap the application for Bun.serve. Bun closes sockets that are idle for 10 s,
 * which is the poker heartbeat interval, so event streams disable the timeout.
 */
export function bunRequestHandler(fetch: (request: Request) => Response | Promise<Response>) {
  return async (request: Request, server: RequestServer) => {
    const response = await fetch(request);

    if (response.headers.get("content-type")?.startsWith("text/event-stream"))
      server.timeout(request, 0);

    return response;
  };
}

/** Whether the local server reports ready within four seconds. */
export async function probeReady(
  port: string,
  fetch: (url: string, init: RequestInit) => Promise<Response> = globalThis.fetch,
) {
  const response = await fetch(`http://127.0.0.1:${port}/health/ready`, {
    signal: AbortSignal.timeout(4000),
  }).catch(() => null);

  return response?.ok ?? false;
}
