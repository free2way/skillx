import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowUpRight,
  ArrowRight,
  BookOpen,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  ExternalLink,
  Heart,
  Layers,
  LoaderCircle,
  Monitor,
  Moon,
  Plus,
  PlugZap,
  Search,
  ShieldCheck,
  ShoppingBag,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import { Brand, compat, Matrix } from "../../web/SkillInfo";
import { HeroArt, Tile } from "../../web/Artwork";
import {
  pack,
  configPaths,
  snippet,
  targets,
  upstream,
  type Data,
  type Service,
  type Skill,
} from "./files";
import "./market.css";
import { useAccount } from "../../web/Account";
import { CloudLists } from "../../web/Cloud";
const pages = ["技能市场", "MCP 服务", "我的收藏"];
const featured = [
  "cursor-team-kit/fix-ci",
  "official-openai/playwright",
  "official-anthropics/pdf",
  "pstack/architect",
  "official-vercel-labs/vercel-react-best-practices",
  "official-google-gemini/gemini-api-dev",
  "pstack/tdd",
  "official-anthropics/docx",
  "official-openai/figma",
  "pstack/technical-writing",
  "official-openai/openai-docs",
  "official-supabase/supabase-postgres-best-practices",
];
function read(key: string): string[] {
  try {
    const value = JSON.parse(localStorage.getItem("sx.web." + key) || "[]");
    return Array.isArray(value)
      ? value.filter((x) => typeof x === "string")
      : [];
  } catch {
    return [];
  }
}
function save(key: string, value: string[]) {
  try {
    localStorage.setItem("sx.web." + key, JSON.stringify(value));
  } catch {}
}
function Dialog({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onClick={(e) => {
        if (e.target === ref.current) close();
      }}
    >
      <div className="modal">
        <button aria-label="关闭" className="icon close" onClick={close}>
          <X />
        </button>
        {children}
      </div>
    </dialog>
  );
}
function App({ data }: { data: Data }) {
  const { skills, vendors, mcp } = data;
  const source = (r: Skill) => vendors.find((v) => v.key === r.key)!;
  const [tab, setTab] = useState(0),
    [q, search] = useState(""),
    [origin, filter] = useState(""),
    [kind, category] = useState(""),
    [page, turn] = useState(0),
    [signal, requirement] = useState("");
  const [guestLikes, saveLikes] = useState(() =>
      read("likes").filter((id) => skills.some((x) => x.id === id)),
    ),
    [guestList, saveList] = useState(() =>
      read("list").filter((id) => skills.some((x) => x.id === id)),
    );
  const ids = React.useMemo(
    () => new Set(skills.map((row) => row.id)),
    [skills],
  );
  const account = useAccount(ids, { likes: guestLikes, list: guestList });
  const { likes, list } = account.values;
  const like: typeof saveLikes = (action) =>
    account.me ? account.replace("likes", action) : saveLikes(action);
  const select: typeof saveList = (action) =>
    account.me ? account.replace("list", action) : saveList(action);
  useEffect(() => {
    const update = (event: StorageEvent) => {
      if (event.key === "sx.web.likes")
        saveLikes(read("likes").filter((id) => ids.has(id)));
      if (event.key === "sx.web.list")
        saveList(read("list").filter((id) => ids.has(id)));
    };
    window.addEventListener("storage", update);
    return () => window.removeEventListener("storage", update);
  }, [ids]);
  const [dark, theme] = useState(() => read("theme")[0] === "dark"),
    [detail, view] = useState<Skill>(),
    [service, showService] = useState<Service>(),
    [basket, open] = useState(false);
  const [scope, target] = useState("both"),
    [client, setClient] = useState("codex"),
    [portable, mode] = useState(false),
    [password, pass] = useState(""),
    [repeat, again] = useState("");
  const [busy, wait] = useState(""),
    [message, tell] = useState(""),
    [error, fail] = useState(""),
    [copied, copyLabel] = useState(false);
  const control = useRef<AbortController | null>(null),
    input = useRef<HTMLInputElement>(null),
    top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    document.documentElement.dataset.mode = dark ? "dark" : "light";
    save("theme", [dark ? "dark" : "light"]);
  }, [dark]);
  useEffect(() => save("likes", guestLikes), [guestLikes]);
  useEffect(() => save("list", guestList), [guestList]);
  useEffect(() => {
    const fn = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key === "k") {
        e.preventDefault();
        input.current?.focus();
      }
    };
    window.addEventListener("keydown", fn);
    return () => window.removeEventListener("keydown", fn);
  }, []);
  function reset(i: number) {
    setTab(i);
    search("");
    filter("");
    category("");
    requirement("");
    turn(0);
    window.scrollTo(0, 0);
  }
  function close() {
    if (busy) {
      control.current?.abort();
      return;
    }
    view(undefined);
    showService(undefined);
    open(false);
    pass("");
    again("");
    tell("");
    fail("");
    copyLabel(false);
  }
  function choose(id: string) {
    select((a) => (a.includes(id) ? a.filter((k) => k !== id) : [...a, id]));
    tell("");
    fail("");
  }
  function toggle(id: string) {
    like((a) => (a.includes(id) ? a.filter((k) => k !== id) : [...a, id]));
  }
  function library() {
    close();
    open(true);
  }
  const terms = q.trim().toLowerCase().split(/\s+/);
  const matches = (value: string) =>
    terms.every((word) => value.toLowerCase().includes(word));
  const visible = skills.filter(
    (x) =>
      (tab !== 2 || likes.includes(x.id)) &&
      (!origin || x.key === origin) &&
      (!kind || x.category === kind) &&
      (!signal || compat(x) === signal) &&
      matches(
        [
          x.name,
          x.title,
          x.desc,
          x.category,
          x.plugin,
          source(x).name,
          x.source,
          ...x.components,
        ].join(" "),
      ),
  );
  function score(r: Skill) {
    const i = featured.indexOf(r.id);
    return r.name === q.trim().toLowerCase() ? -1 : i < 0 ? 999 : i;
  }
  visible.sort((a, b) => score(a) - score(b));
  const services = mcp.filter((s) =>
    matches([s.name, s.title, s.url].join(" ")),
  );
  const chosen = list.map((id) => skills.find((r) => r.id === id)!);
  const count = tab === 1 ? services.length : visible.length;
  const max = Math.max(1, Math.ceil(count / 18)),
    current = Math.min(page, max - 1),
    offset = current * 18;
  const shown = visible.slice(offset, offset + 18);
  const conflict = new Set(chosen.map((r) => r.name)).size !== list.length;
  const suite =
    visible.length > 18 && visible.every((x) => x.plugin === "pstack");
  const selection = suite ? visible : shown;
  const all = selection.every((x) => list.includes(x.id));
  const spotlight =
    tab === 0 && !q && !origin && !kind && !signal && current === 0;
  function paginate(n: number) {
    turn(n);
    requestAnimationFrame(() =>
      top.current?.scrollIntoView({ block: "start" }),
    );
  }
  async function download() {
    if (portable && (password.length < 10 || password !== repeat)) {
      fail("密码需至少 10 位，两次输入需一致。");
      return;
    }
    const controller = new AbortController();
    control.current = controller;
    const timeout = setTimeout(() => controller.abort("timeout"), 180000);
    wait("正在准备文件…");
    tell("");
    fail("");
    try {
      const blob = await pack(
        chosen,
        scope,
        portable ? password : "",
        controller.signal,
        wait,
      );
      controller.signal.throwIfAborted();
      const href = URL.createObjectURL(blob),
        a = document.createElement("a");
      a.href = href;
      a.download =
        "skillX-" +
        (chosen.length === 1 ? chosen[0].name : chosen.length + "-skills") +
        (portable ? ".skillx" : ".zip");
      a.click();
      account.downloaded(chosen.map((row) => row.id));
      setTimeout(() => URL.revokeObjectURL(href), 60000);
      tell(
        portable
          ? "已生成导入包。在桌面版「备份与迁移」中打开，取消勾选「合并收藏与来源」以保留本机更新设置。"
          : "已生成 ZIP。请解压后阅读安装说明，并核对来源与脚本。",
      );
      pass("");
      again("");
    } catch (e) {
      const aborted = controller.signal.aborted,
        timeout = controller.signal.reason === "timeout";
      controller.abort();
      fail(
        aborted
          ? timeout
            ? "下载超时，请稍后重试。"
            : "已取消下载。"
          : (e as Error).message +
              "。请检查 GitHub 连接，或从技能详情打开上游文件。",
      );
    } finally {
      clearTimeout(timeout);
      wait("");
      control.current = null;
    }
  }
  const favorite = (r: Skill) => (
    <button
      className={"icon heart " + (likes.includes(r.id) ? "liked" : "")}
      aria-label={(likes.includes(r.id) ? "取消收藏 " : "收藏 ") + r.name}
      aria-pressed={likes.includes(r.id)}
      onClick={() => toggle(r.id)}
    >
      <Heart fill={likes.includes(r.id) ? "currentColor" : "none"} />
    </button>
  );
  const add = (r: Skill) => (
    <button
      className={"pick " + (list.includes(r.id) ? "selected" : "")}
      onClick={() => choose(r.id)}
      aria-label={(list.includes(r.id) ? "移出清单 " : "加入清单 ") + r.name}
    >
      {list.includes(r.id) ? <Check /> : <Plus />}
      {list.includes(r.id) ? "已选" : "选择"}
    </button>
  );
  const icon = (r: Skill) =>
    r.key === "cursor" ? (
      <Tile name={r.name} plugin={r.plugin} />
    ) : (
      <Brand id={r.key} />
    );
  const originLabel = (r: Skill) =>
    source(r).name + (r.key === "cursor" ? " · " + r.plugin : "");
  return (
    <>
      <header>
        <div className="wrap bar">
          <a className="brand" href="/">
            <img src="/mark.svg" alt="" />
            skill<span>X</span>
            <small>Web</small>
          </a>
          <nav>
            {pages.map((s, i) => (
              <button key={s} aria-pressed={tab === i} onClick={() => reset(i)}>
                {s}
                {i === 2 && !!likes.length && <b>{likes.length}</b>}
              </button>
            ))}
          </nav>
          <div className="right">
            <a href="/" className="mac">
              <Monitor />
              桌面版
            </a>
            {account.button}
            {!account.me && (
              <CloudLists
                values={{ likes, list }}
                ids={ids}
                change={(next) => {
                  saveLikes(next.likes);
                  saveList(next.list);
                }}
              />
            )}
            <button
              className="icon"
              aria-label="切换主题"
              onClick={() => theme(!dark)}
            >
              {dark ? <Sun /> : <Moon />}
            </button>
            <button className="primary" onClick={library}>
              <ShoppingBag />
              下载清单 <b>{list.length}</b>
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        {spotlight && (
          <section className="hero">
            <div>
              <div className="eyebrow">
                <Layers /> {vendors.length} 个官方来源 · {skills.length} 项技能
              </div>
              <h1>挑选你的 AI 技能</h1>
              <p>
                为 Codex、Antigravity、Cursor 和 Claude Code
                选择技能，打包带走。
              </p>
              <button
                onClick={() => {
                  search("pstack");
                  turn(0);
                }}
              >
                探索 pstack 中文套件 <ArrowRight />
              </button>
            </div>
            <HeroArt type={0} />
          </section>
        )}
        <div className="tools" ref={top}>
          <div className="heading">
            <h2>{pages[tab]}</h2>
            <span className="number">{count}</span>
          </div>
          <label className="search">
            <Search />
            <input
              ref={input}
              type="search"
              value={q}
              placeholder={
                tab === 1 ? "搜索 MCP 名称或地址" : "搜索技能、中文用途或来源"
              }
              onChange={(e) => {
                search(e.target.value);
                turn(0);
              }}
            />
            {!q && <kbd>⌘ K</kbd>}
          </label>
          {tab !== 1 && (
            <>
              <select
                aria-label="官方来源"
                value={origin}
                onChange={(e) => {
                  filter(e.target.value);
                  turn(0);
                }}
              >
                <option value="">全部来源</option>
                {vendors.map((v) => (
                  <option key={v.key} value={v.key}>
                    {v.name} · {skills.filter((x) => x.key === v.key).length}
                  </option>
                ))}
              </select>
              <select
                aria-label="依赖筛选"
                value={signal}
                onChange={(e) => {
                  requirement(e.target.value);
                  turn(0);
                }}
              >
                <option value="">全部要求</option>
                {["标准格式", "需配置", "平台相关"].map((s) => (
                  <option key={s}>{s}</option>
                ))}
              </select>
            </>
          )}
        </div>
        {tab !== 1 ? (
          <div className="filters">
            <div>
              {[
                "",
                "开发工具",
                "代码质量",
                "设计创意",
                "办公协作",
                "学习成长",
                "其他",
              ].map((k) => (
                <button
                  aria-pressed={kind === k}
                  key={k}
                  onClick={() => {
                    category(k);
                    turn(0);
                  }}
                >
                  {k || "全部"}
                </button>
              ))}
            </div>
            {!!shown.length && (
              <button
                className="all"
                onClick={() =>
                  select(
                    all
                      ? list.filter((id) => !selection.some((r) => r.id === id))
                      : [...new Set([...list, ...selection.map((r) => r.id)])],
                  )
                }
              >
                {suite
                  ? all
                    ? "取消套件选择"
                    : "全选套件（" + visible.length + "）"
                  : all
                    ? "取消本页选择"
                    : "全选本页"}
              </button>
            )}
          </div>
        ) : (
          <p className="intro">
            选择服务，为四个客户端生成可复制的配置。连接前请核对服务地址与权限。
          </p>
        )}
        {!count ? (
          <div className="empty">
            <Search />
            <h3>
              {tab === 2 && !likes.length
                ? "收藏的技能会出现在这里"
                : "没有符合条件的结果"}
            </h3>
            <button
              className="secondary"
              onClick={() => reset(tab === 2 && !likes.length ? 0 : tab)}
            >
              {tab === 2 && !likes.length ? "浏览技能市场" : "清除筛选"}
            </button>
          </div>
        ) : (
          <div className="grid">
            {tab === 1
              ? services.slice(offset, offset + 18).map((s) => (
                  <button
                    key={s.name}
                    className="card service"
                    onClick={() => showService(s)}
                  >
                    <span className="tile t2">
                      <PlugZap />
                    </span>
                    <span className="title">
                      <b>{s.title}</b>
                      <small>{new URL(s.url).hostname}</small>
                    </span>
                    <ChevronRight />
                  </button>
                ))
              : shown.map((r) => (
                  <article key={r.id} className="card">
                    <div className="head">
                      <button
                        className="openSkill"
                        onClick={() => view(r)}
                        aria-label={"查看 " + r.name + " · " + originLabel(r)}
                      >
                        {icon(r)}
                        <span className="title">
                          <b title={r.name}>{r.name}</b>
                          <small>{originLabel(r)}</small>
                        </span>
                      </button>
                      {favorite(r)}
                    </div>
                    <p>{r.desc}</p>
                    <div className="row">
                      <span className="tag">{r.category}</span>
                      <span className="compat">
                        <i className={compat(r) === "标准格式" ? "good" : ""} />
                        {compat(r)}
                      </span>
                      {add(r)}
                    </div>
                  </article>
                ))}
          </div>
        )}
        {max > 1 && (
          <div className="pager">
            <button
              className="icon"
              aria-label="上一页"
              disabled={!current}
              onClick={() => paginate(current - 1)}
            >
              <ChevronLeft />
            </button>
            <span>
              第 {current + 1} / {max} 页
            </span>
            <button
              className="icon"
              aria-label="下一页"
              disabled={current + 1 === max}
              onClick={() => paginate(current + 1)}
            >
              <ChevronRight />
            </button>
          </div>
        )}
      </main>
      <footer className="wrap">
        <span>skillX Web · 登录后可在 Web 和 Mac 间同步收藏与下载记录</span>
        <a href="/notices.txt" target="_blank" rel="noreferrer">
          开源许可
        </a>
        <a
          href="https://github.com/free2way/skillx"
          target="_blank"
          rel="noreferrer"
        >
          GitHub <ArrowUpRight />
        </a>
      </footer>
      {detail && (
        <Dialog title={detail.name} close={close}>
          <div className="head">
            {icon(detail)}
            <div className="title">
              <h2>{detail.name}</h2>
              <small>
                {originLabel(detail)} · {detail.version}
              </small>
            </div>
          </div>
          <p>{detail.desc}</p>
          <Matrix entry={detail} />
          {!!detail.needs.length && (
            <ul>
              {detail.needs.map((n, i) => (
                <li key={i}>{n}</li>
              ))}
            </ul>
          )}
          {detail.related.length > 0 && (
            <div className="related">
              <h4>关联技能</h4>
              {detail.related.map((id) => {
                const r = skills.find((x) => x.id === id);
                return (
                  r && (
                    <div className="row" key={id}>
                      {r.name}
                      {add(r)}
                    </div>
                  )
                );
              })}
            </div>
          )}
          {skills.some((x) => x.name === detail.name && x.id !== detail.id) && (
            <div className="related">
              <h4>同名技能</h4>
              {skills
                .filter((x) => x.name === detail.name && x.id !== detail.id)
                .map((r) => (
                  <button key={r.id} className="link" onClick={() => view(r)}>
                    {originLabel(r)} <ArrowRight />
                  </button>
                ))}
            </div>
          )}
          <div className="links">
            <a
              href={upstream(source(detail), detail)}
              rel="noreferrer"
              target="_blank"
            >
              <BookOpen />
              上游 SKILL.md
              <ExternalLink />
            </a>
            <small>
              {detail.license} · {source(detail).commit.slice(0, 8)}
            </small>
          </div>
          <div className="actions">
            {favorite(detail)}
            {add(detail)}
            <button
              className="primary"
              onClick={() => {
                if (!list.includes(detail.id)) choose(detail.id);
                library();
              }}
            >
              {list.includes(detail.id) ? "打开下载清单" : "加入并打开清单"}
            </button>
          </div>
        </Dialog>
      )}
      {service && (
        <Dialog title={service.title} close={close}>
          <h2>{service.title}</h2>
          <p>{service.url}</p>
          <div className="clients">
            {Object.keys(configPaths).map((k) => (
              <button
                key={k}
                aria-pressed={client === k}
                onClick={() => {
                  setClient(k);
                  copyLabel(false);
                }}
              >
                {targets[k][0]}
              </button>
            ))}
          </div>
          <h4>{configPaths[client]}</h4>
          <pre>{snippet(service, client)}</pre>
          <p>
            请将片段合并到现有配置，保留其他服务。
            {service.extra
              ? "上游还声明了认证或额外请求头，需另行配置。"
              : "认证信息请在客户端配置。"}
          </p>
          <div className="actions">
            <a
              className="link"
              href={
                "https://github.com/cursor/plugins/blob/" +
                service.commit +
                "/third_party/" +
                service.source +
                "/mcp.json"
              }
              target="_blank"
              rel="noreferrer"
            >
              上游配置 <ExternalLink />
            </a>
            <button
              className="primary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(snippet(service, client));
                  copyLabel(true);
                } catch {
                  fail("请手动选择上面的配置并复制。");
                }
              }}
            >
              <Copy />
              {copied ? "已复制" : "复制配置"}
            </button>
          </div>
          {error && <p role="alert">{error}</p>}
        </Dialog>
      )}
      {basket && (
        <Dialog title="下载清单" close={close}>
          <h2>下载清单 · {list.length}</h2>
          {!chosen.length ? (
            <div className="empty">
              <ShoppingBag />
              <h3>选择技能后，在这里批量下载</h3>
              <button
                className="secondary"
                onClick={() => {
                  close();
                  reset(0);
                }}
              >
                浏览技能市场
              </button>
            </div>
          ) : (
            <>
              <div className="basket">
                {chosen.map((r) => (
                  <div className="row" key={r.id}>
                    {icon(r)}
                    <div className="title">
                      <b>{r.name}</b>
                      <small>{originLabel(r)}</small>
                    </div>
                    <button
                      disabled={!!busy}
                      aria-label={"移除 " + r.name}
                      className="icon"
                      onClick={() => choose(r.id)}
                    >
                      <Trash2 />
                    </button>
                  </div>
                ))}
              </div>
              <fieldset disabled={!!busy}>
                <div className="clients">
                  <button
                    aria-pressed={!portable}
                    onClick={() => {
                      mode(false);
                      tell("");
                      fail("");
                      pass("");
                      again("");
                    }}
                  >
                    ZIP 文件
                  </button>
                  <button
                    aria-pressed={portable}
                    onClick={() => {
                      mode(true);
                      tell("");
                      fail("");
                    }}
                  >
                    skillX 导入包
                  </button>
                </div>
                <label className="target">
                  安装位置
                  <select
                    value={scope}
                    onChange={(e) => {
                      target(e.target.value);
                      tell("");
                    }}
                  >
                    {Object.entries(targets).map(([id, [name, path]]) => (
                      <option key={id} value={id}>
                        {name} · {path}
                      </option>
                    ))}
                  </select>
                </label>
                {portable ? (
                  <>
                    <p>
                      用 skillX v0.8.0
                      的「备份与迁移」离线导入。请取消勾选「合并收藏与来源」，以保留本机更新设置。密码仅用于本次本地加密。
                    </p>
                    <div className="inputs">
                      <input
                        aria-label="导入包密码"
                        type="password"
                        placeholder="密码至少 10 位"
                        value={password}
                        onChange={(e) => pass(e.target.value)}
                      />
                      <input
                        aria-label="确认密码"
                        type="password"
                        placeholder="再次输入密码"
                        value={repeat}
                        onChange={(e) => again(e.target.value)}
                      />
                    </div>
                  </>
                ) : (
                  <p>
                    解压后将各来源 skills
                    下的技能文件夹复制到目标目录。依赖套件共享文件时，推荐使用
                    skillX 导入包。
                  </p>
                )}
              </fieldset>
              {conflict && (
                <p role="alert">
                  存在同名技能。ZIP
                  会按来源分开保存，导入时每个名称只能选择一个来源。
                </p>
              )}
              <small className="safety">
                <ShieldCheck />
                在浏览器内打包。非 Cursor 技能从 GitHub
                读取固定版本。请审阅脚本和许可后再使用。
              </small>
              {(error || message || busy) && (
                <p role={error ? "alert" : "status"}>
                  {error || busy || message}
                </p>
              )}
              <div className="actions">
                {busy ? (
                  <button
                    className="secondary"
                    onClick={() => control.current?.abort()}
                  >
                    取消下载
                  </button>
                ) : (
                  <button
                    className="link"
                    onClick={() => {
                      select([]);
                      close();
                    }}
                  >
                    清空清单
                  </button>
                )}
                <button
                  className="primary"
                  onClick={download}
                  disabled={!!busy || (conflict && portable)}
                >
                  {busy ? <LoaderCircle className="spin" /> : <Download />}
                  {portable ? "下载导入包" : "下载 ZIP"}
                </button>
              </div>
            </>
          )}
        </Dialog>
      )}
    </>
  );
}
const root = createRoot(document.getElementById("root")!);
async function load(url: string) {
  const r = await fetch(url);
  if (!r.ok) throw Error();
  return r.json();
}
Promise.all([load("/skills.json"), load("/mcp.json")])
  .then(([catalog, mcp]) => root.render(<App data={{ ...catalog, mcp }} />))
  .catch(() =>
    root.render(
      <div className="empty">
        <h3>目录读取失败</h3>
        <button className="primary" onClick={() => location.reload()}>
          重新加载
        </button>
      </div>,
    ),
  );
