import { unzipSync, zipSync, strToU8, type Zippable } from "fflate";
import { encrypt } from "../../web/portable";

export type Source = {
  key: string;
  name: string;
  repo: string;
  commit: string;
};
export type Skill = {
  key: string;
  name: string;
  id: string;
  plugin: string;
  title: string;
  path: string;
  desc: string;
  source: string;
  category: string;
  hash: string;
  components: string[];
  needs: string[];
  related: string[];
  license: string;
  version: string;
  vendor?: string;
};
export type Service = {
  name: string;
  title: string;
  source: string;
  url: string;
  extra: boolean;
  commit: string;
};
export type Data = { skills: Skill[]; vendors: Source[]; mcp: Service[] };
type Index = Source & {
  license: string | null;
  files: Record<string, [number, string, number]>;
  executable: string[];
  sha256: string;
};
export const targets: Record<string, [string, string]> = {
  both: ["共享目录", "~/.agents/skills"],
  codex: ["Codex", "~/.codex/skills"],
  agy: ["Antigravity", "~/.gemini/config/skills"],
  cursor: ["Cursor", "~/.cursor/skills"],
  claude: ["Claude Code", "~/.claude/skills"],
};
export const configPaths: Record<string, string> = {
  codex: "~/.codex/config.toml",
  agy: "~/.gemini/config/mcp_config.json",
  cursor: "~/.cursor/mcp.json",
  claude: "~/.claude.json",
};
export function snippet(service: Service, client: string) {
  const { name, url } = service;
  if (client === "codex")
    return (
      "[mcp_servers." + JSON.stringify(name) + "]\nurl = " + JSON.stringify(url)
    );
  const spec = client === "agy" ? { serverUrl: url } : { type: "http", url };
  return JSON.stringify({ mcpServers: { [name]: spec } }, null, 2);
}
export const encodePath = (path: string) =>
  path.split("/").map(encodeURIComponent).join("/");
export const upstream = (src: Source, r: Skill) =>
  "https://github.com/" +
  src.repo +
  "/blob/" +
  src.commit +
  "/" +
  encodePath(r.path);
