// The Bun.serve subset the server uses. Bun's global types would replace the DOM
// fetch types that client code and tests rely on.
type BunServer = {
  timeout(request: Request, seconds: number): void;
  stop(closeActiveConnections?: boolean): Promise<void>;
};

declare const Bun: {
  serve(options: {
    port: number;
    hostname: string;
    fetch: (request: Request, server: BunServer) => Response | Promise<Response>;
  }): BunServer;
};
