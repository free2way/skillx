// Publish only the public download page. The desktop UI requires a local session.
import { mkdir, copyFile } from "node:fs/promises";
import { basename, resolve } from "node:path";

// Vercel resolves outputDirectory from the configured project directory.
const out = resolve("site-dist");
await mkdir(out, { recursive: true });
for (const file of [
  "index.html",
  "style.css",
  "../public/mark.svg",
  "../preview.png",
  "../preview-check.png",
  "../preview-official.png",
]) {
  await copyFile(new URL(file, import.meta.url), resolve(out, basename(file)));
}
