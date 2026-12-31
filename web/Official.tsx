import React, { useState } from "react";
import {
  ArrowUpRight,
  BadgeCheck,
  Check,
  ChevronRight,
  Download,
  LoaderCircle,
  LockKeyhole,
  LockKeyholeOpen,
  RefreshCw,
  ShieldCheck,
  Layers,
  Power,
  Search,
} from "lucide-react";
import { api, Dialog } from "./shared";
import { logos } from "./logos";
import "./official.css";

export type Vendor = {
  key: string;
  name: string;
  repo: string;
  desc: string;
  commit: string;
  enabled: boolean;
  cached: boolean;
  locked: boolean;
  count: number;
  duplicates: number;
  skipped: number;
  updated: number;
};
type Row = {
  name: string;
  desc: string;
  path: string;
  components: string[];
  aliases: string[];
};
type Diff = {
  commit: string;
  added: string[];
  removed: string[];
  changed: string[];
  ticket: string;
};
export function Brand({ id }: { id: string }) {
  return (
    <span className={"vbrand " + id}>
      {id === "supabase" ? (
        <svg width="30" height="30" viewBox="0 0 32 32" aria-hidden="true">
          <path d="M17 2 3 18q-1 2 2 2h12Z" fill="#37ce8d" />
          <path d="M15 30 29 14q1-2-2-2H15Z" fill="#20a572" />
        </svg>
      ) : (
        <img src={logos[id]} alt="" />
      )}
    </span>
  );
}
const names = ["Codex", "Antigravity", "Cursor", "Claude Code"];
type Signal = { components: string[]; needs?: string[]; custom?: boolean };
function signals(s: Signal) {
  const flags = [...s.components];
  if (s.needs?.some((x) => x.includes("Cursor 专用")))
    flags.push("Cursor 工具");
  if (
    s.needs?.some(
      (x) =>
        x.includes("脚本") ||
        x.includes("GitHub CLI") ||
        x.includes("Playwright"),
    )
  )
    if (!flags.includes("脚本")) flags.push("工具依赖");
  return flags.filter((x) => x !== "规则");
}
export function compat(s: Signal) {
  const flags = signals(s);
  if (
    flags.some(
      (x) =>
        x.endsWith(" 工具") || x === "Hooks" || x === "钩子" || x === "子代理",
    )
  )
    return "平台相关";
  if (flags.length) return "需配置";
  return s.custom ? "待核对" : "标准格式";
}
export function Matrix({ entry }: { entry: Signal }) {
  const flags = signals(entry);
  const expected = flags
    .filter((x) => x.endsWith(" 工具"))
    .map((x) => x.split(" ")[0]);
  return (
    <div className="matrixBox">
      <h4>平台兼容性</h4>
      <div className="matrix">
        {names.map((n) => {
          const value =
            expected.length && !expected.some((x) => n.startsWith(x))
              ? "部分能力"
              : compat(entry);
          return (
            <div key={n}>
              <b>{n}</b>
              <small className={value === "标准格式" ? "ok" : "warn"}>
                {value}
              </small>
            </div>
          );
        })}
      </div>
      <small>
        根据 SKILL.md、脚本与工具引用静态判断，未逐项运行。
        {flags.length ? " 检出 " + [...new Set(flags)].join("、") + "。" : ""}
      </small>
    </div>
  );
}

