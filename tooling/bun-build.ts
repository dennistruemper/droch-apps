// Minimal typing for Bun.build. Global @types/bun replaces the DOM fetch type and
// breaks unrelated tests, so tooling reads the runtime API through this shape.
type BuildPlugin = {
  name: string;
  setup(builder: {
    onResolve(
      options: { filter: RegExp },
      callback: (args: {
        path: string;
        importer: string;
      }) => { path: string; external: boolean } | undefined,
    ): void;
  }): void;
};

export type BunBuildOptions = {
  entrypoints: string[];
  outdir: string;
  root?: string;
  naming?: string;
  target: "node" | "browser";
  format: "esm" | "iife";
  minify?: boolean;
  sourcemap?: "linked" | "none";
  define?: Record<string, string>;
  external?: string[];
  plugins?: BuildPlugin[];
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
