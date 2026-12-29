import { packager } from "@electron/packager";
import { resolve } from "node:path";
const platform = process.argv[2] ?? "darwin";
const arch = platform === "darwin" ? "arm64" : "x64";
const output = await packager({
  dir: "dist",
  name: "Moye",
  platform,
  arch,
  electronVersion: "45.8.2",
  electronZipDir: process.env.MOYE_ELECTRON_ZIPS,
  out: "release",
  appBundleId: "app.moye.markdown",
  appCategoryType: "public.app-category.productivity",
  icon: resolve("assets/Moye.icns"),
  osxSign: false,
  prune: false,
  overwrite: true,
});
console.log(output.join("\n"));
