import React, { useEffect, useRef, useState } from "react";
import {
  Archive,
  ArrowRight,
  CircleCheck,
  FileLock2,
  Folder,
  HardDrive,
  LockKeyhole,
  ShieldCheck,
  Upload,
  Download,
  X,
} from "lucide-react";
import { api, desktop, Dialog } from "./shared";
import "./backup.css";

type Stats = {
  skills: number;
  history: number;
  favorites: number;
  repos: number;
  services: number;
};
type Plan = {
  ticket: string;
  revision: string;
  created: number;
  settings: boolean;
  services: boolean;
  replace: boolean;
  projects: Record<string, string>;
  maps: Record<string, string>;
  prefs: Record<string, boolean>;
  rows: {
    name: string;
    id: string;
    digest: string;
    version: string;
    location: string;
    status: string;
    kind: string;
    needsAuth?: boolean;
    spec?: { command?: string; url?: string; args?: string[] };
  }[];
  installs: number;
  configs: number;
  history: number;
  favorites: number;
  repositories: string[];
  pending: string[];
};
type Result = {
  count: number;
  history: number;
  services: number;
  skipped: number;
  settings: boolean;
  pending: string[];
};
const encoder = new TextEncoder();
const magic = encoder.encode("SKILLX01");
async function keyFor(password: string, salt: Uint8Array<ArrayBuffer>) {
  const material = await crypto.subtle.importKey(
    "raw",
    encoder.encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", hash: "SHA-256", iterations: 600000, salt },
    material,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}
async function encrypt(file: Blob, password: string) {
  const salt = crypto.getRandomValues(new Uint8Array(16)),
    iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await keyFor(password, salt);
  const body = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv, additionalData: magic },
    key,
    await file.arrayBuffer(),
  );
  return new Blob([magic, salt, iv, body], {
    type: "application/octet-stream",
  });
}
async function decrypt(file: Blob, password: string) {
  if (file.size > 128 * 1024 ** 2 + 64 || file.size < 53)
    throw new Error("文件大小异常，请选择 skillX 备份");
  const data = new Uint8Array(await file.arrayBuffer());
  if (!magic.every((n, i) => n === data[i]))
    throw new Error("不支持此备份格式，请选择 .skillx 文件");
  const key = await keyFor(password, data.slice(8, 24));
  try {
    return new Blob([
      await crypto.subtle.decrypt(
        { name: "AES-GCM", iv: data.slice(24, 36), additionalData: magic },
        key,
        data.subarray(36),
      ),
    ]);
  } catch {
    throw new Error("密码错误或文件已损坏，请重新输入或选择其他备份。");
  }
}
export function Backups({
  refresh,
  search,
  go,
}: {
  refresh: () => Promise<void>;
  search: string;
  go: (v: number) => void;
}) {
  const [stats, setStats] = useState<Stats>(),
    [plan, setPlan] = useState<Plan>(),
    [result, setResult] = useState<Result>();
  const [pass, password] = useState(""),
    [repeat, repeatPass] = useState(""),
    [file, setFile] = useState<Blob>(),
    [dialog, show] = useState("");
  const [busy, wait] = useState(""),
    [error, fail] = useState(""),
    [message, tell] = useState("");
  const [history, includeHistory] = useState(true),
    [services, includeServices] = useState(true);
  const input = useRef<HTMLInputElement>(null);
  const ticket = useRef("");
  async function inventory() {
    setStats(await api("backup/inventory"));
  }
  useEffect(() => {
    void inventory().catch((e) => fail(e.message));
    return () => {
      if (ticket.current)
        void api("backup/close", { ticket: ticket.current }).catch(() => {});
    };
  }, []);
  function close() {
    password("");
    repeatPass("");
    show("");
    setFile(undefined);
    fail("");
  }
  async function run(title: string, fn: () => Promise<void>) {
    wait(title);
    fail("");
    tell("");
    try {
      await fn();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait("");
    }
  }
  function open(mode: string) {
    close();
    setResult(undefined);
    tell("");
    show(mode);
  }
  async function exportFile() {
    if (pass.length < 10 || pass !== repeat) {
      fail("请使用至少 10 位的密码，并确保两次输入一致。");
      return;
    }
    await run("正在校验并加密…", async () => {
      const blob = await encrypt(
        await api("backup/export", { history, services }),
        pass,
      );
      if (desktop) {
        await api("backup/save", blob);
      } else {
        const link = document.createElement("a"),
          url = URL.createObjectURL(blob);
        link.href = url;
        link.download =
          "skillX-" + new Date().toISOString().slice(0, 10) + ".skillx";
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 60000);
      }
      close();
      tell(
        (desktop ? "备份已保存" : "已发起备份下载") +
          " · " +
          (blob.size / 1048576).toFixed(2) +
          " MiB。请将密码与文件分开保管。",
      );
    });
  }
  function pick() {
    if (!desktop) {
      input.current?.click();
      return;
    }
    void run("选择备份…", async () => {
      const blob = await api("backup/open");
      open("unlock");
      setFile(blob);
    });
  }
  async function inspect() {
    if (!file || !pass) return;
    await run("正在解密并校验…", async () => {
      const next = await api("backup/preview", await decrypt(file, pass));
      ticket.current = next.ticket;
      setPlan(next);
      close();
    });
  }
  function replan(op: string, args: object) {
    void run("正在核对…", async () =>
      setPlan(await api("backup/" + op, { ticket: plan!.ticket, ...args })),
    );
  }
  async function apply() {
    await run("正在恢复…", async () => {
      const res = await api("backup/apply", {
        ticket: plan!.ticket,
        revision: plan!.revision,
        confirm: true,
      });
      ticket.current = "";
      close();
      setResult(res);
      setPlan(undefined);
      window.dispatchEvent(new Event("backup-restored"));
      await Promise.all([inventory(), refresh()]);
    });
  }
  const items = plan?.rows.filter((x) =>
    [x.id, x.location, x.name]
      .join(" ")
      .toLowerCase()
      .includes(search.toLowerCase().trim()),
  );
  const counts =
    plan &&
    [
      plan.installs + " 项安装",
      plan.history + " 个历史版本",
      plan.configs + " 个停用服务",
    ].join(" · ");
  const info = error || message || busy;
  return (
    <section className="bk">
      <div className="heading">
        <div className="headtitle">
          <h1>备份与迁移</h1>
        </div>
        {plan && (
          <button
            className="secondary"
            disabled={!!busy}
            onClick={() => {
              void api("backup/close", { ticket: ticket.current }).catch(
                () => {},
              );
              ticket.current = "";
              setPlan(undefined);
              fail("");
            }}
          >
            <X size={15} />
            退出预览
          </button>
        )}
      </div>
      {!dialog && info && (
        <p role="status" className={error ? "bkError" : "bkInfo"}>
          {info}
        </p>
      )}
      {result && (
        <article className="bkResult">
          <h2>
            <CircleCheck size={20} />
            恢复完成
          </h2>
          <p>
            恢复 {result.count} 项安装、{result.history} 个历史版本、
            {result.services} 个停用的 MCP 服务。跳过 {result.skipped} 项。
          </p>
          <p>
            请在目标客户端重新打开会话。核对 MCP
            配置、重新绑定凭据后再启用服务。
            {result.settings && "自定义来源需重新连接。"}
            {result.pending.length > 0 &&
              "请重新启用官方来源 " + result.pending.join("、")}
          </p>
          <div className="bkLinks">
            {[
              [3, "已安装"],
              [6, "MCP 服务"],
              [7, "GitHub 仓库"],
              [9, "官方来源"],
            ].map(([i, title]) => (
              <button
                key={i}
                className="secondary"
                onClick={() => go(Number(i))}
              >
                {title}
                <ArrowRight size={14} />
              </button>
            ))}
          </div>
        </article>
      )}
      {!plan ? (
        <>
          <article className="bkSummary">
            <h2>
              <HardDrive size={18} />
              本机数据
            </h2>
            <div className="bkStats">
              {[
                ["已安装技能", stats?.skills],
                ["历史版本", stats?.history],
                ["我的收藏", stats?.favorites],
                ["自定义仓库", stats?.repos],
                ["MCP 服务", stats?.services],
              ].map(([k, v]) => (
                <div key={k}>
                  <b>{v ?? "—"}</b>
                  <span>{k}</span>
                </div>
              ))}
            </div>
          </article>
          <div className="bkCards">
            <article>
              <div className="bkSymbol">
                <Archive />
              </div>
              <h2>创建加密备份</h2>
              <p>
                打包全局和项目技能、收藏、更新偏好与来源设置。换设备后可离线恢复技能。
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={history}
                  onChange={(e) => includeHistory(e.target.checked)}
                />
                包含已安装技能的历史版本
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={services}
                  onChange={(e) => includeServices(e.target.checked)}
                />
                包含托管的 MCP 配置与启动参数
              </label>
              <button
                className="primary"
                disabled={!stats || !!busy}
                onClick={() => open("export")}
              >
                <Download size={16} />
                创建备份
              </button>
            </article>
            <article>
              <div className="bkSymbol">
                <FileLock2 />
              </div>
              <h2>恢复到这台设备</h2>
              <p>
                选择原设备导出的 .skillx
                文件，输入备份密码，核对安装位置和冲突后再恢复。
              </p>
              <ol>
                <li>全局技能自动匹配本机用户目录</li>
                <li>项目由你指定新路径，默认跳过</li>
              </ol>
              <input
                type="file"
                hidden
                accept=".skillx"
                ref={input}
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = "";
                  if (f) {
                    open("unlock");
                    setFile(f);
                  }
                }}
              />
              <button className="secondary" disabled={!!busy} onClick={pick}>
                <Upload size={16} />
                选择备份文件
              </button>
            </article>
          </div>
          <div className="bkHint">
            <ShieldCheck size={18} />
            <div>
              <b>只在本机处理</b>
              <p>
                密钥和外部安装不进入备份。文件可能包含私有技能、服务地址或命令参数，请妥善保管。迁移时将文件复制到新设备，在同版或兼容新版的
                skillX 中打开。
              </p>
            </div>
          </div>
        </>
      ) : (
        <>
          <article>
            <h2>
              <FileLock2 size={19} />
              恢复预览
            </h2>
            <p>
              {new Date(plan.created * 1000).toLocaleString("zh-CN")} · {counts}
            </p>
            <label>
              <input
                type="checkbox"
                disabled={!!busy}
                checked={plan.settings}
                onChange={(e) => replan("plan", { settings: e.target.checked })}
              />
              合并收藏与来源，并使用备份的更新偏好
            </label>
            {plan.settings && (
              <small>
                {plan.favorites} 个收藏 · 自动检查技能
                {plan.prefs["skills.auto"] ? "开" : "关"} · 自动检查软件
                {plan.prefs["update.auto"] ? "开" : "关"}
                {plan.repositories.length > 0 &&
                  " · 仓库 " + plan.repositories.join("、")}
                {plan.pending.length > 0 &&
                  " · 需重新启用 " + plan.pending.join("、")}
              </small>
            )}
            <label>
              <input
                type="checkbox"
                disabled={!!busy}
                checked={plan.services}
                onChange={(e) => replan("plan", { services: e.target.checked })}
              />
              导入 MCP 为停用服务，保留本机同名配置
            </label>
            <label>
              <input
                type="checkbox"
                disabled={!!busy}
                checked={plan.replace}
                onChange={(e) => replan("plan", { replace: e.target.checked })}
              />
              将同来源的已有技能切换到备份版本，保留当前版供回滚
            </label>
            {Object.entries(plan.projects).map(([id, name]) => (
              <div key={id} className="bkPath">
                <Folder size={16} />
                <span>
                  {name} · {plan.maps[id] || "暂不恢复"}
                </span>
                <button
                  className="secondary"
                  disabled={!!busy}
                  onClick={() => replan("map", { project: id })}
                >
                  {desktop ? "选择新目录" : "使用当前项目"}
                </button>
                {plan.maps[id] && (
                  <button
                    className="secondary"
                    disabled={!!busy}
                    onClick={() => replan("map", { project: id, clear: true })}
                  >
                    跳过
                  </button>
                )}
              </div>
            ))}
          </article>
          <div className="bkReview">
            <h2>待处理清单 · {plan.rows.length}</h2>
            <button
              disabled={
                !!busy ||
                (!plan.settings &&
                  !plan.installs &&
                  !plan.configs &&
                  !plan.history)
              }
              className="primary"
              onClick={() => show("restore")}
            >
              核对并恢复
              <ArrowRight size={14} />
            </button>
          </div>
          <article className="bkList">
            {items?.map((r, i) => (
              <div key={i}>
                <div>
                  <b>{r.name}</b> · {r.id}{" "}
                  <small>
                    {r.location}{" "}
                    {r.kind === "skill"
                      ? r.version + " · " + r.digest
                      : r.spec?.url ||
                        [r.spec?.command, ...(r.spec?.args || [])].join(" ")}
                    {r.needsAuth && " · 需重新绑定凭据"}
                  </small>
                </div>
                <strong>{r.status}</strong>
              </div>
            ))}
            {!items?.length && <p>{search ? "没有匹配项" : "仅包含设置"}</p>}
          </article>
        </>
      )}
      {dialog && (
        <Dialog
          close={() => {
            if (!busy) close();
          }}
          label="备份操作"
        >
          {dialog === "restore" ? (
            <>
              <h2>确认恢复</h2>
              <p>{counts}</p>
              <p>
                只恢复你信任的备份。技能可能包含脚本，MCP 将保持停用。
                {plan?.settings &&
                  "恢复将合并收藏与来源，并应用备份的自动检查设置。"}
                未指定项目及冲突项将跳过。
              </p>
            </>
          ) : (
            <>
              <h2>
                <LockKeyhole size={19} />
                {dialog === "export" ? "设置备份密码" : "解锁备份"}
              </h2>
              <p>
                {dialog === "export"
                  ? "密码至少 10 位。skillX 不保存密码，遗失后无法恢复备份。"
                  : "解密后可预览安装路径、版本和配置。确认前不会更改安装。"}
              </p>
              <input
                className="bkPass"
                type="password"
                aria-label="备份密码"
                placeholder="备份密码"
                autoComplete="off"
                value={pass}
                onChange={(e) => password(e.target.value)}
              />
              {dialog === "export" && (
                <input
                  className="bkPass"
                  type="password"
                  aria-label="再次输入密码"
                  placeholder="再次输入密码"
                  autoComplete="off"
                  value={repeat}
                  onChange={(e) => repeatPass(e.target.value)}
                />
              )}
            </>
          )}
          {error && (
            <p role="alert" className="bkError">
              {error}
            </p>
          )}
          <div className="buttons">
            <button className="secondary" disabled={!!busy} onClick={close}>
              取消
            </button>
            <button
              className="primary"
              disabled={!!busy || (dialog !== "restore" && !pass)}
              onClick={
                dialog === "restore"
                  ? apply
                  : dialog === "export"
                    ? exportFile
                    : inspect
              }
            >
              {busy ||
                (dialog === "restore"
                  ? "确认恢复"
                  : dialog === "export"
                    ? "加密并保存"
                    : "解锁并预览")}
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
