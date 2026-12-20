import { build } from "esbuild";
import { copyFile, mkdir, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
export async function buildApplication(output) {
  await rm(path.join(output, "web/assets"), { recursive: true, force: true });
  await mkdir(path.join(output, "web/assets"), { recursive: true });
  await build({
    entryPoints: [path.join(root, "src/worker.ts")],
    outfile: path.join(output, "worker.mjs"),
    bundle: true,
    format: "esm",
    platform: "neutral",
    target: "es2022",
    external: ["node:crypto", "cloudflare:sockets"],
    minifySyntax: true,
    minifyWhitespace: true,
    sourcemap: true,
    logLevel: "info",
  });
  await build({
    entryPoints: { app: path.join(root, "web/app.tsx") },
    outdir: path.join(output, "web/assets"),
    splitting: true,
    chunkNames: "chunk-[hash]",
    bundle: true,
    format: "esm",
    platform: "browser",
    nodePaths: [path.join(root, "node_modules")],
    target: "es2022",
    jsx: "automatic",
    minify: true,
    define: { "process.env.NODE_ENV": '"production"' },
    logLevel: "info",
  });
  await copyFile(path.join(root, "web/index.html"), path.join(output, "web/index.html"));
}

if (path.resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  await buildApplication(path.resolve(process.argv[2] ?? path.join(root, "dist")));
}
