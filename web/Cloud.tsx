import React, { useState, useRef, useEffect } from "react";
import { createPortal } from "react-dom";
import {
  Cloud,
  CloudCheck,
  CloudAlert,
  FolderSync,
  Import,
  Download,
  RefreshCw,
  X,
} from "lucide-react";
import {
  connection,
  connect,
  picker,
  webSync,
  merge,
  materialize,
  localSnapshot,
  readDoc,
  validate,
  type Lists,
} from "./listSync";
import "./cloud.css";

type Props = {
  values: Lists;
  ids: Set<string>;
  change: (values: Lists) => void;
  native?: (action: string, obj?: unknown) => Promise<any>;
  local?: boolean;
};
export function CloudLists(props: Props) {
  const [open, show] = useState(false),
    [name, setName] = useState(""),
    [error, fail] = useState(""),
    [status, tell] = useState(""),
    [busy, wait] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null),
    input = useRef<HTMLInputElement>(null),
    current = useRef(props),
    lock = useRef(false);
  current.current = props;
  const { native, local, values, ids } = props;
  const eligible = localSnapshot(values, ids).changes;
  const count = (key: string) =>
    Object.keys(eligible).filter((k) => k.startsWith(key)).length;
  const signature = JSON.stringify(values);
  const supported = !!native || !!picker;
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  useEffect(() => {
    if (!supported) return;
    void (
      native
        ? native("status").then((s) => s.name)
        : connection().then((c) => c?.folder.name)
    )
      .then((n) => {
        if (n) setName(n);
      })
      .catch(() => fail("无法读取同步设置"));
    if (!native) {
      const update = (event: StorageEvent) => {
        if (event.key === "sx.web.folder")
          void connection().then((c) => setName(c?.folder.name || ""));
      };
      window.addEventListener("storage", update);
      return () => window.removeEventListener("storage", update);
    }
  }, []);
  async function run(action: string, file?: File) {
    if (lock.current) return;
    lock.current = true;
    wait(true);
    fail("");
    const { values: before, ids, native, change } = current.current;
    try {
      if (action === "disconnect") {
        if (native) await native(action);
        else {
          await navigator.locks.request("skillx-folder", () =>
            connection(null),
          );
          localStorage.setItem("sx.web.folder", crypto.randomUUID());
        }
        setName("");
        tell("已断开，保留本机清单和云盘文件。");
        return;
      }
      if (action === "export") {
        const doc = localSnapshot(before, ids);
        if (native) await native("save", { doc });
        else {
          const a = document.createElement("a");
          a.href = URL.createObjectURL(
            new Blob([JSON.stringify(doc)], { type: "application/json" }),
          );
          a.download = "skillX-lists.json";
          a.click();
          setTimeout(() => URL.revokeObjectURL(a.href), 30000);
        }
        tell("已导出公开技能清单");
        return;
      }
      if (action === "import") {
        const doc = validate(
          native ? await native("open") : await readDoc(file!, ids),
          ids,
        );
        change(
          native
            ? await native("import", { doc })
            : materialize(doc, current.current.values, true),
        );
        tell("已合并清单，原有条目保留。");
        return;
      }
      let next: Lists;
      if (native) {
        if (action === "choose") setName((await native("choose")).name);
        const { files, base, id } = await native("read");
        const doc = merge(before, ids, base, files);
        next = await native("apply", { id, base, doc, before });
      } else {
        const selected =
          action === "choose"
            ? await picker!.call(window, { mode: "readwrite" })
            : undefined;
        const sync = async () => {
          const link = selected ? await connect(selected) : await connection();
          if (!link) {
            setName("");
            throw Error("请先选择同步文件夹");
          }
          if (selected) {
            setName(link.folder.name);
            localStorage.setItem("sx.web.folder", crypto.randomUUID());
          }
          if (action === "manual")
            await link.folder.requestPermission({ mode: "readwrite" });
          const fresh = () =>
            JSON.stringify(current.current.values) === JSON.stringify(before) &&
            (!local
              ? ["likes", "list"].every(
                  (key) =>
                    localStorage.getItem("sx.web." + key) ===
                    JSON.stringify(before[key as keyof Lists]),
                )
              : true);
          return webSync(link, before, ids, fresh);
        };
        next = await navigator.locks.request("skillx-folder", sync);
      }
      if (JSON.stringify(next) !== JSON.stringify(before)) change(next);
      tell("上次同步 " + new Date().toLocaleTimeString());
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return;
      fail(
        e instanceof Error &&
          !(e instanceof DOMException || e instanceof SyntaxError)
          ? e.message
          : "无法读写清单，请检查文件、云盘状态和目录权限。",
      );
    } finally {
      lock.current = false;
      wait(false);
    }
  }
  useEffect(() => {
    if (!name) return;
    const auto = () => {
      if (!document.hidden) void run("auto");
    };
    const soon = setTimeout(auto, 800),
      interval = setInterval(auto, 30000);
    window.addEventListener("focus", auto);
    document.addEventListener("visibilitychange", auto);
    return () => {
      clearTimeout(soon);
      clearInterval(interval);
      window.removeEventListener("focus", auto);
      document.removeEventListener("visibilitychange", auto);
    };
  }, [name, signature]);
  const Icon = error ? CloudAlert : name ? CloudCheck : Cloud;
  return (
    <>
      <button
        className={"cloudButton " + (error ? "bad" : name ? "linked" : "")}
        title={error || "跨设备同步"}
        aria-label="跨设备同步"
        onClick={() => show(true)}
      >
        <Icon size={19} />
      </button>
      {open &&
        createPortal(
          <dialog
            ref={dialog}
            className="cloudDialog"
            aria-label="跨设备同步"
            onCancel={() => show(false)}
            onClick={(e) => {
              if (e.target === e.currentTarget) show(false);
            }}
          >
            <div className="cloudInner">
              <button
                className="cloudExit"
                aria-label="关闭"
                onClick={() => show(false)}
              >
                <X size={19} />
              </button>
              <div className="cloudHeading">
                <span>
                  <FolderSync size={25} />
                </span>
                <div>
                  <h2>跨设备同步</h2>
                  <p>
                    可同步 {count("f:")} 个收藏 · {count("q:")} 个待下载技能
                  </p>
                </div>
              </div>
              <div className="cloudBox">
                <strong>{name ? "已连接 · " + name : "使用自己的云盘"}</strong>
                <p>
                  {!supported
                    ? "此浏览器不支持目录授权。请用下方清单文件转移，或在桌面版开启自动同步。"
                    : name
                      ? "打开应用期间每 30 秒检查一次。跨设备传输进度取决于云盘客户端。"
                      : "在 iCloud Drive 或 OneDrive 中新建专用文件夹，在每台设备上选择同一目录。首次连接会合并清单，之后增删都会同步。"}
                </p>
                {supported && (
                  <div className="cloudActions">
                    <button
                      className="cloudMain"
                      disabled={busy}
                      onClick={() => run(name ? "manual" : "choose")}
                    >
                      {name ? <RefreshCw /> : <FolderSync />}
                      {name ? "立即同步" : "选择同步文件夹"}
                    </button>
                    {name && (
                      <button disabled={busy} onClick={() => run("disconnect")}>
                        断开同步
                      </button>
                    )}
                  </div>
                )}
              </div>
              <p className="cloudHelp">
                只以明文记录内置公开技能的编号和增删状态。请使用个人目录，能访问文件夹的人可以查看和修改清单。同步不会安装技能。
              </p>
              <div className="cloudActions">
                <button disabled={busy} onClick={() => run("export")}>
                  <Download />
                  导出清单
                </button>
                <button
                  disabled={busy}
                  onClick={() =>
                    native ? run("import") : input.current?.click()
                  }
                >
                  <Import />
                  合并清单文件
                </button>
                <input
                  hidden
                  ref={input}
                  type="file"
                  accept=".json"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void run("import", file);
                    e.target.value = "";
                  }}
                />
              </div>
              <p role="status" className={error ? "bad" : ""}>
                {busy
                  ? "正在处理…"
                  : error || status || "清单文件仅包含当前收藏和待下载项。"}
              </p>
            </div>
          </dialog>,
          document.body,
        )}
    </>
  );
}