async function digest(data: Uint8Array) {
  const hash = await crypto.subtle.digest("SHA-256", new Uint8Array(data));
  return Array.from(new Uint8Array(hash), (n) =>
    n.toString(16).padStart(2, "0"),
  ).join("");
}
async function checked(
  url: string,
  hash: string,
  signal: AbortSignal,
  size?: number,
) {
  const res = await fetch(url, {
    signal,
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
  });
  if (!res.ok) throw Error("下载失败（HTTP " + res.status + "）");
  const bytes = new Uint8Array(await res.arrayBuffer());
  if (
    (size !== undefined && bytes.length !== size) ||
    (await digest(bytes)) !== hash
  )
    throw Error("文件校验失败，已停止打包");
  return bytes;
}
function attach(
  files: Zippable,
  name: string,
  bytes: Uint8Array,
  exec = false,
) {
  if (
    name.startsWith("/") ||
    /[\\:\x00-\x1f]/.test(name) ||
    name.split("/").some((s) => !s || s === "." || s === "..")
  )
    throw Error("无效的技能路径");
  files[name] = [
    bytes,
    { os: 3, attrs: ((exec ? 0o100755 : 0o100644) << 16) >>> 0 },
  ];
}
export async function pack(
  rows: Skill[],
  scope: string,
  password: string,
  signal: AbortSignal,
  status: (s: string) => void,
) {
  const portable = !!password;
  if (!rows.length) throw Error("请先选择技能");
  if (portable && new Set(rows.map((x) => x.name)).size !== rows.length)
    throw Error("同名技能请只保留一个来源");
  const response = await fetch("/files.json", { signal });
  if (!response.ok) throw Error("文件目录暂不可用");
  const index: Record<string, Index> = await response.json();
  const zip: Zippable = Object.create(null);
  const cursor = rows.filter((r) => r.key === "cursor");
  if (cursor.length) {
    status("正在校验 Cursor 中文技能包…");
    const archive = unzipSync(
      await checked("/skills.zip", index.cursor.sha256, signal),
    );
    const exec = new Set(index.cursor.executable);
    for (const r of cursor) {
      const prefix = r.plugin + "/";
      if (!archive[prefix + "skills/" + r.name + "/SKILL.md"])
        throw Error("缺少技能文件");
      for (const [key, bytes] of Object.entries(archive)) {
        if (!key.startsWith(prefix) || key.endsWith("/")) continue;
        const rel = key.slice(prefix.length);
        if (portable)
          attach(zip, "objects/" + r.hash + "/" + rel, bytes, exec.has(key));
        else if (
          !rel.startsWith("skills/") ||
          rel.startsWith("skills/" + r.name + "/") ||
          key === "pstack/skills/poteto-mode/platform.md"
        )
          attach(zip, key, bytes, exec.has(key));
      }
    }
  }
  const jobs = new Map<
    string,
    { size: number; hash: string; exec: boolean; paths: Set<string> }
  >();
  for (const r of rows.filter((r) => r.key !== "cursor")) {
    const source = index[r.key];
    if (!source.files["skills/" + r.name + "/SKILL.md"])
      throw Error("文件目录已变化，请刷新重试");
    for (const [rel, [size, hash, exec]] of Object.entries(source.files)) {
      if (rel !== "LICENSE" && !rel.startsWith("skills/" + r.name + "/"))
        continue;
      const original =
        rel === "LICENSE"
          ? source.license!
          : r.path.slice(0, -8) + rel.slice(("skills/" + r.name + "/").length);
      const url =
        "https://raw.githubusercontent.com/" +
        source.repo +
        "/" +
        source.commit +
        "/" +
        encodePath(original);
      const task = jobs.get(url) ?? {
        size,
        hash,
        exec: !!exec,
        paths: new Set<string>(),
      };
      task.paths.add((portable ? "objects/" + r.hash : r.plugin) + "/" + rel);
      jobs.set(url, task);
    }
  }
  const queue = Array.from(jobs);
  let next = 0,
    complete = 0;
  async function worker() {
    while (next < queue.length) {
      const [url, task] = queue[next++];
      status("正在下载并校验 " + complete + " / " + queue.length);
      const bytes = await checked(url, task.hash, signal, task.size);
      for (const path of task.paths) attach(zip, path, bytes, task.exec);
      complete++;
    }
  }
  await Promise.all(Array.from({ length: Math.min(queue.length, 6) }, worker));
  signal.throwIfAborted();
  status(portable ? "正在加密导入包…" : "正在生成 ZIP…");
  if (portable) {
    const manifest = {
      format: "skillX-backup/1",
      created: Math.floor(Date.now() / 1000),
      rows: rows.map((row) => ({ row, scope, project: "", history: [] })),
      prefs: { "skills.auto": true, "update.auto": true },
      official: {},
      repos: {},
      favorites: [],
      projects: {},
      services: [],
    };
    attach(zip, "manifest.json", strToU8(JSON.stringify(manifest)));
  } else {
    const listing = rows.map((r) => ({
      id: r.id,
      version: r.version,
      url: upstream(index[r.key], r),
      license: r.license,
    }));
    attach(zip, "skillx.json", strToU8(JSON.stringify(listing, null, 2)));
    attach(
      zip,
      "安装说明.txt",
      strToU8(
        "先核对脚本与许可，再将各来源 skills 目录下选中的技能文件夹复制到 " +
          targets[scope][1] +
          "。同名技能只保留一个版本。涉及跨目录依赖时请改用 skillX 导入包。\n",
      ),
    );
  }
  const bytes = zipSync(zip, { level: 4 });
  const file = new Blob([new Uint8Array(bytes)], { type: "application/zip" });
  return portable ? encrypt(file, password) : file;
}
