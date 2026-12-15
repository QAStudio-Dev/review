import { build } from "esbuild";
import { chmod, mkdir, rm, writeFile } from "node:fs/promises";
import { execFileSync } from "node:child_process";

await rm("dist", { recursive: true, force: true });
await build({
  entryPoints: ["src/action.ts", "src/cli.ts"],
  outdir: "dist",
  outExtension: { ".js": ".mjs" },
  bundle: true,
  splitting: true,
  chunkNames: "shared-[hash]",
  format: "esm",
  platform: "node",
  target: "node22",
  banner: {
    js: `import {createRequire as _createRequire} from "node:module"; const require=_createRequire(import.meta.url);`,
  },
  minify: true,
  legalComments: "eof",
});
await chmod("dist/cli.mjs", 0o755);
await mkdir("schemas", { recursive: true });
await writeFile(
  "schemas/review.schema.json",
  execFileSync(process.execPath, ["dist/cli.mjs", "--schema"]),
);
