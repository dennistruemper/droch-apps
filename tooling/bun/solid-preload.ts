// Compile Solid JSX for `bun test`. Bun's built-in transpiler emits React-style
// jsxDEV calls; this mirrors @solidjs/vite-plugin's server output for Node tests.
import { readFile } from "node:fs/promises";
import { transform } from "@solidjs/compiler";

type Loader = {
  onLoad(
    options: { filter: RegExp },
    load: (args: { path: string }) => Promise<{ contents: string; loader: "ts" }>,
  ): void;
};

// Bun's global types would replace the DOM fetch types used by client tests.
declare const Bun: { plugin(plugin: { name: string; setup(build: Loader): void }): void };

Bun.plugin({
  name: "solid-jsx",
  setup(build) {
    build.onLoad({ filter: /\.tsx$/ }, async ({ path }) => {
      const source = await readFile(path, "utf8");

      const { code } = transform(source, {
        filename: path,
        generate: "ssr",
        hydratable: false,
        dev: false,
        sourceMap: false,
      });

      return { contents: code, loader: "ts" };
    });
  },
});
