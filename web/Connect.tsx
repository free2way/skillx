import React, { useState, useEffect, useRef } from "react";
import {
  Plus,
  Server,
  Globe2,
  TerminalSquare,
  Github,
  GitBranch,
  ChevronRight,
  ChevronLeft,
  ArrowUpRight,
  RefreshCw,
  Trash2,
  Pencil,
  Pause,
  Play,
  Info,
  PlugZap,
  Check,
  Folder,
  ShieldCheck,
  Search,
  Blocks,
  LoaderCircle,
} from "lucide-react";
import { api, Dialog } from "./shared";
import { AuthPicker, Probe } from "./Auth";
import "./connect.css";

const hosts = {
  codex: "Codex",
  agy: "Antigravity",
  cursor: "Cursor",
  claude: "Claude Code",
};
const ops = {
  add: "添加",
  edit: "保存修改",
  pause: "停用",
  resume: "启用",
  delete: "移除",
};
const states = {
  active: "已配置",
  paused: "已停用",
  external: "外部配置",
  changed: "外部已修改",
};
type Service = {
  needsAuth?: boolean;
  auth?: string;
  name: string;
  transport: string;
  url?: string;
  command?: string;
  args?: string[];
  status: keyof typeof states;
};
type Preset = {
  commit: string;
  name: string;
  url: string;
  source: string;
  title: string;
  extra: boolean;
};
type Op = keyof typeof ops;
type Review = {
  preview: string;
  ticket: string;
  path: string;
  active: boolean;
};
type ScanRow = {
  index: number;
  name: string;
  desc: string;
  path: string;
  scripts: boolean;
  count: number;
};
export type Repo = {
  pending?: boolean;
  auth?: string;
  plugin: string;
  repo: string;
  folder: string;
  branch: string;
  commit: string;
  paths: string[];
};
type Scan = {
  ticket: string;
  repo: string;
  commit: string;
  items: ScanRow[];
  skipped: number;
};
type Props = {
  search: string;
  project: string;
  repos: Repo[];
  commit?: string;
  refresh: () => Promise<void>;
  notice: (s: string) => void;
  open: (p: string) => void;
};
function msg(e: unknown) {
  return e instanceof Error ? e.message : "操作失败，请重试";
}
function Pager({
  n,
  page,
  set,
}: {
  n: number;
  page: number;
  set: (i: number) => void;
}) {
  return n > 12 ? (
    <div className="pages">
      共 {n} 项
      <button
        className="bare"
        aria-label="上一页"
        disabled={!page}
        onClick={() => set(page - 1)}
      >
        <ChevronLeft />
      </button>
      {page + 1} / {Math.ceil(n / 12)}
      <button
        className="bare"
        aria-label="下一页"
        disabled={(page + 1) * 12 >= n}
        onClick={() => set(page + 1)}
      >
        <ChevronRight />
      </button>
    </div>
  ) : null;
}
export function Services({ search, project, refresh, notice, commit }: Props) {
  const [host, setHost] = useState<keyof typeof hosts>("codex"),
    [local, setLocal] = useState(false),
    [data, setData] = useState<{
      items: Service[];
      path: string;
      displayPath: string;
    }>(),
    [library, setLibrary] = useState<Preset[]>([]),
    [error, setError] = useState(""),
    [busy, wait] = useState(false),
    [page, setPage] = useState(0);
  const [draft, setDraft] = useState<Service>(),
    [op, setOp] = useState<Op>("add"),
    [review, setReview] = useState<Review>(),
    [extra, setExtra] = useState(false),
    [formError, setFormError] = useState("");
  const [checking, check] = useState<Service>();
  const target = { host, project: local ? project : "" };
  const seq = useRef(0);
  async function load() {
    const t = ++seq.current;
    setError("");
    setData(undefined);
    try {
      const r = await api("mcp/list", target);
      if (t === seq.current) setData(r);
    } catch (e) {
      if (t === seq.current) setError(msg(e));
    }
  }
  useEffect(() => {
    load();
  }, [host, local, project]);
  useEffect(() => {
    api("mcp/library")
      .then(setLibrary)
      .catch((e) => setError(msg(e)));
  }, [commit]);
  useEffect(() => {
    setPage(0);
  }, [search, commit]);
  function start(action: Op, entry?: Service, preset = false) {
    setFormError("");
    setExtra(preset);
    setOp(action);
    setReview(undefined);
    setDraft(
      entry || {
        name: "",
        transport: "http",
        url: "",
        command: "",
        args: [],
        status: "active",
      },
    );
  }
  async function submit() {
    if (!draft) return;
    wait(true);
    setFormError("");
    try {
      if (!review) {
        setReview(
          await api("mcp/preview", {
            ...target,
            ...draft,
            action: op,
            args: (draft.args || []).filter((a) => a !== ""),
          }),
        );
      } else {
        await api("mcp/apply", { ticket: review.ticket });
        setDraft(undefined);
        await load();
        await refresh();
        notice(
          "已" +
            ops[op] +
            " " +
            draft.name +
            "，请在客户端重新加载并检查连接。",
        );
      }
    } catch (e) {
      setFormError(msg(e));
      setReview(undefined);
    } finally {
      wait(false);
    }
  }
  function close() {
    if (!busy) setDraft(undefined);
  }
  async function choose() {
    try {
      await api("project");
      await refresh();
      setLocal(true);
    } catch (e) {
      setError(msg(e));
    }
  }
  const q = search.trim().toLowerCase();
  const matches = library.filter((a) =>
    [a.name, a.title, a.url].join(" ").toLowerCase().includes(q),
  );
  const active = (data?.items || []).filter((s) =>
    [s.name, s.url, s.command].join(" ").toLowerCase().includes(q),
  );
  const editing = op === "add" || op === "edit";
  return (
    <section className="connect">
      <div className="heading">
        <div className="headtitle">
          <h1>MCP 服务</h1>
        </div>
        <button
          className="primary"
          disabled={!data}
          onClick={() => start("add")}
        >
          <Plus />
          添加服务
        </button>
      </div>
      <div className="connect-panel">
        <div className="hostrow">
          <div className="tabs">
            {(Object.keys(hosts) as Array<keyof typeof hosts>).map((k) => (
              <button
                key={k}
                className={host === k ? "active" : ""}
                onClick={() => setHost(k)}
              >
                {hosts[k]}
              </button>
            ))}
          </div>
          <select
            aria-label="MCP 配置范围"
            className="selectbox"
            value={local ? "project" : "global"}
            onChange={(e) =>
              e.target.value === "global"
                ? setLocal(false)
                : project
                  ? setLocal(true)
                  : choose()
            }
          >
            <option value="global">全局配置</option>
            <option value="project">项目配置</option>
          </select>
          {local && (
            <button className="bare" aria-label="切换项目" onClick={choose}>
              <Folder size={17} />
            </button>
          )}
          <button className="bare" aria-label="重新读取配置" onClick={load}>
            <RefreshCw size={16} />
          </button>
        </div>
        {error && <div className="errorline">{error}</div>}
        {data && (
          <>
            <div className="configpath" title={data.path}>
              <Folder size={15} />
              {data.displayPath}
            </div>
            {!active.length && (
              <div className="mini-empty">
                <PlugZap />
                <span>
                  {q
                    ? "未匹配到已配置的服务"
                    : "此位置尚无服务，可从下方目录添加。"}
                </span>
              </div>
            )}
            {active.map((s) => (
              <div className="serviceRow" key={s.name}>
                <span
                  className={"tile " + (s.transport === "stdio" ? "t1" : "t2")}
                >
                  {s.transport === "stdio" ? <TerminalSquare /> : <Globe2 />}
                </span>
                <div className="flextext">
                  <b>{s.name}</b>
                  {s.needsAuth && (
                    <span className="tag">请编辑并重新绑定凭据</span>
                  )}
                  {s.auth && <span className="tag">已关联凭据</span>}
                  <small>
                    {s.url ||
                      s.command ||
                      (s.transport === "stdio" ? "本地进程" : "客户端管理")}
                  </small>
                </div>
                <span className={"statuslabel " + s.status}>
                  {states[s.status]}
                </span>
                {["active", "paused"].includes(s.status) && (
                  <div className="serviceActions">
                    <button className="secondary" onClick={() => check(s)}>
                      测试连接
                    </button>
                    <button
                      className="bare"
                      aria-label={"编辑 " + s.name}
                      title="编辑"
                      onClick={() => start("edit", s)}
                    >
                      <Pencil size={16} />
                    </button>
                    <button
                      className="bare"
                      aria-label={
                        (s.status === "paused" ? "启用 " : "停用 ") + s.name
                      }
                      title={s.status === "paused" ? "启用" : "停用"}
                      onClick={() =>
                        start(s.status === "paused" ? "resume" : "pause", s)
                      }
                    >
                      {s.status === "paused" ? (
                        <Play size={16} />
                      ) : (
                        <Pause size={16} />
                      )}
                    </button>
                    <button
                      className="bare"
                      aria-label={"移除 " + s.name}
                      title="移除"
                      onClick={() => start("delete", s)}
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>
                )}
              </div>
            ))}
          </>
        )}
        <div className="footnote">
          <ShieldCheck size={15} />
          外部配置只读。测试仅发起 MCP 握手，不会调用服务工具。
        </div>
      </div>
      <div className="subheading">
        <h2>服务目录</h2>
        <span className="counter">{matches.length}</span>
        <small>来自 cursor/plugins · HTTP</small>
      </div>
      <div className="cards">
        {matches.slice(page * 12, page * 12 + 12).map((p, i) => {
          const existing = data?.items.find((s) => s.name === p.name);
          const exists = !!existing;
          return (
            <div className="serviceCard" key={p.source + p.name}>
              <div className="cardhead">
                <span className={"tile t" + ((i * 3 + 2) % 7)}>
                  <Server size={21} />
                </span>
                <div className="cardtitles">
                  <b title={p.title}>{p.title}</b>
                  <small>{p.name}</small>
                </div>
              </div>
              <div className="hostname" title={p.url}>
                {p.url.split("/")[2]}
              </div>
              <div className="hostrow">
                <a
                  className="link"
                  href={
                    "https://github.com/cursor/plugins/tree/" +
                    p.commit +
                    "/third_party/" +
                    p.source
                  }
                  rel="noreferrer"
                  target="_blank"
                >
                  查看来源 <ArrowUpRight size={14} />
                </a>
                <button
                  className="smalladd"
                  disabled={!data || exists}
                  onClick={() =>
                    start(
                      "add",
                      {
                        name: p.name,
                        url: p.url,
                        status: "active",
                        transport: "http",
                      },
                      p.extra,
                    )
                  }
                >
                  {exists ? <Check /> : <Plus />}
                  {exists
                    ? existing?.url === p.url
                      ? "已添加"
                      : "名称占用"
                    : "添加"}
                </button>
              </div>
            </div>
          );
        })}
      </div>
      {!matches.length && (
        <div className="mini-empty">
          <Search />
          没有匹配的公开端点
        </div>
      )}
      <Pager n={matches.length} page={page} set={setPage} />
      {checking && (
        <Dialog close={() => check(undefined)} label="测试连接">
          <h2>测试连接 · {checking.name}</h2>
          <p>{checking.url || checking.command}</p>
          <Probe draft={checking} />
          <div className="buttons">
            <button className="secondary" onClick={() => check(undefined)}>
              完成
            </button>
          </div>
        </Dialog>
      )}
      {draft && (
        <Dialog close={close} label="MCP 服务设置">
          <h2>
            {review ? "确认" + ops[op] : op === "edit" ? "编辑" : ops[op]} MCP
            服务
          </h2>
          <small>
            {hosts[host]} · {local ? "项目" : "全局"} ·{" "}
            {review?.path || data?.displayPath}
          </small>
          {review ? (
            <>
              <div className="hint">
                <Info />
                {review.active
                  ? "将以下单项写入客户端配置。"
                  : op === "delete"
                    ? "将移除 skillX 的登记及其有效配置。"
                    : "该服务不写入客户端配置，保留在 skillX 中。"}
              </div>
              <pre>{review.preview}</pre>
            </>
          ) : editing ? (
            <>
              <label className="field">
                服务名称
                <input
                  disabled={op === "edit"}
                  value={draft.name}
                  onChange={(e) => setDraft({ ...draft, name: e.target.value })}
                  placeholder="my-server"
                />
              </label>
              <div className="tabs">
                {["http", "stdio"].map((t) => (
                  <button
                    key={t}
                    className={draft.transport === t ? "active" : ""}
                    onClick={() => setDraft({ ...draft, transport: t })}
                  >
                    {t === "http" ? "远程 HTTP" : "本地 stdio"}
                  </button>
                ))}
              </div>
              {draft.transport === "http" ? (
                <label className="field">
                  服务地址
                  <input
                    type="url"
                    placeholder="https://example.com/mcp"
                    value={draft.url || ""}
                    onChange={(e) =>
                      setDraft({ ...draft, url: e.target.value, auth: "" })
                    }
                  />
                </label>
              ) : (
                <>
                  <label className="field">
                    可执行程序
                    <input
                      value={draft.command || ""}
                      onChange={(e) =>
                        setDraft({ ...draft, command: e.target.value })
                      }
                      placeholder="例如 /usr/local/bin/node"
                    />
                  </label>
                  <label className="field">
                    参数，每行一个
                    <textarea
                      rows={3}
                      value={draft.args?.join("\n") || ""}
                      onChange={(e) =>
                        setDraft({ ...draft, args: e.target.value.split("\n") })
                      }
                    />
                  </label>
                </>
              )}
            </>
          ) : (
            <p>
              {draft.name} · {draft.url || draft.command}
            </p>
          )}
          {!review && editing && (
            <>
              {draft.transport === "http" && (
                <AuthPicker
                  scope="mcp"
                  url={draft.url}
                  id={draft.auth}
                  choose={(auth) => setDraft({ ...draft, auth })}
                />
              )}
              <Probe key={JSON.stringify(draft)} draft={draft} />
            </>
          )}
          {draft.transport === "http" && draft.auth && (
            <div className="hint">
              <ShieldCheck />
              客户端通过 skillX 的本地 stdio
              程序访问绑定地址。令牌不写入配置。移动应用后请重新保存服务。
            </div>
          )}
          {extra && !draft.auth && (
            <div className="errorline">
              此服务在上游带有额外认证要求。可绑定凭据，或在客户端完成 OAuth。
            </div>
          )}
          <div className="hint">
            <Info />
            {draft.transport === "stdio"
              ? "启用后，客户端可能自动执行该程序。只添加你信任的本地命令。"
              : "仅添加信任的地址。客户端可能与该服务共享工具调用数据。"}
            请勿在地址或命令中填写密钥。
            {local ? "项目配置可能被纳入版本控制。" : ""}
          </div>
          {formError && (
            <div className="errorline" role="alert">
              {formError}
            </div>
          )}
          <div className="buttons">
            <button
              className="secondary"
              disabled={busy}
              onClick={review ? () => setReview(undefined) : close}
            >
              {review ? "返回" : "取消"}
            </button>
            <button
              className={op === "delete" ? "danger" : "primary"}
              disabled={busy}
              onClick={submit}
            >
              {review ? "确认" + ops[op] : "预览变更"}
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}

export function Sources({ search, repos, refresh, notice, open }: Props) {
  const [reconnect, reconnectTo] = useState<Repo>();
  const [auth, selectAuth] = useState("");
  const [url, setUrl] = useState(""),
    [branch, setBranch] = useState(""),
    [folder, setFolder] = useState(""),
    [pending, setPending] = useState(false),
    [err, setErr] = useState(""),
    [scan, setScan] = useState<Scan>(),
    [ids, pick] = useState<number[]>([]),
    [remove, setRemove] = useState<Repo>(),
    [filter, setFilter] = useState(""),
    [page, setPage] = useState(0);
  async function read(r?: Repo) {
    setErr("");
    setPending(true);
    if (r) {
      setUrl(r.repo);
      selectAuth(r.auth || "");
      setBranch(r.branch);
      setFolder(r.folder);
    }
    try {
      const out: Scan = await api(
        "repos/preview",
        r
          ? { url: r.repo, branch: r.branch, folder: r.folder, auth: r.auth }
          : { url, branch, folder, auth },
      );
      setScan(out);
      setPage(0);
      setFilter("");
      pick(
        out.items
          .filter((s) => {
            const source =
              r ||
              (reconnect?.repo === url &&
              reconnect?.branch === branch &&
              reconnect?.folder === folder
                ? reconnect
                : undefined);
            return !source || source.paths.includes(s.path);
          })
          .map((s) => s.index),
      );
    } catch (e) {
      setErr(msg(e));
    } finally {
      setPending(false);
    }
  }
  async function confirm() {
    setErr("");
    setPending(true);
    try {
      const result = await api(
        remove ? "repos/remove" : "repos/import",
        remove ? { plugin: remove.plugin } : { ids, ticket: scan?.ticket },
      );
      await refresh();
      if (remove) {
        setRemove(undefined);
        notice("来源已移除，原有安装仍然保留。");
      } else {
        setScan(undefined);
        open(result.plugin);
        notice("已加入 " + ids.length + " 个技能，请选择需要安装的项目。");
      }
    } catch (e) {
      setErr(msg(e));
      setRemove(undefined);
    } finally {
      setPending(false);
    }
  }
  const found =
    scan?.items.filter((s) =>
      [s.name, s.desc, s.path]
        .join(" ")
        .toLowerCase()
        .includes(filter.toLowerCase()),
    ) || [];
  const chosen = scan?.items.filter((s) => ids.includes(s.index)) || [];
  const duplicate = chosen
    .filter((s, i) => chosen.findIndex((x) => x.name === s.name) !== i)
    .map((s) => s.name);
  const visible = repos.filter((s) =>
    s.repo.toLowerCase().includes(search.toLowerCase()),
  );
  return (
    <section className="connect">
      <div className="heading">
        <h1>GitHub 仓库</h1>
      </div>
      <div className="connect-panel importbox">
        <div className="cardhead">
          <span className="tile t2">
            <Github />
          </span>
          <div>
            <h2>导入 GitHub 仓库</h2>
            <small>
              支持公开与私有仓库。读取 SKILL.md 后，选择要导入的技能。
            </small>
          </div>
        </div>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            read();
          }}
        >
          <label className="field">
            仓库地址
            <input
              required
              value={url}
              disabled={pending}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="https://github.com/owner/repo 或 owner/repo"
            />
          </label>
          <div className="fieldrow">
            <label className="field">
              分支或标签
              <input
                value={branch}
                disabled={pending}
                onChange={(e) => setBranch(e.target.value)}
                placeholder="默认分支"
              />
            </label>
            <label className="field">
              子目录
              <input
                value={folder}
                disabled={pending}
                onChange={(e) => setFolder(e.target.value)}
                placeholder="可选，例如 skills"
              />
            </label>
          </div>
          <AuthPicker scope="github" id={auth} choose={selectAuth} />
          <div className="hostrow">
            <small>可粘贴目录链接。私有仓库请选择有读取权限的凭据。</small>
            <button className="primary" disabled={pending || !url.trim()}>
              {pending ? <LoaderCircle className="spin" /> : <Search />}读取仓库
            </button>
          </div>
        </form>
      </div>
      {err && !scan && (
        <div role="alert" className="errorline">
          {err}
        </div>
      )}
      <div className="subheading">
        <h2>我的来源</h2>
        <span className="counter">{visible.length}</span>
      </div>
      <div className="connect-panel">
        {!visible.length && (
          <div className="mini-empty">
            <Blocks />
            {search
              ? "没有匹配的来源"
              : "暂无自定义来源。导入后可在此重新扫描并更新。"}
          </div>
        )}
        {visible.map((r) => (
          <div key={r.plugin} className="serviceRow">
            <span className="tile t6">
              <GitBranch />
            </span>
            <div className="flextext">
              <b>{r.repo}</b>
              {r.auth && <span className="tag">凭据访问</span>}
              <small>
                {r.branch || "默认分支"} · {r.folder || "/"} ·{" "}
                {r.commit.slice(0, 8)} · {r.paths.length} 个技能
              </small>
            </div>
            <div className="serviceActions">
              {r.pending ? (
                <button
                  className="secondary"
                  onClick={() => {
                    setUrl(r.repo);
                    setFolder(r.folder);
                    setBranch(r.branch);
                    selectAuth("");
                    reconnectTo(r);
                    setErr("");
                    window.scrollTo(0, 0);
                    notice(
                      "请核对仓库，私有来源需重新选择凭据，再扫描并确认导入。",
                    );
                  }}
                >
                  重新连接
                </button>
              ) : (
                <>
                  <button className="secondary" onClick={() => open(r.plugin)}>
                    查看技能
                  </button>
                  <button
                    disabled={pending}
                    aria-label="重新扫描"
                    title="重新扫描"
                    className="bare"
                    onClick={() => read(r)}
                  >
                    <RefreshCw size={16} />
                  </button>
                </>
              )}
              <button
                disabled={pending}
                aria-label="移除来源"
                title="移除来源"
                className="bare"
                onClick={() => setRemove(r)}
              >
                <Trash2 size={16} />
              </button>
            </div>
          </div>
        ))}
        <div className="footnote">
          <ShieldCheck size={15} />
          移除来源不会卸载技能。重新导入同一来源会替换目录清单，已安装版本需在「技能更新」中升级。
        </div>
      </div>
      {remove && (
        <Dialog label="移除来源" close={() => setRemove(undefined)}>
          <h2>移除来源</h2>
          <p>{remove.repo} 将从市场移除，已安装的入口保留，可单独卸载。</p>
          <div className="buttons">
            <button className="secondary" onClick={() => setRemove(undefined)}>
              取消
            </button>
            <button className="danger" disabled={pending} onClick={confirm}>
              确认移除
            </button>
          </div>
        </Dialog>
      )}
      {scan && (
        <Dialog
          label="导入技能"
          close={() => {
            if (!pending) {
              setScan(undefined);
              setErr("");
            }
          }}
        >
          <h2>选择要导入的技能</h2>
          <small>
            {scan.repo} · {scan.commit.slice(0, 8)} · 共 {scan.items.length} 项
            {scan.skipped ? " · 跳过 " + scan.skipped + " 项不兼容格式" : ""}
          </small>
          <label className="field">
            <input
              placeholder="筛选技能或路径"
              value={filter}
              onChange={(e) => {
                setFilter(e.target.value);
                setPage(0);
              }}
            />
          </label>
          <div className="hostrow">
            <button
              className="link"
              onClick={() => pick(found.map((s) => s.index))}
            >
              选择匹配项
            </button>
            <button className="link" onClick={() => pick([])}>
              清空
            </button>
          </div>
          <div className="review">
            {found.slice(page * 12, page * 12 + 12).map((s) => (
              <label key={s.index} className="scanitem">
                <input
                  type="checkbox"
                  checked={ids.includes(s.index)}
                  onChange={(e) =>
                    pick(
                      e.target.checked
                        ? [...ids, s.index]
                        : ids.filter((i) => i !== s.index),
                    )
                  }
                />
                <div>
                  <b>{s.name}</b>
                  {s.scripts && <span className="tag">含脚本</span>}
                  <small>{s.desc}</small>
                  <a
                    href={
                      "https://github.com/" +
                      scan.repo +
                      "/blob/" +
                      scan.commit +
                      "/" +
                      s.path.split("/").map(encodeURIComponent).join("/")
                    }
                    target="_blank"
                    rel="noreferrer"
                  >
                    {s.path} ↗
                  </a>
                </div>
              </label>
            ))}
          </div>
          <Pager n={found.length} page={page} set={setPage} />
          <small>
            先检查第三方指令、钩子和脚本。导入只保存所选技能，安装后客户端可能调用它们。
          </small>
          {!!duplicate.length && (
            <div className="errorline">
              以下名称只能选一个来源：{duplicate.join("、")}
            </div>
          )}
          {err && (
            <div role="alert" className="errorline">
              {err}
            </div>
          )}
          <div className="buttons">
            <button className="secondary" onClick={() => setScan(undefined)}>
              取消
            </button>
            <button
              className="primary"
              disabled={!ids.length || pending || !!duplicate.length}
              onClick={confirm}
            >
              导入 {ids.length} 项
            </button>
          </div>
        </Dialog>
      )}
    </section>
  );
}
