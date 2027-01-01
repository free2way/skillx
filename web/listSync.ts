export type Lists = { likes: string[]; list: string[] };
export type Snapshot = {
  format: "skillx-lists/1";
  changes: Record<string, number>;
};
export const fileName = /^skillx-[0-9a-f]{32}\.json$/;
export const limit = 256 * 1024;
const format = "skillx-lists/1";
const max = 2147483647;
export function validate(input: unknown, ids: Set<string>): Snapshot {
  const doc = input as Snapshot;
  if (
    !doc ||
    doc.format !== format ||
    Object.keys(doc).length !== 2 ||
    !doc.changes ||
    typeof doc.changes !== "object" ||
    Array.isArray(doc.changes)
  )
    throw Error("请选择 skillX 清单文件");
  for (const [k, n] of Object.entries(doc.changes)) {
    if (
      !/^[fq]:/.test(k) ||
      !ids.has(k.slice(2)) ||
      !Number.isInteger(n) ||
      !n ||
      Math.abs(n) > max
    )
      throw Error("清单包含未知技能或无效记录，请检查两端版本。");
  }
  return doc;
}
export function localSnapshot(lists: Lists, ids: Set<string>): Snapshot {
  const changes: Record<string, number> = {};
  for (const id of lists.likes) if (ids.has(id)) changes["f:" + id] = 1;
  for (const id of lists.list) if (ids.has(id)) changes["q:" + id] = 1;
  return { format, changes };
}
// Each key has its own logical clock. Only a local edit since the last
// successful merge advances it. Concurrent equal revisions favor removal.
export function merge(
  lists: Lists,
  ids: Set<string>,
  base: Snapshot | null,
  files: Snapshot[],
): Snapshot {
  const before = base ? validate(base, ids).changes : {};
  const local = localSnapshot(lists, ids).changes;
  const changes = { ...before };
  for (const file of files) {
    for (const [key, n] of Object.entries(validate(file, ids).changes)) {
      const old = changes[key] || 0;
      if (
        Math.abs(n) > Math.abs(old) ||
        (Math.abs(n) === Math.abs(old) && n < old)
      )
        changes[key] = n;
    }
  }
  for (const k of new Set([...Object.keys(before), ...Object.keys(local)])) {
    const prev = before[k] || 0,
      next = !!local[k];
    if (Boolean(prev > 0) === next) continue;
    // The first connection contributes local additions without reviving old removals.
    if (!prev && changes[k] < 0 && !base) continue;
    const revision = Math.max(Math.abs(prev), Math.abs(changes[k] || 0)) + 1;
    if (revision > max) throw Error("清单版本超出范围");
    changes[k] = next ? revision : -revision;
  }
  return { format, changes };
}
export function materialize(doc: Snapshot, old: Lists, append = false): Lists {
  function update(prefix: string, list: string[]) {
    const seen = new Set(list);
    const out = list.filter(
      (id) =>
        append || !(prefix + id in doc.changes) || doc.changes[prefix + id] > 0,
    );
    for (const [key, n] of Object.entries(doc.changes))
      if (key.startsWith(prefix) && n > 0 && !seen.has(key.slice(2)))
        out.push(key.slice(2));
    return out;
  }
  return { likes: update("f:", old.likes), list: update("q:", old.list) };
}

type Folder = FileSystemDirectoryHandle & {
  values(): AsyncIterable<FileSystemHandle>;
  queryPermission(opts: { mode: "readwrite" }): Promise<PermissionState>;
  requestPermission(opts: { mode: "readwrite" }): Promise<PermissionState>;
};
export const picker = (
  window as Window & {
    showDirectoryPicker?: (options: { mode: "readwrite" }) => Promise<Folder>;
  }
).showDirectoryPicker;
type Connection = { folder: Folder; id: string; base: Snapshot | null };
export function connection(
  value?: Connection | null,
): Promise<Connection | undefined> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("skillx-folder", 1);
    req.onupgradeneeded = () => req.result.createObjectStore("sync");
    req.onerror = () => reject(Error("浏览器未允许保存文件夹授权"));
    req.onsuccess = () => {
      const db = req.result;
      const tx = db.transaction(
        "sync",
        value === undefined ? "readonly" : "readwrite",
      );
      const store = tx.objectStore("sync");
      if (value === null) store.delete("active");
      else if (value) store.put(value, "active");
      const read = store.get("active");
      tx.oncomplete = () => {
        db.close();
        resolve(read.result);
      };
      tx.onabort = () => {
        db.close();
        reject(Error("无法保存同步设置"));
      };
    };
  });
}
export async function connect(folder: Folder) {
  const prev = await connection();
  if (prev && (await prev.folder.isSameEntry(folder))) return prev;
  return (await connection({
    folder,
    id: crypto.randomUUID().replaceAll("-", ""),
    base: null,
  }))!;
}
export async function readDoc(file: File, ids: Set<string>) {
  if (file.size > limit) throw Error("清单文件过大");
  return validate(JSON.parse(await file.text()), ids);
}
export async function webSync(
  link: Connection,
  lists: Lists,
  ids: Set<string>,
  stillCurrent: () => boolean,
) {
  const { folder, id, base } = link;
  const name = "skillx-" + id + ".json";
  if ((await folder.queryPermission({ mode: "readwrite" })) !== "granted")
    throw Error("请点「立即同步」重新授权云盘目录");
  let own: Snapshot | undefined;
  const files: Snapshot[] = [];
  for await (const entry of folder.values()) {
    if (entry.kind !== "file" || !fileName.test(entry.name)) continue;
    if (files.length >= 32) throw Error("同步文件超过 32 份");
    const file = await (entry as FileSystemFileHandle).getFile();
    const doc = await readDoc(file, ids);
    files.push(doc);
    if (entry.name === name) own = doc;
  }
  if (!own && files.length >= 32) throw Error("同步文件夹已满");
  const doc = merge(lists, ids, base, files);
  if (!stillCurrent()) throw Error("清单刚刚变化，稍后自动重试");
  if (JSON.stringify(own) !== JSON.stringify(doc)) {
    const handle = await folder.getFileHandle(name, { create: true });
    const writer = await handle.createWritable();
    await writer.write(JSON.stringify(doc));
    await writer.close();
  }
  if (!stillCurrent()) throw Error("清单刚刚变化，稍后自动重试");
  if (JSON.stringify(base) !== JSON.stringify(doc))
    await connection({ ...link, base: doc });
  return materialize(doc, lists);
}
