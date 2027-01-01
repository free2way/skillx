import React, { useEffect, useRef, useState } from "react";
import {
  ArrowUpCircle,
  ArrowUpRight,
  CheckCircle2,
  Download,
  LoaderCircle,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { api, Dialog, desktop } from "./shared";
import "./updates.css";

const pending: Record<string, string> = {
  checking: "正在检查 GitHub Releases",
  downloading: "正在下载安装包",
  verifying: "正在校验文件和签名",
  preparing: "正在准备升级",
  restarting: "即将重启 skillX",
};
const releases = "https://github.com/free2way/skillx/releases";
type State = {
  auto: boolean;
  current: string;
  latest?: string;
  checked: number;
  newer?: boolean;
  phase: string;
  received: number;
  size?: number;
  notes?: string;
  link?: string;
  reason: string;
  error: string;
};
const mib = (size: number) => (size / 1048576).toFixed(1) + " MiB";
function summary(notes: string) {
  const body = notes
    .split(/##+ (?:本次更新|本版新增|更新内容)\s*/)
    .pop()!
    .split(/\n##|\n```/)[0];
  return body
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*`#]/g, "")
    .replace(/^- /gm, "• ")
    .trim()
    .slice(0, 700);
}
export function Updates() {
  const [state, set] = useState<State>(),
    [open, show] = useState(false),
    [error, fail] = useState("");
  const seq = useRef(0);
  async function request(action: string, params: object = {}) {
    const id = ++seq.current;
    try {
      const next: State = await api("update/" + action, params);
      if (id === seq.current) {
        set(next);
        fail("");
      }
    } catch (e) {
      if (id === seq.current) {
        fail((e as Error).message);
        if (action === "status")
          set((old) => old && { ...old, phase: "error" });
      }
    }
  }
  const phase = state?.phase || "idle",
    busy = !!pending[phase],
    installing = busy && phase !== "checking";
  useEffect(() => {
    void request(desktop ? "auto" : "status");
    const tick = desktop
      ? window.setInterval(() => void request("auto"), 3600000)
      : undefined;
    return () => window.clearInterval(tick);
  }, []);
  useEffect(() => {
    const check = () => {
      if (!busy) {
        show(true);
        void request("check");
      }
    };
    const restored = () => void request("status");
    window.addEventListener("backup-restored", restored);
    window.addEventListener("check-updates", check);
    return () => {
      window.removeEventListener("check-updates", check);
      window.removeEventListener("backup-restored", restored);
    };
  }, [busy]);
  useEffect(() => {
    if (!busy || phase === "restarting") return;
    const poll = window.setTimeout(() => void request("status"), 550);
    return () => window.clearTimeout(poll);
  }, [state]);
  const available = phase === "available",
    latest = state?.latest;
  const canUpgrade = available && !state?.reason && desktop;
  const title =
    pending[phase] ||
    (phase === "error"
      ? "未能完成更新"
      : available
        ? "发现新版本 v" + latest
        : phase === "current"
          ? "已是最新版本"
          : "检查软件更新");
  const percent = state?.size
    ? Math.min(100, Math.floor((100 * state.received) / state.size))
    : 0;
  return (
    <>
      <button
        aria-label="软件更新"
        className={"bare updateButton" + (available ? " hasUpgrade" : "")}
        title={available ? "可升级到 v" + latest : "软件更新"}
        onClick={() => {
          show(true);
          if (!state || phase === "idle") void request("check");
        }}
      >
        {busy ? (
          <LoaderCircle className="spin" size={19} />
        ) : (
          <ArrowUpCircle size={20} />
        )}
        {available && <span>新版本</span>}
      </button>
      {open && (
        <Dialog
          close={() => {
            if (!installing) show(false);
          }}
          label="软件更新"
        >
          <div className="updatePanel">
            <h2>软件更新</h2>
            <div className="updateIntro">
              <img src="/mark.svg" alt="" width="48" height="48" />
              <div>
                <b>{title}</b>
                <small>
                  skillX {state && "v" + state.current} ·{" "}
                  {desktop ? "macOS" : "源码版"}
                </small>
              </div>
              {phase === "current" && <CheckCircle2 size={23} />}
            </div>
            {installing && (
              <div className="updateProgress">
                <progress
                  max={100}
                  value={phase === "downloading" ? percent : undefined}
                />
                <small>
                  {phase === "downloading"
                    ? mib(state!.received) +
                      " / " +
                      mib(state!.size || 0) +
                      " · " +
                      percent +
                      "%"
                    : "请保持应用打开，完成后将自动重启。"}
                </small>
              </div>
            )}
            {available && (
              <div className="updateNotes">
                <b>版本说明</b>
                <p>
                  {summary(state?.notes || "") || "请查看 GitHub 发布说明。"}
                </p>
              </div>
            )}
            {(error || state?.error) && (
              <p className="errorline" role="alert">
                {error || state?.error}
              </p>
            )}
            {state?.reason && !busy && <p>{state.reason}</p>}
            {canUpgrade && (
              <div className="updateSafety">
                <ShieldCheck size={18} />
                <span>
                  下载 {mib(state!.size!)}
                  ，核对发布签名后替换并重启应用。请先保存工作，技能和设置会保留。
                </span>
              </div>
            )}
            {desktop && (
              <label className="updateSwitch">
                每天自动检查更新
                <input
                  type="checkbox"
                  checked={state?.auto ?? true}
                  disabled={busy || !state}
                  onChange={(e) =>
                    void request("settings", { auto: e.target.checked })
                  }
                />
              </label>
            )}
            <div className="updateTime">
              <span>
                {state?.checked
                  ? "上次检查 " +
                    new Date(state.checked * 1000).toLocaleString("zh-CN", {
                      hour12: false,
                    })
                  : "尚未检查"}
              </span>
              <a
                href={state?.link || releases}
                target="_blank"
                rel="noreferrer"
              >
                GitHub Releases <ArrowUpRight size={14} />
              </a>
            </div>
            <div className="buttons">
              <button
                className={available ? "secondary" : "primary"}
                disabled={busy}
                onClick={() => void request("check")}
              >
                <RefreshCw />
                检查更新
              </button>
              {canUpgrade ? (
                <button
                  className="primary"
                  onClick={() => void request("install", { version: latest })}
                >
                  <Download />
                  一键升级并重启
                </button>
              ) : (
                available && (
                  <a
                    className="primary"
                    target="_blank"
                    rel="noreferrer"
                    href={state!.link}
                  >
                    <Download />
                    前往下载
                  </a>
                )
              )}
            </div>
          </div>
        </Dialog>
      )}
    </>
  );
}
