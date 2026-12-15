import { build } from "esbuild";
import { chmod, mkdir, readFile, rm, writeFile } from "node:fs/promises";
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
const { dependencies } = JSON.parse(await readFile("package.json", "utf8"));
const notices = await Promise.all(
  Object.keys(dependencies).map(
    async (name) =>
      `${name}\n\n${(await readFile(`node_modules/${name}/LICENSE`, "utf8")).trim()}`,
  ),
);
await writeFile("dist/NOTICE.txt", notices.join("\n\n") + "\n");
await mkdir("schemas", { recursive: true });
await writeFile(
  "schemas/review.schema.json",
  execFileSync(process.execPath, ["dist/cli.mjs", "--schema"]),
);
