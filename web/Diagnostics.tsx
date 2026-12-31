import React, { useState } from "react";
import {
  Activity,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  Folder,
  Globe2,
  LoaderCircle,
  Plug,
  RefreshCw,
  ShieldCheck,
  Terminal,
  Wrench,
} from "lucide-react";
import { api, Dialog } from "./shared";
import { Brand } from "./Official";
import "./diagnostics.css";

const labels = {
  found: "已识别",
  absent: "未列出",
  missing: "缺少 CLI",
  auth: "需要认证",
  unknown: "未验证",
};
const brands = {
  codex: "openai",
  agy: "google",
  cursor: "cursor",
  claude: "anthropics",
};
type Platform = {
  host: keyof typeof brands;
  title: string;
  result: keyof typeof labels;
  evidence: string;
  state: string;
  detail: string;
  path: string;
  related: string[];
  mcp?: string;
  fixes: string[];
  ticket?: string;
};
type Report = {
  checked: number;
  platforms: Platform[];
  deps: {
    name: string;
    reason: string;
    path: string;
    ticket?: string;
    package?: string;
  }[];
  notes: string[];
  mcp: boolean;
};
type Props = {
  items: {
    id: string;
    title: string;
    name: string;
    source: string;
    version: string;
    desc: string;
  }[];
  selected: string;
  project: string;
  revision: string;
  scope: () => void;
  services: () => void;
  refresh: () => Promise<void>;
};
export function Diagnostics({
  items,
  selected,
  project,
  revision,
  scope,
  services,
  refresh,
}: Props) {
  const [id, choose] = useState(selected);
  const skill = items.find((s) => s.id === id) || items[0];
  return (
    <div className="dx">
      <div className="heading">
        <div className="headtitle">
          <h1>兼容性检测</h1>
          <span className="counter">4 个平台</span>
        </div>
        <button className="secondary" onClick={scope}>
          {project ? <Folder /> : <Globe2 />}
          {project ? "当前项目" : "全局目录"}
          <ChevronDown />
        </button>
      </div>
      {skill ? (
        <Check
          key={JSON.stringify([skill.id, project, revision])}
          {...{ items, skill, project, revision, choose, services, refresh }}
        />
      ) : (
        <div className="empty">
          没有匹配的技能，请修改顶部搜索词或启用来源。
        </div>
      )}
    </div>
  );
}