export function Official({
  sources,
  search,
  refresh,
  notice,
  open,
}: {
  sources: Vendor[];
  search: string;
  refresh: () => Promise<void>;
  notice: (s: string) => void;
  open: (key: string) => void;
}) {
  const [filter, choose] = useState("全部"),
    [pending, wait] = useState(""),
    [error, fail] = useState(""),
    [modal, set] = useState<{
      v: Vendor;
      rows?: Row[];
      diff?: Diff;
      disable?: boolean;
    }>(),
    [term, query] = useState("");
  const active = sources.filter((v) => v.enabled);
  const shown = sources.filter(
    (v) =>
      (filter === "全部" || v.enabled === (filter === "已启用")) &&
      [v.name, v.repo, v.desc]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  async function run(v: Vendor, action: string) {
    if (pending) return;
    wait(v.key);
    fail("");
    try {
      const data = await api("official/" + action, {
        key: v.key,
        commit: v.commit,
        ticket: modal?.diff?.ticket,
      });
      if (action === "browse") {
        query("");
        set({ v, rows: data });
        return;
      }
      if (data.ticket) {
        set({ v, diff: data });
        return;
      }
      set(undefined);
      await refresh();
      notice(
        v.name +
          " · " +
          (data.same
            ? "已是最新版本"
            : action === "lock"
              ? v.locked
                ? "已解除锁定"
                : "已锁定当前版本"
              : action === "enable"
                ? "已启用，可在技能市场选装"
                : action === "disable"
                  ? "已停用，已安装的技能仍保留"
                  : "目录已更新，已安装版本保持不变"),
      );
    } catch (e) {
      fail(e instanceof Error ? e.message : "操作未完成");
    } finally {
      wait("");
    }
  }
  function close() {
    if (!pending) {
      set(undefined);
      fail("");
    }
  }
  const v = modal?.v;
  const results =
    modal?.rows?.filter((x) =>
      (x.name + " " + x.desc).toLowerCase().includes(term.trim().toLowerCase()),
    ) || [];
  const external = (v: Vendor) => "https://github.com/" + v.repo;
  return (
    <section className="vendors">
      <div className="heading">
        <div className="headtitle">
          <h1>官方来源</h1>
          <span className="counter">{sources.length}</span>
        </div>
        <div className="tabs">
          {["全部", "已启用", "未启用"].map((t) => (
            <button
              className={filter === t ? "active" : ""}
              key={t}
              onClick={() => choose(t)}
            >
              {t}
            </button>
          ))}
        </div>
      </div>
      <div className="vnote">
        <ShieldCheck size={25} />
        <div>
          <b>
            已启用 {active.length} / {sources.length} 个来源
          </b>
          <small>可离线预览。启用时下载指定版本，安装技能前仍需确认。</small>
        </div>
        <span>
          <Layers size={16} />
          {sources.reduce((a, v) => a + v.count, 0)} 个技能条目
        </span>
      </div>
      {error && !modal && (
        <div className="errorline" role="alert">
          {error}
        </div>
      )}
      <div className="cards vendorGrid">
        {shown.map((v) => (
          <article
            key={v.key}
            className={"vendorTile " + (v.enabled ? "enabled" : "")}
            data-source={v.key}
          >
            <div className="cardhead">
              <Brand id={v.key} />
              <div className="cardtitles">
                <b>
                  {v.name}
                  <BadgeCheck size={16} aria-label="厂商公开仓库" />
                </b>
                <a href={external(v)} target="_blank" rel="noreferrer">
                  {v.repo} <ArrowUpRight size={12} />
                </a>
              </div>
              <span className="vcount">{v.count} 项</span>
            </div>
            <p className="descr">{v.desc}</p>
            <div className="vversion">
              <a
                href={external(v) + "/tree/" + v.commit}
                target="_blank"
                rel="noreferrer"
                title={v.commit}
              >
                {v.commit.slice(0, 8)}
              </a>
              {v.enabled ? (
                <span>
                  <Check size={13} />
                  已启用
                </span>
              ) : v.cached ? (
                "已缓存"
              ) : (
                "待下载"
              )}
              {v.cached && (
                <button
                  className="bare"
                  title={v.locked ? "解除版本锁定" : "锁定当前版本"}
                  aria-label={(v.locked ? "解锁 " : "锁定 ") + v.name}
                  disabled={!!pending}
                  onClick={() => run(v, "lock")}
                >
                  {v.locked ? (
                    <LockKeyhole size={15} />
                  ) : (
                    <LockKeyholeOpen size={15} />
                  )}
                </button>
              )}
            </div>
            <div className="vcontrols">
              <button
                className="link"
                disabled={!!pending}
                onClick={() => run(v, "browse")}
              >
                预览目录
                <ChevronRight size={14} />
              </button>
              {pending === v.key ? (
                <span className="vbusy">
                  <LoaderCircle className="spin" size={15} />
                  处理中
                </span>
              ) : v.enabled ? (
                <>
                  <button
                    className="bare"
                    title={v.locked ? "已锁定版本" : "检查更新"}
                    disabled={!!pending || v.locked}
                    aria-label={"检查更新 " + v.name}
                    onClick={() => run(v, "check")}
                  >
                    <RefreshCw size={15} />
                  </button>
                  <button
                    className="bare"
                    title="停用来源"
                    disabled={!!pending}
                    aria-label={"停用 " + v.name}
                    onClick={() => {
                      fail("");
                      set({ v, disable: true });
                    }}
                  >
                    <Power size={15} />
                  </button>
                  <button
                    className="smalladd"
                    disabled={!!pending}
                    onClick={() => open(v.key)}
                  >
                    浏览技能
                  </button>
                </>
              ) : (
                <button
                  className="smalladd"
                  disabled={!!pending}
                  onClick={() => run(v, "enable")}
                >
                  {!v.cached && <Download size={14} />}启用来源
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
      {!shown.length && (
        <div className="mini-empty">
          <Search />
          没有匹配的来源
        </div>
      )}
      <div className="vfoot">
        标记表示仓库归属已核对。厂商仓库也可能包含社区贡献和外部工具，请在使用前检查上游文件。
      </div>
      {modal && v && (
        <Dialog label="官方来源详情" close={close}>
          <div className="cardhead">
            <Brand id={v.key} />
            <div>
              <h2>{v.name}</h2>
              <small>
                {v.repo} · {v.commit.slice(0, 8)}
              </small>
            </div>
          </div>
          {modal.rows ? (
            <>
              <label className="field">
                <input
                  placeholder="搜索名称或中文介绍"
                  value={term}
                  onChange={(e) => query(e.target.value)}
                />
              </label>
              <small>
                匹配 {results.length} 项
                {v.duplicates
                  ? " · 已合并 " + v.duplicates + " 个重复入口"
                  : ""}
                {v.skipped ? " · 跳过 " + v.skipped + " 项非标准格式" : ""}
              </small>
              <div className="vbrowse">
                {results.map((x) => (
                  <a
                    key={x.path}
                    href={
                      external(v) +
                      "/blob/" +
                      v.commit +
                      "/" +
                      x.path.split("/").map(encodeURIComponent).join("/")
                    }
                    target="_blank"
                    rel="noreferrer"
                  >
                    <div>
                      <b>{x.name}</b>
                      <small>{x.desc}</small>
                    </div>
                    <span className="tag">{compat(x)}</span>
                    <ArrowUpRight size={14} />
                  </a>
                ))}
                {!results.length && <small>没有匹配的技能</small>}
              </div>
            </>
          ) : modal.disable ? (
            <>
              <h2>停用此来源？</h2>
              <p>
                市场将隐藏该来源。已安装的技能仍然可用，可在「已安装」中管理。下次启用会复用本地缓存。
              </p>
            </>
          ) : modal.diff ? (
            <>
              <h2>更新到 {modal.diff.commit.slice(0, 8)}</h2>
              <div className="vbrowse">
                {(["added", "changed", "removed"] as const).map((k, i) => (
                  <div className="vdiff" key={k}>
                    <b>
                      {["新增", "有改动", "移除"][i]} {modal.diff![k].length} 项
                    </b>
                    <small>{modal.diff![k].join("、")}</small>
                  </div>
                ))}
              </div>
              <p>仅更新目录。已安装的技能需在「可用更新」中单独升级。</p>
            </>
          ) : null}
          {error && (
            <div className="errorline" role="alert">
              {error}
            </div>
          )}
          <div className="buttons">
            <button className="secondary" disabled={!!pending} onClick={close}>
              取消
            </button>
            <button
              className={modal.disable ? "danger" : "primary"}
              disabled={!!pending}
              onClick={() =>
                modal.rows && v.enabled
                  ? open(v.key)
                  : run(
                      v,
                      modal.disable
                        ? "disable"
                        : modal.diff
                          ? "apply"
                          : "enable",
                    )
              }
            >
              {pending
                ? "处理中…"
                : modal.disable
                  ? "确认停用"
                  : modal.diff
                    ? "确认更新"
                    : v.enabled
                      ? "浏览技能"
                      : "启用来源"}
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
