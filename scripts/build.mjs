import { build } from "esbuild";
import { mkdir, copyFile, readFile, writeFile } from "node:fs/promises";
const { version } = JSON.parse(await readFile("package.json", "utf8"));
await mkdir("dist", { recursive: true });
const options = { bundle: true, logLevel: "warning", sourcemap: false };
await build({
  ...options,
  entryPoints: ["src/renderer.js"],
  outdir: "dist",
  format: "esm",
  splitting: true,
  chunkNames: "chunks/[name]-[hash]",
  loader: { ".woff2": "file", ".woff": "file", ".ttf": "file" },
  assetNames: "fonts/[name]-[hash]",
  minify: true,
});
await build({
  ...options,
  entryPoints: ["src/main.cjs", "src/preload.cjs"],
  outdir: "dist",
  outExtension: { ".js": ".cjs" },
  platform: "node",
  external: ["electron"],
});
await copyFile("src/index.html", "dist/index.html");
await writeFile(
  "dist/package.json",
  JSON.stringify({
    name: "moye",
    productName: "Moye",
    version,
    main: "main.cjs",
  }),
);

await mkdir("dist/licenses", { recursive: true });
const { dependencies } = JSON.parse(await readFile("package.json", "utf8"));
for (const pkg of Object.keys(dependencies)) {
  if (pkg.startsWith("@fontsource/"))
    await copyFile(
      "node_modules/" + pkg + "/LICENSE",
      "dist/licenses/" + pkg.split("/")[1] + ".txt",
    );
}
