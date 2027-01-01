import React from "react";
import { logos } from "./logos";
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