function Check({
  items,
  skill,
  project,
  revision,
  choose,
  services,
  refresh,
}: Omit<Props, "selected" | "scope"> & {
  skill: Props["items"][number];
  choose: (s: string) => void;
}) {
  const [report, set] = useState<Report>(),
    [busy, work] = useState(""),
    [error, fail] = useState(""),
    [message, done] = useState(""),
    [pkg, confirm] = useState<{ ticket: string; name: string }>();
  async function run(ticket?: string) {
    fail("");
    done("");
    confirm(undefined);
    work(ticket ? "正在修复" : "正在检测");
    try {
      if (ticket) {
        await api("repair", { ticket });
        done("已完成修复，正在复检");
        work("正在复检");
        set(undefined);
        await refresh();
      }
      const data = await api("check", { id: skill.id, project, revision });
      set(data);
      if (ticket) done("已完成修复和复检，请查看最新结果。");
    } catch (e) {
      fail((e as Error).message);
      set(undefined);
      done("");
    } finally {
      work("");
    }
  }
  return (
    <>
      <div className="dxHero">
        <div className="dxPick">
          <label htmlFor="dxSkill">选择技能 · 可用顶部搜索缩小范围</label>
          <div>
            <select
              id="dxSkill"
              value={skill.id}
              disabled={!!busy}
              onChange={(e) => choose(e.target.value)}
            >
              {items.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name} {s.title === s.name ? "" : " · " + s.title}　/　
                  {s.source}
                </option>
              ))}
            </select>
            <ChevronDown size={18} />
          </div>
        </div>
        <button disabled={!!busy} className="primary" onClick={() => run()}>
          {busy ? (
            <LoaderCircle className="spin" />
          ) : report ? (
            <RefreshCw />
          ) : (
            <Activity />
          )}
          {busy || (report ? "重新检测" : "开始检测")}
        </button>
        <div className="dxDesc">
          {skill.desc} <span>版本 {skill.version}</span>
          {project && <div>目标项目　{project}</div>}
        </div>
      </div>
      <div className="dxInfo">
        <ShieldCheck size={17} />
        仅在临时目录加载
        SKILL.md，不发送任务或运行技能脚本。客户端识别与实际安装状态分开显示。
      </div>
      <div role="status">
        {error && <p className="warn">{error}</p>}
        {message && <p className="dxGood">{message}</p>}
      </div>
      {!report ? (
        <div className="dxStart">
          <div>
            {Object.values(brands).map((id) => (
              <Brand id={id} key={id} />
            ))}
          </div>
          <h3>{busy || "检测这台电脑上的四个客户端"}</h3>
          <p>
            {busy
              ? "请稍候，正在核对安装入口、依赖和客户端列表。"
              : "检测后可按平台补齐入口和关联技能，已有文件会受到保护。"}
          </p>
        </div>
      ) : (
        <>
          <div className="dxSection">
            <h3>
              客户端识别{" "}
              <small>
                {report.platforms.filter((p) => p.result === "found").length} /
                4
              </small>
            </h3>
            <span>
              {new Date(report.checked * 1000).toLocaleTimeString("zh-CN", {
                hour12: false,
              })}{" "}
              检测
            </span>
          </div>
          <div className="dxGrid">
            {report.platforms.map((p) => (
              <article key={p.host} data-client={p.host}>
                <div className="dxTitle">
                  <Brand id={brands[p.host]} />
                  <strong>{p.title}</strong>
                  <span className={"dxBadge " + p.result}>
                    {labels[p.result]}
                  </span>
                </div>
                <div className="dxEvidence">{p.evidence}</div>
                <div className="dxLine">
                  <div>
                    <b
                      className={
                        p.state === "ok"
                          ? "dxGood"
                          : p.state === "blocked"
                            ? "warn"
                            : ""
                      }
                    >
                      {p.detail}
                    </b>
                    <code>{p.path}</code>
                  </div>
                  {p.ticket && (
                    <button
                      className="secondary"
                      disabled={!!busy}
                      onClick={() => run(p.ticket)}
                    >
                      <Wrench />
                      一键修复
                    </button>
                  )}
                </div>
                {p.mcp && <p>{p.mcp}</p>}
                {p.related.length > 0 && (
                  <details>
                    <summary>关联技能 · {p.related.length}</summary>
                    {p.related.map((r) => (
                      <p key={r}>{r}</p>
                    ))}
                  </details>
                )}
                {p.ticket && (
                  <div className="dxPlan">
                    将补齐 {p.fixes.map((x) => x.split("/").pop()).join("、")}
                    {p.result === "missing"
                      ? " · 不安装客户端"
                      : p.result === "auth"
                        ? " · 需另行登录"
                        : ""}
                  </div>
                )}
              </article>
            ))}
          </div>
          <div className="dxSection">
            <h3>
              依赖检查 <small>{report.deps.length} 个命令</small>
            </h3>
            {report.mcp && (
              <button className="secondary" onClick={services}>
                <Plug />
                管理 MCP 服务
              </button>
            )}
          </div>
          <div className="dxDeps">
            {report.deps.map((d) => (
              <div className="dxTool" key={d.name}>
                <Terminal size={17} />
                <b>{d.name}</b>
                <span>{d.reason}</span>
                <code>{d.path || "未在常用目录找到"}</code>
                {d.ticket && d.package ? (
                  <button
                    className="secondary"
                    disabled={!!busy}
                    onClick={() =>
                      confirm({ ticket: d.ticket!, name: d.package! })
                    }
                  >
                    <Wrench />
                    安装工具
                  </button>
                ) : d.path ? (
                  <CheckCircle2 className="dxGood" size={17} />
                ) : (
                  <span className="warn">手动检查</span>
                )}
              </div>
            ))}
            {!report.deps.length && (
              <p>未识别到已知的外部命令，请核对技能原文。</p>
            )}
            {report.notes.map((note) => (
              <p key={note}>
                <CircleAlert size={15} />
                {note}
              </p>
            ))}
          </div>
          <p className="dxInfo">
            命令检查只核对文件和执行权限。示例命令可能是可选项，具体版本、登录状态和实际业务流程仍需确认。
          </p>
        </>
      )}
      {pkg && (
        <Dialog label="确认安装工具" close={() => confirm(undefined)}>
          <h2>安装 {pkg.name}</h2>
          <p>
            Homebrew
            将联网下载并安装软件及其依赖。这会修改本机环境，无法通过卸载技能撤销。请先确认此工具确实需要。
          </p>
          <pre>brew install --formula {pkg.name}</pre>
          <div className="buttons">
            <button className="secondary" onClick={() => confirm(undefined)}>
              取消
            </button>
            <button className="primary" onClick={() => run(pkg.ticket)}>
              确认安装工具
            </button>
          </div>
        </Dialog>
      )}
    </>
  );
}
