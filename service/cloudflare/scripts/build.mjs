import { build } from "esbuild";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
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
  const { metafile } = await build({
    entryPoints: { app: path.join(root, "web/app.tsx") },
    metafile: true,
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
  // Discover static dependencies alongside app.js, without fetching lazy workspaces.
  const entry = Object.values(metafile.outputs).find(asset =>
    asset.entryPoint && path.resolve(asset.entryPoint) === path.join(root, "web/app.tsx"));
  if (!entry) throw new Error("Missing web/app.tsx in build metadata");
  const chunks = new Set(entry.imports.filter(dep => !dep.external && dep.kind === "import-statement")
    .map(dep => path.basename(dep.path)));
  const links = [...chunks].map(file => `<link rel="modulepreload" href="/assets/${file}" />`).join("\n    ");
  const html = await readFile(path.join(root, "web/index.html"), "utf8");
  await writeFile(path.join(output, "web/index.html"), html.replace("</head>", `  ${links}\n  </head>`));
}

if (path.resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  await buildApplication(path.resolve(process.argv[2] ?? path.join(root, "dist")));
}
