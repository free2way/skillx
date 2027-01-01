import React, { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpCircle,
  CircleCheck,
  Clock3,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  TriangleAlert,
} from "lucide-react";
import { api, desktop, Dialog } from "./shared";
import "./skill-updates.css";

type Version = { version: string; hash: string; changed?: number };
type Row = {
  key: string;
  id: string;
  name: string;
  source: string;
  location: string;
  current: Version;
  target: Version | null;
  history: Version[];
  blocked: string;
  reason: string;
};
type Report = {
  revision: string;
  auto: boolean;
  checking: boolean;
  progress: string;
  rows: Row[];
  sources: {
    key: string;
    name: string;
    state: string;
    message: string;
    checked: number;
  }[];
};
const date = (n: number) =>
  new Date(n * 1000).toLocaleString("zh-CN", {
    month: "numeric",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
const label = (v: Version) => v.version + " · " + v.hash.slice(0, 8);

export function useSkillUpdates(catalog: unknown, active: boolean) {
  const [report, set] = useState<Report>(),
    [error, fail] = useState("");
  const serial = useRef(0);
  async function read(op = "status", body = {}) {
    const ticket = ++serial.current;
    try {
      const next = await api("skills/" + op, body);
      if (ticket === serial.current) {
        set(next);
        fail("");
      }
    } catch (e) {
      if (ticket === serial.current) fail((e as Error).message);
    }
  }
  useEffect(() => {
    if (catalog) void read(desktop ? "auto" : "status");
  }, [catalog]);
  useEffect(() => {
    if (active) void read();
  }, [active]);
  useEffect(() => {
    if (!desktop) return;
    const id = setInterval(() => void read("auto"), 3600000);
    return () => clearInterval(id);
  }, []);
  useEffect(() => {
    if (!report?.checking) return;
    const id = setInterval(() => void read(), 1300);
    return () => clearInterval(id);
  }, [report?.checking]);
  return { report, error, read };
}

export function SkillUpdates({
  state,
  search,
  refresh,
  market,
}: {
  state: ReturnType<typeof useSkillUpdates>;
  search: string;
  refresh: () => Promise<void>;
  market: () => void;
}) {
  const { report: r, error, read } = state;
  const [tab, mode] = useState(0),
    [folder, setFolder] = useState(""),
    [chosen, pick] = useState<string[]>([]),
    [versions, choose] = useState<Record<string, string>>({});
  const [confirm, setConfirm] = useState(false),
    [busy, wait] = useState(false),
    [problem, fail] = useState(""),
    [done, notify] = useState("");
  useEffect(() => {
    pick([]);
    choose({});
    setConfirm(false);
  }, [r?.revision, search, folder, tab]);
  if (!r)
    return (
      <div className="empty">
        {error || "正在读取安装记录…"}
        {error && (
          <button className="secondary" onClick={() => read()}>
            重试
          </button>
        )}
      </div>
    );
  const pending = r.rows.filter((x) => x.target),
    history = r.rows.filter((x) => x.history.length),
    rollback = tab === 1,
    action = rollback ? "回滚" : "升级";
  const groups = [pending, history, r.rows];
  const rows = groups[tab].filter(
    (x) =>
      (!folder || x.location === folder) &&
      [x.id, x.source, x.location]
        .join(" ")
        .toLowerCase()
        .includes(search.toLowerCase().trim()),
  );
  const available = rows.filter(
      (x) => !x.blocked && (rollback ? x.history.length : x.target),
    ),
    selected = available.filter((x) => chosen.includes(x.key));
  const target = (x: Row) =>
    rollback
      ? x.history.find((v) => v.hash === versions[x.key]) || x.history[0]
      : x.target!;
  const last = Math.max(0, ...r.sources.map((s) => s.checked)),
    errors = r.sources.filter((s) => s.state === "error").length;
  const inactive = busy || r.checking;
  async function apply() {
    wait(true);
    fail("");
    notify("");
    try {
      const res = await api("skills/apply", {
        revision: r!.revision,
        action: rollback ? "rollback" : "update",
        choices: selected.map((x) => ({ key: x.key, hash: target(x).hash })),
      });
      notify(
        "已" + action + " " + res.count + " 项。请在目标客户端重新打开会话。",
      );
      pick([]);
      await refresh();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      setConfirm(false);
      await read();
      wait(false);
    }
  }
  return (
    <section className="su">
      <div className="heading">
        <div className="headtitle">
          <h1>技能更新</h1>
        </div>
        <div className="buttons">
          <label title="仅在桌面应用运行时检查">
            <input
              type="checkbox"
              checked={r.auto}
              disabled={busy}
              onChange={(e) => read("settings", { auto: e.target.checked })}
            />
            桌面版每天自动检查
          </label>
          <button
            className="primary"
            disabled={inactive || !r.sources.some((s) => s.state !== "paused")}
            onClick={() => {
              fail("");
              notify("");
              void read("check");
            }}
          >
            <RefreshCw className={r.checking ? "spin" : ""} size={15} />
            {r.checking ? "正在检查" : "立即检查"}
          </button>
        </div>
      </div>
      <div className="suPanel suOverview">
        <div className="suIntro">
          <div className="suIcon">
            {r.checking ? (
              <Clock3 />
            ) : errors ? (
              <TriangleAlert />
            ) : pending.length ? (
              <ArrowUpCircle />
            ) : (
              <ShieldCheck />
            )}
          </div>
          <div>
            <h2>
              {r.checking
                ? "正在检查 " + r.progress
                : pending.length
                  ? pending.length + " 项可升级"
                  : !r.rows.length
                    ? "尚未安装技能"
                    : errors
                      ? "部分来源未能完成检查"
                      : last
                        ? "暂无可用升级"
                        : "检查已安装技能的版本"}
            </h2>
            <small>
              {r.rows.length} 个安装记录 · {r.sources.length} 个来源 ·{" "}
              {last ? "上次检查 " + date(last) : "尚未联网检查"}
            </small>
          </div>
        </div>
        {r.sources.length > 0 && (
          <div className="suSources">
            {r.sources.map((s) => (
              <span
                key={s.key}
                title={s.checked ? date(s.checked) : s.message}
                className={s.state}
              >
                {s.state === "ok" ? (
                  <CircleCheck size={14} />
                ) : s.state === "error" ? (
                  <TriangleAlert size={14} />
                ) : (
                  <Clock3 size={14} />
                )}
                {s.name} <span>{s.message}</span>
              </span>
            ))}
          </div>
        )}
        <div className="suNote">
          自动检查只缓存候选版本。Cursor
          与自定义仓库按套件比对，共享文件变化时，多个技能可能同时出现更新。
        </div>
      </div>
      {(error || problem || done) && (
        <p role="status" className={error || problem ? "suError" : "suDone"}>
          {error || problem || done}
        </p>
      )}
      <div className="suBar">
        <div className="suTabs">
          {["可升级", "版本回滚", "全部安装"].map((title, i) => (
            <button
              key={title}
              aria-pressed={tab === i}
              onClick={() => mode(i)}
            >
              {title}
              <b>{groups[i].length}</b>
            </button>
          ))}
        </div>
        <select
          aria-label="筛选安装位置"
          value={folder}
          onChange={(e) => setFolder(e.target.value)}
        >
          <option value="">所有安装位置</option>
          {Array.from(new Set(r.rows.map((x) => x.location))).map((path) => (
            <option key={path}>{path}</option>
          ))}
        </select>
      </div>
      <div className="suPanel">
        {rows.length ? (
          <>
            <div className="suTools">
              <label>
                <input
                  type="checkbox"
                  disabled={inactive || !available.length}
                  checked={
                    !!available.length && selected.length === available.length
                  }
                  onChange={(e) =>
                    pick(e.target.checked ? available.map((x) => x.key) : [])
                  }
                />
                全选可{action}项
              </label>
              <button
                className="primary"
                disabled={inactive || !selected.length}
                onClick={() => setConfirm(true)}
              >
                {rollback ? (
                  <RotateCcw size={15} />
                ) : (
                  <ArrowUpCircle size={15} />
                )}
                {action}所选（{selected.length}）
              </button>
            </div>
            {rows.map((x) => (
              <div
                key={x.key}
                className={"suRow" + (chosen.includes(x.key) ? " picked" : "")}
              >
                <input
                  aria-label={"选择 " + x.name + " " + x.location}
                  type="checkbox"
                  checked={chosen.includes(x.key)}
                  disabled={inactive || !!x.blocked || !target(x)}
                  onChange={(e) =>
                    pick(
                      e.target.checked
                        ? [...chosen, x.key]
                        : chosen.filter((k) => k !== x.key),
                    )
                  }
                />
                <div>
                  <b>{x.name}</b>
                  <small>
                    {x.source} · {x.location}
                  </small>
                </div>
                <div className="suVersions">
                  <code title={x.current.hash}>{label(x.current)}</code>
                  {x.blocked ? (
                    <span className="suError">{x.blocked}</span>
                  ) : target(x) ? (
                    <>
                      <ArrowRight size={15} />
                      {rollback ? (
                        <select
                          aria-label={"回滚版本 " + x.name}
                          value={target(x).hash}
                          onChange={(e) =>
                            choose({ ...versions, [x.key]: e.target.value })
                          }
                        >
                          {x.history.map((v) => (
                            <option key={v.hash} value={v.hash}>
                              {label(v)}
                              {v.changed ? " · " + date(v.changed) : ""}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <code className="suNew" title={target(x).hash}>
                          {label(target(x))}
                        </code>
                      )}
                    </>
                  ) : (
                    <span>{x.reason}</span>
                  )}
                </div>
              </div>
            ))}
          </>
        ) : (
          <div className="suEmpty">
            <ShieldCheck size={28} />
            <b>
              {!r.rows.length
                ? "从技能市场安装第一项技能"
                : folder || search
                  ? "没有符合筛选条件的安装记录"
                  : rollback
                    ? "升级后可在这里选择历史版本"
                    : "暂无可升级项"}
            </b>
            {!r.rows.length ? (
              <button className="secondary" onClick={market}>
                浏览技能市场
              </button>
            ) : (
              tab !== 2 && (
                <button className="secondary" onClick={() => mode(2)}>
                  查看全部安装
                </button>
              )
            )}
          </div>
        )}
      </div>
      {confirm && (
        <Dialog
          label={"确认" + action}
          close={() => {
            if (!busy) setConfirm(false);
          }}
        >
          <h2>
            确认{action} {selected.length} 项
          </h2>
          <p>
            {rollback
              ? "将使用本机缓存恢复选中的历史版本，当前版本也会保留。"
              : "将同步所选来源的技能目录，只切换下列安装入口。请先确认你信任这些来源及其脚本。"}
          </p>
          <div className="suConfirm">
            {selected.map((x) => (
              <div key={x.key}>
                <b>{x.name}</b> · {x.source}
                <small>{x.location}</small>
                <code>
                  {label(x.current)} → {label(target(x))}
                </code>
              </div>
            ))}
          </div>
          <div className="buttons">
            <button
              className="secondary"
              disabled={busy}
              onClick={() => setConfirm(false)}
            >
              取消
            </button>
            <button className="primary" disabled={inactive} onClick={apply}>
              {busy ? "处理中…" : "确认" + action}
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
