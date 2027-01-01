// Build from pinned public data and compiled browser assets. No Python or local API.
import { mkdir, copyFile, readFile, writeFile } from "node:fs/promises";
import { basename, resolve } from "node:path";
import { createHash } from "node:crypto";
const out = resolve("site-dist");
const local = (path) => new URL(path, import.meta.url);
const json = async (path) => JSON.parse(await readFile(local(path), "utf8"));
await mkdir(out, { recursive: true });
for (const file of [
  "index.html",
  "style.css",
  "../public/mark.svg",
  "../preview.png",
  "../preview-check.png",
  "../preview-official.png",
  "web.html",
  "compiled/market.css",
  "compiled/market.js",
  "../data/skills.zip",
  "../data/mcp.json",
  "files.json",
]) {
  await copyFile(local(file), resolve(out, basename(file)));
}
const [cursor, index, labels, sources] = await Promise.all(
  [
    "../data/catalog.json",
    "../data/official-index.json",
    "../data/official-zh.json",
    "files.json",
  ].map(json),
);
const sha = createHash("sha256")
  .update(await readFile(local("../data/skills.zip")))
  .digest("hex");
if (
  sha !== cursor.sha256 ||
  sha !== sources.cursor.sha256 ||
  cursor.commit !== sources.cursor.commit
)
  throw Error("Cursor index mismatch");
const skills = cursor.items.map((r) => ({
  ...r,
  key: "cursor",
  path: r.source + "/skills/" + r.name + "/SKILL.md",
}));
for (const [key, seed] of Object.entries(index)) {
  const source = sources[key],
    plugin = "official-" + key;
  if (source.commit !== seed.commit)
    throw Error("Refresh file index for " + key);
  for (const r of seed.items) {
    const desc = labels[key + "/" + r.name];
    if (!desc || !source.files["skills/" + r.name + "/SKILL.md"])
      throw Error("Missing data for " + r.path);
    // Match the desktop packer's pathlib ordering and execution-bit hash.
    const prefix = "skills/" + r.name + "/";
    const compare = (a, b) => Buffer.compare(Buffer.from(a), Buffer.from(b));
    const paths = Object.keys(source.files).filter(
      (p) => p === "LICENSE" || p.startsWith(prefix),
    );
    paths.sort((left, right) => {
      const a = left.split("/"),
        b = right.split("/");
      for (let i = 0; i < Math.min(a.length, b.length); i++)
        if (a[i] !== b[i]) return compare(a[i], b[i]);
      return a.length - b.length;
    });
    const fingerprint = createHash("sha256");
    for (const path of paths) {
      const [, digest, exec] = source.files[path];
      fingerprint
        .update(plugin + "/" + path + "\0")
        .update(Buffer.from(digest, "hex"))
        .update(Buffer.from([exec]));
    }
    if (fingerprint.digest("hex") !== r.hash)
      throw Error("Invalid file index for " + r.path);
    skills.push({
      ...r,
      key,
      plugin,
      id: plugin + "/" + r.name,
      source: source.repo,
      vendor: key,
      publisher: source.name,
      commit: seed.commit,
      version: seed.commit.slice(0, 8),
      desc,
      title: r.name,
      category: source.categories[r.name],
      license: "见上游许可",
      needs: [],
      related: [],
    });
  }
}
if (new Set(skills.map((s) => s.id)).size !== skills.length)
  throw Error("Duplicate skill IDs");
const vendors = ["cursor", ...Object.keys(index)].map((key) => ({
  key,
  name: sources[key].name,
  repo: sources[key].repo,
  commit: sources[key].commit,
}));
await writeFile(
  resolve(out, "skills.json"),
  JSON.stringify({ skills, vendors }),
);
const licenses = await Promise.all(
  [
    "react",
    "react-dom",
    "scheduler",
    "lucide-react",
    "lobehub",
    "fflate",
    "auth-js",
    "tslib",
  ].map(
    async (n) =>
      n + "\n" + (await readFile(local("../licenses/" + n + ".txt"), "utf8")),
  ),
);
await writeFile(resolve(out, "notices.txt"), licenses.join("\n\n"));
console.log(
  "Built skillX Web:",
  skills.length,
  "skills,",
  vendors.length,
  "sources",
);
