// The Bun.build subset tooling uses. Bun's global types would replace the DOM
// fetch types that client code and tests rely on.
type BunBuildOptions = {
  entrypoints: string[];
  outdir: string;
  naming?: string;
  target: "node" | "browser" | "bun";
  format: "esm" | "iife";
  minify?: boolean;
  define?: Record<string, string>;
};

type BunRuntime = {
  build(options: BunBuildOptions): Promise<{ success: boolean; logs: unknown[] }>;
};

/** Bun's bundler; tooling always runs under Bun. */
export function bunBundler() {
  // SAFETY: Bun is only defined by the Bun runtime, whose build API matches BunRuntime.
  const bun = (globalThis as { Bun?: BunRuntime }).Bun;

  if (!bun) throw new Error("Run this build with Bun");

  return bun;
}
