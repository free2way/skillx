import React, { useEffect, useMemo, useState, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  ArrowDownToLine,
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Box,
  Boxes,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleAlert,
  CircleCheck,
  Clock3,
  Download,
  ExternalLink,
  Folder,
  Github,
  Globe2,
  History,
  Info,
  Laptop,
  LayoutGrid,
  List,
  LoaderCircle,
  Moon,
  PackageCheck,
  PanelLeft,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  Settings2,
  Sparkles,
  Star,
  Store,
  Sun,
  Trash2,
  X,
} from "lucide-react";
import { HeroArt, Tile } from "./Artwork";
import "./style.css";
import { useAccount } from "./Account";
import { CloudLists } from "./Cloud";
import { ShoppingBag } from "lucide-react";
import { Credentials } from "./Auth";
import { Official, Vendor, Matrix, Brand, compat } from "./Official";
import { Updates } from "./Updates";
import { Diagnostics } from "./Diagnostics";
import { KeyRound, BadgeCheck, Stethoscope } from "lucide-react";
import { Backups } from "./Backups";
import { ArchiveRestore } from "lucide-react";
import { SkillUpdates, useSkillUpdates } from "./SkillUpdates";
import { api, Dialog, desktop } from "./shared";
import { Services, Sources, Repo } from "./Connect";
import { Plug, GitBranch, Box as CursorLogo, Asterisk } from "lucide-react";

type Skill = {
  id: string;
  plugin: string;
  custom?: boolean;
  vendor?: string;
  publisher?: string;
  aliases?: string[];
  original?: string;
  commit?: string;
  url?: string;
  name: string;
  source: string;
  title: string;
  desc: string;
  version: string;
  category: string;
  state: string;
  update?: boolean;
  back?: boolean;
  current?: string;
  retired?: boolean;
  where?: string;
  conflict?: string;
  license: string;
  needs: string[];
  components: string[];
  related: string[];
};
type Catalog = {
  official: Vendor[];
  items: Skill[];
  commit: string;
  repos: Repo[];
  revision: string;
  dest: string;
  project: string;
  favorites: string[];
  queue: string[];
  syncIds: string[];
  platforms: Record<string, boolean>;
  events: {
    id: number;
    action: string;
    created: number;
    scope: string;
    items: string;
  }[];
};
const scopes = {
  both: "共享目录 · 全局",
  codex: "Codex · 全局",
  agy: "Antigravity · 全局",
  cursor: "Cursor · 全局",
  claude: "Claude Code · 全局",
  projectCursor: "当前项目 · Cursor",
  projectClaude: "当前项目 · Claude Code",
  project: "当前项目 · 共享目录",
};
type Scope = keyof typeof scopes;
const actions = {
  install: "安装",
  remove: "卸载",
  update: "更新",
  rollback: "回滚",
};
type Action = keyof typeof actions;
const menus = [
  ["技能市场", Store],
  ["技能套件", Boxes],
  ["我的收藏", Star],
  ["已安装", PackageCheck],
  ["技能更新", RefreshCw],
  ["操作记录", History],
  ["MCP 服务", Plug],
  ["GitHub 仓库", GitBranch],
  ["认证管理", KeyRound],
  ["官方来源", BadgeCheck],
  ["兼容性检测", Stethoscope],
  ["备份与迁移", ArchiveRestore],
  ["下载清单", ShoppingBag],
] as const;
const categories = [
  "全部",
  "开发工具",
  "代码质量",
  "设计创意",
  "办公协作",
  "学习成长",
  "其他",
];
const heroes = [
  [
    "pstack",
    "工程工作流",
    "从架构设计到测试验收，用 60 个技能串起开发全流程。",
  ],
  [
    "cursor-team-kit",
    "开发者工具箱",
    "从修复 CI 到整理评审意见，集中处理日常开发任务。",
  ],
  ["teaching", "学习与复盘", "定制学习路线，借助阶段复盘调整你的下一步计划。"],
];
const featured = [
  "cursor-team-kit/fix-ci",
  "dyl-stack/build-figma",
  "google-docs/google-docs",
  "pstack/architect",
  "cursor-team-kit/deslop",
  "teaching/create-learning-path",
  "pstack/poteto-mode",
  "google-sheets/google-sheets",
  "pstack/tdd",
  "cursor-team-kit/control-cli",
  "pstack/interrogate",
  "orchestrate/orchestrate",
  "google-slides/google-slides",
];
const order = (s: Skill) =>
  featured.indexOf(s.id) < 0 ? 999 : featured.indexOf(s.id);
const installed = (s: Skill) => ["managed", "external"].includes(s.state);
const repo = "https://github.com/cursor/plugins";
const intro: Record<string, string> = {
  "cursor-team-kit": "从 CI 排错到交付，覆盖团队协作的常用操作。",
  pstack: "覆盖设计、实现、验证与交接的中文工程工作流。",
  teaching: "制定个人学习计划，定期回顾进度。",
  "dyl-stack": "从 Figma 还原到提交评审的开发流程。",
  redocly: "自动化维护技术文档和接口规范。",
  "grok-voice": "在应用中加入语音输入和输出。",
};
function HostIcon({ agy = false }: { agy?: boolean }) {
  return agy ? (
    <svg width="18" height="18" viewBox="0 0 20 20">
      <defs>
        <linearGradient id="ag">
          <stop stopColor="#16b8db" />
          <stop offset=".54" stopColor="#517afa" />
          <stop offset="1" stopColor="#bb48ed" />
        </linearGradient>
      </defs>
      <path
        d="M1 16C6 16 6 3 10 3S14 16 19 16"
        stroke="url(#ag)"
        strokeWidth="3.3"
        fill="none"
        strokeLinecap="round"
      />
    </svg>
  ) : (
    <svg width="18" height="18" viewBox="0 0 20 20">
      <rect width="20" height="20" rx="6" fill="#1c2228" />
      <path
        d="m5 6 4 4-4 4m5-1h5"
        stroke="white"
        strokeWidth="1.7"
        fill="none"
        strokeLinecap="round"
      />
    </svg>
  );
}
function App() {
  const [data, setData] = useState<Catalog>(),
    [scope, setScope] = useState<Scope>("both"),
    [view, setView] = useState(0),
    [page, setPage] = useState(0),
    [hero, setHero] = useState(0);
  const [search, setSearch] = useState(""),
    [category, setCategory] = useState("全部"),
    [plugin, setPlugin] = useState(""),
    [sort, setSort] = useState("推荐排序");
  const [theme, setTheme] = useState(
      localStorage.getItem("skillx-mode") === "dark",
    ),
    [list, setList] = useState(false),
    [side, setSide] = useState(false),
    [multi, setMulti] = useState(false);
  const [selected, pick] = useState<string[]>([]),
    [dialog, setDialog] = useState(""),
    [checkId, setCheckId] = useState(""),
    [detail, inspect] = useState<Skill>(),
    [plan, setPlan] = useState<{ action: Action; items: Skill[] }>(),
    [busy, setBusy] = useState(""),
    [notice, setNotice] = useState(""),
    [err, setErr] = useState("");
  const input = useRef<HTMLInputElement>(null),
    serial = useRef(0);
  const publicIds = useMemo(
    () => new Set(data?.syncIds || []),
    [data?.syncIds],
  );
  const guest = { likes: data?.favorites || [], list: data?.queue || [] };
  const account = useAccount(
    publicIds,
    guest,
    desktop ? (op, obj) => api("session/" + op, obj) : undefined,
  );
  const items = data?.items || [],
    stars = account.me
      ? [
          ...account.values.likes,
          ...guest.likes.filter((id) => !publicIds.has(id)),
        ]
      : guest.likes,
    queue = account.me
      ? [
          ...account.values.list,
          ...guest.list.filter((id) => !publicIds.has(id)),
        ]
      : guest.list,
    chosen = items.filter((s) => selected.includes(s.id));
  const plugins = useMemo(
    () =>
      [...new Set(items.map((s) => s.plugin))].sort(
        (a, b) =>
          items.filter((s) => s.plugin === b).length -
          items.filter((s) => s.plugin === a).length,
      ),
    [data],
  );
  const refresh = async (to: Scope = scope) => {
    const tick = ++serial.current;
    const next = await api("catalog", { scope: to });
    if (tick === serial.current) {
      setData(next);
      setScope(to);
    }
  };
  const failure = (e: unknown) =>
    setErr(e instanceof Error ? e.message : "本地服务未响应");
  useEffect(() => {
    refresh().catch(failure);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.mode = theme ? "dark" : "light";
    localStorage.setItem("skillx-mode", theme ? "dark" : "light");
  }, [theme]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        input.current?.focus();
      } else if (e.key === "Escape") {
        setSide(false);
        setErr("");
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(""), 4200);
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    document.title = (plugin || menus[view][0]) + " · skillX";
    window.scrollTo(0, 0);
  }, [page, view, plugin, category, search]);
  function close() {
    if (!busy) {
      setDialog("");
      setErr("");
    }
  }
  function reset() {
    setPage(0);
    setSearch("");
    setCategory("全部");
    setPlugin("");
  }
  function go(to: number) {
    reset();
    setNotice("");
    setSide(false);
    setView(to);
    setErr("");
    setDialog("");
    setMulti(false);
    pick([]);
    window.scrollTo(0, 0);
  }
  function openPlugin(name: string) {
    go(0);
    setPlugin(name);
  }
  function details(s: Skill) {
    inspect(s);
    setErr("");
    setDialog("detail");
  }
  function toggle(s: Skill) {
    pick((p) =>
      p.includes(s.id) ? p.filter((x) => x !== s.id) : [...p, s.id],
    );
  }
  function ask(action: Action, rows: Skill[]) {
    if (!rows.length) return;
    setPlan({ action, items: rows });
    setDialog("plan");
    setErr("");
  }
  async function task(label: string, job: () => Promise<void>) {
    if (busy) return;
    setBusy(label);
    setErr("");
    try {
      await job();
    } catch (e) {
      failure(e);
    } finally {
      setBusy("");
    }
  }
  async function mark(id: string, basket = false) {
    try {
      if (account.me && publicIds.has(id)) {
        account.replace(basket ? "list" : "likes", (a) =>
          a.includes(id) ? a.filter((x) => x !== id) : [...a, id],
        );
        return;
      }
      const values = await api(basket ? "queue" : "stars", {
        id,
        star: !(basket ? queue : stars).includes(id),
      });
      setData((d) =>
        d ? { ...d, [basket ? "queue" : "favorites"]: values } : d,
      );
    } catch (e) {
      failure(e);
    }
  }
  function basketButton(s: Skill, full = false) {
    const active = queue.includes(s.id);
    const label = active ? "移出下载清单" : "加入下载清单";
    return (
      <button
        className={full ? "secondary" : "bare " + (active ? "queued" : "")}
        title={label}
        aria-label={label + " " + s.name}
        aria-pressed={active}
        onClick={(e) => {
          e.stopPropagation();
          mark(s.id, true);
        }}
      >
        <ShoppingBag size={16} fill={active ? "currentColor" : "none"} />
        {full && label}
      </button>
    );
  }
  function activate() {
    if (!plan || !data) return;
    task("正在" + actions[plan.action], async () => {
      const r = await api("apply", {
        ids: plan.items.map((s) => s.id),
        action: plan.action,
        scope,
        project: data.project,
        commit: data.revision,
      });
      await refresh();
      setDialog("");
      setMulti(false);
      pick([]);
      setNotice(
        "已" +
          actions[plan.action] +
          " " +
          r.count +
          " 个技能。请在新会话中使用。",
      );
    });
  }
  function download(rows: Skill[]) {
    task("打包中", async () => {
      if (desktop) {
        await api("save", { ids: rows.map((s) => s.id) });
        account.downloaded(rows.map((s) => s.id));
        setNotice("技能包已保存");
        return;
      }
      const blob = await api("download", { ids: rows.map((s) => s.id) });
      const url = URL.createObjectURL(blob),
        a = document.createElement("a");
      a.href = url;
      a.download =
        "skillX-" +
        (rows.length === 1 ? rows[0].name : rows.length) +
        "-" +
        (rows[0]?.commit || data!.commit).slice(0, 7) +
        ".zip";
      a.click();
      account.downloaded(rows.map((s) => s.id));
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      setNotice("已生成包含 " + rows.length + " 项的技能包");
    });
  }
  function switchScope(to: Scope, choose = false) {
    task("正在切换", async () => {
      if (choose) await api("project");
      await refresh(to);
      pick([]);
      setMulti(false);
      reset();
      setDialog("");
      setNotice("安装位置已切换到" + scopes[to]);
    });
  }
  const base = items.filter((s) =>
    view === 12
      ? queue.includes(s.id) && !s.retired
      : view === 2
        ? stars.includes(s.id)
        : view === 3
          ? installed(s) || s.state === "changed"
          : !s.retired,
  );
  const matches = base
    .filter(
      (s) =>
        (!plugin ||
          (plugin === "@cursor"
            ? !s.custom && !s.vendor
            : s.plugin === plugin)) &&
        (category === "全部" || s.category === category) &&
        [
          s.id,
          s.publisher,
          s.original,
          s.source,
          s.desc,
          s.title,
          s.category,
          ...s.components,
        ]
          .join(" ")
          .toLowerCase()
          .includes(search.trim().toLowerCase()),
    )
    .sort((a, b) =>
      sort === "名称 A–Z"
        ? a.name.localeCompare(b.name)
        : sort === "优先未安装"
          ? Number(installed(a)) - Number(installed(b)) || order(a) - order(b)
          : order(a) - order(b),
    );
  const unavailable = (view === 12 ? queue : stars).filter(
    (id) => !base.some((s) => s.id === id),
  );
  const sourceFor = (key: string) =>
    data?.official.find(
      (v) =>
        key === "official-" + v.key ||
        (key === "@cursor" && v.key === "cursor"),
    );
  const selectedSource = sourceFor(plugin);
  const variants = new Map<string, Skill[]>();
  for (const row of items)
    if (!row.retired) {
      const list = variants.get(row.name) || [];
      list.push(row);
      variants.set(row.name, list);
    }
  const merged = new Map<string, Skill>();
  for (const s of matches) {
    const previous = merged.get(s.name);
    if (!previous || (installed(s) && !installed(previous)))
      merged.set(s.name, s);
  }
  const visible = view === 0 && !plugin ? [...merged.values()] : matches;
  const publisher = (s: Skill) =>
    s.publisher || (s.custom ? s.source : s.plugin);
  const alternatives = detail ? variants.get(detail.name) || [] : [];
  const max = Math.max(1, Math.ceil(visible.length / 12)),
    pg = Math.min(max - 1, page),
    slice = visible.slice(pg * 12, pg * 12 + 12);
  const skillUpdates = useSkillUpdates(data, view === 4),
    ready = chosen.filter((s) => s.state === "free"),
    removable = chosen.filter((s) => s.state === "managed");
  const groups = plugins.filter((p) => visible.some((s) => s.plugin === p));
  const [pack, subtitle, copy] = heroes[hero];
  const related = items.filter(
    (i) =>
      i.state === "free" &&
      plan?.items.some((s) => s.related?.includes(i.id)) &&
      !plan.items.some((s) => s.id === i.id),
  );
  const duplicates =
    plan?.items
      .filter((s, i, a) => a.findIndex((t) => t.name === s.name) !== i)
      .map((s) => s.name) || [];
  const main =
    data?.official[0]?.enabled && view === 0 && !plugin && !search && !multi;
  const navCounts = [
    0,
    0,
    stars.length,
    items.filter(installed).length,
    skillUpdates.report?.rows.filter((x) => x.target).length || 0,
    0,
  ];
  navCounts[12] = queue.length;
  const human = (key: string) =>
    sourceFor(key)?.name ||
    data?.repos.find((r) => r.plugin === key)?.repo ||
    key;
  const heading = human(plugin) || menus[view][0];
  function card(s: Skill) {
    const fav = stars.includes(s.id),
      active = selected.includes(s.id);
    return (
      <article
        key={s.id}
        className={"skill " + (active ? "picked" : "")}
        onClick={() => (multi ? toggle(s) : details(s))}
      >
        <div className="cardhead">
          {s.vendor ? <Brand id={s.vendor} /> : <Tile {...s} />}
          <div className="cardtitles">
            <button
              className="title"
              title={s.name}
              onClick={(e) => {
                e.stopPropagation();
                multi ? toggle(s) : details(s);
              }}
            >
              {s.name}
            </button>
            <small>{publisher(s)}</small>
          </div>
          {!multi && (!s.retired || queue.includes(s.id)) && basketButton(s)}
          {multi ? (
            <input
              type="checkbox"
              aria-label={"选择 " + s.name}
              checked={active}
              onClick={(e) => e.stopPropagation()}
              onChange={() => toggle(s)}
            />
          ) : (
            <button
              aria-label={(fav ? "取消收藏 " : "收藏 ") + s.name}
              title={fav ? "取消收藏" : "收藏"}
              className={"bare fav " + (fav ? "gold" : "")}
              onClick={(e) => {
                e.stopPropagation();
                mark(s.id);
              }}
            >
              <Star size={17} fill={fav ? "currentColor" : "none"} />
            </button>
          )}
        </div>
        <div className="descr">{s.desc}</div>
        <div className="cardfoot">
          <span className="tag">{s.category}</span>
          <span
            className={
              "tag flag " + (compat(s) === "标准格式" ? "standard" : "")
            }
            title="基于文件与工具引用的静态判断"
          >
            {compat(s)}
          </span>
          {(variants.get(s.name)?.length || 0) > 1 && (
            <button
              className="tag variants"
              onClick={(e) => {
                e.stopPropagation();
                details(s);
              }}
            >
              {variants.get(s.name)?.length} 来源
            </button>
          )}
          <div className="grow" />
          {s.state === "free" ? (
            <button
              className="smalladd"
              onClick={(e) => {
                e.stopPropagation();
                multi
                  ? toggle(s)
                  : !plugin && (variants.get(s.name)?.length || 0) > 1
                    ? details(s)
                    : ask("install", [s]);
              }}
            >
              {multi ? active ? <Check /> : <Plus /> : <Plus />}
              {multi ? (active ? "已选" : "选择") : "安装"}
            </button>
          ) : s.update ? (
            <button
              className="smalladd"
              onClick={(e) => {
                e.stopPropagation();
                multi ? toggle(s) : ask("update", [s]);
              }}
            >
              <RefreshCw />
              更新
            </button>
          ) : installed(s) ? (
            <span className="done">
              <Check size={14} />
              已安装
            </span>
          ) : (
            <span className="warn">
              {s.state === "changed" ? "已变更" : "同名占用"}
            </span>
          )}
        </div>
      </article>
    );
  }
  return (
    <div className={"shell " + (side ? "toggled" : "")}>
      {side && (
        <button
          className="screen"
          aria-label="关闭侧栏"
          onClick={() => setSide(false)}
        />
      )}
      <aside>
        <button className="brand" onClick={() => go(0)}>
          <img src="/mark.svg" alt="" />
          <b>
            skill<span>X</span>
          </b>
        </button>
        <nav>
          {[0, 9, 1, 2, 12, 3, 10, 4, 11, 5, 6, 7, 8].map((i) => {
            const [label, Icon] = menus[i];
            return (
              <React.Fragment key={label}>
                {(i === 0 || i === 3) && (
                  <div className="section">{i === 0 ? "探索" : "管理"}</div>
                )}
                <button
                  className={view === i ? "current" : ""}
                  onClick={() => go(i)}
                >
                  <Icon />
                  {label}
                  {!!navCounts[i] && <small>{navCounts[i]}</small>}
                </button>
              </React.Fragment>
            );
          })}
        </nav>
        <div className="grow" />
        <div className="env">
          <div className="envtitle">
            <Laptop size={15} />
            本机环境
          </div>
          {["Codex", "Antigravity", "Cursor", "Claude Code"].map((h, i) => (
            <div key={h}>
              {i === 2 ? (
                <CursorLogo size={18} />
              ) : i === 3 ? (
                <Asterisk size={18} color="#ce744e" />
              ) : (
                <HostIcon agy={!!i} />
              )}
              {h}
              <span
                className={"dot " + (data?.platforms[h] ? "on" : "")}
                title={
                  data?.platforms[h]
                    ? "已检测到客户端或配置目录"
                    : "未检测到命令或配置目录"
                }
              />
            </div>
          ))}
        </div>
        <button
          className="settings"
          onClick={() => {
            setDialog("scope");
            setSide(false);
          }}
        >
          <Settings2 />
          安装设置<small>v0.10.0</small>
        </button>
      </aside>
      <main>
        <header>
          <button
            className="bare fold"
            aria-label="切换侧栏"
            onClick={() => setSide(!side)}
          >
            <PanelLeft size={19} />
          </button>
          <i className="line" />
          <div className="search">
            <Search size={18} />
            <input
              ref={input}
              type="search"
              placeholder={
                view === 11
                  ? "搜索待恢复的技能或服务"
                  : view === 9
                    ? "搜索厂商、仓库或方向"
                    : view === 6
                      ? "搜索 MCP 服务或域名"
                      : view === 8
                        ? "搜索凭据名称或地址"
                        : view === 7
                          ? "搜索已导入的仓库"
                          : "搜索技能、插件或关键词"
              }
              value={search}
              onChange={(e) => {
                if (view === 5) setView(0);
                setSearch(e.target.value);
                setPage(0);
              }}
            />
            {!search && <kbd>⌘ K</kbd>}
          </div>
          <div className="grow" />
          {view !== 9 && (
            <>
              {(selectedSource ||
                (data?.official.filter((v) => v.enabled).length === 1 &&
                  data.official[0].enabled)) && (
                <a
                  className="source"
                  href={
                    selectedSource
                      ? "https://github.com/" + selectedSource.repo
                      : repo
                  }
                  target="_blank"
                  rel="noreferrer"
                >
                  <Github size={17} />
                  {selectedSource?.repo || "cursor/plugins"}
                  <ArrowUpRight size={14} />
                </a>
              )}
              <button
                className="sync"
                title="管理所有来源与版本"
                disabled={!!busy}
                onClick={() => go(9)}
              >
                <BadgeCheck size={16} />
                <span>管理来源</span>
              </button>
            </>
          )}
          <i className="line" />
          {account.button}
          {data && !account.me && (
            <CloudLists
              values={{ likes: stars, list: queue }}
              ids={new Set(data.syncIds)}
              local
              native={
                desktop
                  ? (action, obj) => api("lists/" + action, obj)
                  : undefined
              }
              change={(next) => {
                const apply = () =>
                  setData((d) =>
                    d ? { ...d, favorites: next.likes, queue: next.list } : d,
                  );
                if (desktop) apply();
                else
                  api("lists/local", {
                    before: { likes: stars, list: queue },
                    next,
                  })
                    .then(apply)
                    .catch(failure);
              }}
            />
          )}
          <Updates />
          <button
            className="bare"
            aria-label="切换主题"
            onClick={() => setTheme(!theme)}
          >
            {theme ? <Sun size={19} /> : <Moon size={18} />}
          </button>
        </header>
        <div className="content">
          {!data ? (
            <div className="empty">
              {err || "正在读取本地目录…"}
              <button
                className="secondary"
                onClick={() => refresh().catch(failure)}
              >
                重新加载
              </button>
            </div>
          ) : (
            <>
              {view === 11 ? (
                <Backups search={search} refresh={refresh} go={go} />
              ) : view === 4 ? (
                <SkillUpdates
                  state={skillUpdates}
                  search={search}
                  refresh={refresh}
                  market={() => go(0)}
                />
              ) : view === 10 ? (
                <Diagnostics
                  items={matches}
                  selected={checkId}
                  revision={data.revision}
                  project={scope.startsWith("project") ? data.project : ""}
                  scope={() => setDialog("scope")}
                  services={() => go(6)}
                  refresh={refresh}
                />
              ) : view === 9 ? (
                <Official
                  search={search}
                  sources={data.official}
                  refresh={refresh}
                  notice={setNotice}
                  open={(key) =>
                    openPlugin(key === "cursor" ? "@cursor" : "official-" + key)
                  }
                />
              ) : view === 8 ? (
                <Credentials search={search} notice={setNotice} />
              ) : view === 6 ? (
                <Services
                  commit={data.commit}
                  {...{
                    search,
                    project: data.project,
                    repos: data.repos,
                    refresh,
                    notice: setNotice,
                    open: openPlugin,
                  }}
                />
              ) : view === 7 ? (
                <Sources
                  {...{
                    search,
                    project: data.project,
                    repos: data.repos,
                    refresh,
                    notice: setNotice,
                    open: openPlugin,
                  }}
                />
              ) : (
                <>
                  <div className="heading">
                    <div className="headtitle">
                      {plugin && (
                        <button
                          className="bare"
                          aria-label={
                            selectedSource ? "返回官方来源" : "返回套件"
                          }
                          onClick={() => go(selectedSource ? 9 : 1)}
                        >
                          <ArrowLeft size={20} />
                        </button>
                      )}
                      <h1>{heading}</h1>
                      <span className="counter">
                        {view === 1
                          ? groups.length
                          : view === 5
                            ? data.events.length
                            : visible.length}
                      </span>
                    </div>
                    <button
                      className="secondary scope"
                      onClick={() => setDialog("scope")}
                    >
                      {scope.startsWith("project") ? <Folder /> : <Globe2 />}
                      {scopes[scope]}
                      <ChevronDown />
                    </button>
                  </div>
                  {(view === 12 || (view === 2 && unavailable.length > 0)) && (
                    <div className="queueNote">
                      <p>
                        {view === 12
                          ? "点击技能卡片上的购物袋加入或移出清单。下载后仍会保留。"
                          : "部分来源尚未启用或已移除。"}
                      </p>
                      {view === 12 && (
                        <button
                          className="primary"
                          disabled={!base.length || !!busy}
                          onClick={() => download(base)}
                        >
                          <Download />
                          下载可用项 ({base.length})
                        </button>
                      )}
                      {unavailable.length > 0 && (
                        <>
                          <button className="secondary" onClick={() => go(9)}>
                            管理官方来源
                          </button>
                          <details>
                            <summary>
                              {unavailable.length} 项暂不可用，展开可移除
                            </summary>
                            {unavailable.map((id) => (
                              <button
                                key={id}
                                onClick={() => mark(id, view === 12)}
                              >
                                {id} <X size={13} />
                              </button>
                            ))}
                          </details>
                        </>
                      )}
                    </div>
                  )}
                  {main && (
                    <section className={"hero banner" + hero}>
                      <HeroArt type={hero} />
                      <div className="herotext">
                        <div className="over">
                          <Sparkles size={14} fill="currentColor" />
                          精选套件
                        </div>
                        <h2>
                          {pack}
                          <span>{subtitle}</span>
                        </h2>
                        <p>{copy}</p>
                        <button
                          className="cta"
                          onClick={() => openPlugin(pack)}
                        >
                          查看套件
                          <ArrowRight size={16} />
                        </button>
                      </div>
                      <div className="pager">
                        {heroes.map((h, i) => (
                          <button
                            aria-label={"查看 " + h[0]}
                            key={i}
                            className={hero === i ? "hot" : ""}
                            onClick={() => setHero(i)}
                          />
                        ))}
                      </div>
                      <div className="arrows">
                        <button
                          aria-label="上一套"
                          onClick={() => setHero((hero + 2) % 3)}
                        >
                          <ChevronLeft />
                        </button>
                        <button
                          aria-label="下一套"
                          onClick={() => setHero((hero + 1) % 3)}
                        >
                          <ChevronRight />
                        </button>
                      </div>
                    </section>
                  )}
                  {plugin && (
                    <div className="packIntro">
                      <p>
                        {selectedSource?.desc ||
                          intro[plugin] ||
                          "选择此插件中需要的技能，或一次安装整套。"}
                      </p>
                      <button
                        className="secondary"
                        onClick={() =>
                          download(visible.filter((s) => !s.retired))
                        }
                        disabled={!visible.length}
                      >
                        <Download />
                        下载技能包
                      </button>
                      <button
                        className="primary"
                        disabled={!visible.some((s) => s.state === "free")}
                        onClick={() =>
                          ask(
                            "install",
                            visible.filter((s) => s.state === "free"),
                          )
                        }
                      >
                        安装未安装项
                      </button>
                    </div>
                  )}
                  {view === 5 ? (
                    <div className="events">
                      {data.events.map((e) => (
                        <div key={e.id}>
                          <Clock3 size={19} />
                          <div>
                            <b>
                              {actions[e.action as Action] ||
                                (
                                  {
                                    repair: "修复",
                                    restore: "恢复备份",
                                    "mcp-add": "添加 MCP",
                                    "mcp-pause": "停用 MCP",
                                    "mcp-resume": "启用 MCP",
                                    "mcp-delete": "移除 MCP",
                                    "mcp-edit": "修改 MCP",
                                  } as Record<string, string>
                                )[e.action] ||
                                e.action}{" "}
                              · {scopes[e.scope as Scope] || e.scope}
                            </b>
                            <p>{e.items}</p>
                          </div>
                          <small>
                            {new Date(e.created * 1000).toLocaleString("zh-CN")}
                          </small>
                        </div>
                      ))}
                    </div>
                  ) : view === 1 ? (
                    <div className="cards">
                      {groups.map((p) => {
                        const group = items.filter((s) => s.plugin === p);
                        return (
                          <button
                            className="skill bundle"
                            key={p}
                            onClick={() => openPlugin(p)}
                          >
                            <div className="cardhead">
                              {group[0].vendor ? (
                                <Brand id={group[0].vendor} />
                              ) : (
                                <Tile name={p} plugin={p} />
                              )}
                              <div className="cardtitles">
                                <b>{human(p)}</b>
                                <small>{group.length} 个技能</small>
                              </div>
                              <ChevronRight size={18} />
                            </div>
                            <p className="descr">
                              {sourceFor(p)?.desc || intro[p] || group[0].desc}
                            </p>
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <>
                      <div className="tools">
                        <div className="tabs">
                          {categories.map((c) => (
                            <button
                              className={c === category ? "active" : ""}
                              key={c}
                              onClick={() => {
                                setCategory(c);
                                setPage(0);
                              }}
                            >
                              {c === "全部" ? "全部技能" : c}
                            </button>
                          ))}
                        </div>
                        <div className="toolright">
                          <div className="sort">
                            <span>{sort}</span>
                            <ChevronDown size={14} />
                            <select
                              aria-label="排序"
                              value={sort}
                              onChange={(e) => {
                                setSort(e.target.value);
                                setPage(0);
                              }}
                            >
                              {["推荐排序", "名称 A–Z", "优先未安装"].map(
                                (s) => (
                                  <option key={s}>{s}</option>
                                ),
                              )}
                            </select>
                          </div>
                          <div className="mode">
                            <button
                              aria-label="卡片视图"
                              className={!list ? "active" : ""}
                              onClick={() => setList(false)}
                            >
                              <LayoutGrid />
                            </button>
                            <button
                              aria-label="列表视图"
                              className={list ? "active" : ""}
                              onClick={() => setList(true)}
                            >
                              <List />
                            </button>
                          </div>
                          <button
                            className={"bulk " + (multi ? "selected" : "")}
                            onClick={() => {
                              setMulti(!multi);
                              pick([]);
                            }}
                          >
                            <CheckCheck size={16} />
                            {multi ? "完成" : "多选"}
                          </button>
                        </div>
                      </div>
                      {view === 0 && !plugin && (
                        <div className="vcaption">
                          <BadgeCheck size={15} />
                          <button onClick={() => go(9)}>
                            官方来源 ·{" "}
                            {data.official.filter((v) => v.enabled).length}/
                            {data.official.length} 已启用
                          </button>
                          {matches.length > visible.length && (
                            <span>
                              · 已折叠 {matches.length - visible.length}{" "}
                              个同名条目，点来源数可切换
                            </span>
                          )}
                        </div>
                      )}
                      {multi && (
                        <div className="selectline">
                          <button
                            className="link"
                            onClick={() =>
                              pick([
                                ...new Set([
                                  ...selected,
                                  ...slice.map((x) => x.id),
                                ]),
                              ])
                            }
                          >
                            选择本页
                          </button>
                          <button
                            className="link"
                            onClick={() => pick(visible.map((s) => s.id))}
                          >
                            选择全部 {visible.length} 项
                          </button>
                          <button className="link" onClick={() => pick([])}>
                            清空
                          </button>
                        </div>
                      )}
                      <div className={"cards " + (list ? "list" : "")}>
                        {slice.map(card)}
                      </div>
                      {max > 1 && (
                        <div className="pages">
                          <span>共 {visible.length} 个技能</span>
                          <button
                            className="bare"
                            aria-label="上一页"
                            disabled={pg === 0}
                            onClick={() => setPage(pg - 1)}
                          >
                            <ChevronLeft />
                          </button>
                          {pg + 1} / {max}
                          <button
                            aria-label="下一页"
                            className="bare"
                            disabled={pg + 1 === max}
                            onClick={() => setPage(pg + 1)}
                          >
                            <ChevronRight />
                          </button>
                        </div>
                      )}
                    </>
                  )}
                  {!(view === 5 ? data.events.length : visible.length) && (
                    <div className="empty">
                      <Box size={40} />
                      <h3>
                        {search || category !== "全部"
                          ? "没有匹配的技能"
                          : [
                              "暂无技能",
                              "暂无套件",
                              "还没有收藏",
                              "该位置暂无已安装技能",
                              "暂无可用更新",
                              "暂无操作记录",
                            ][view]}
                      </h3>
                      <button
                        className="secondary"
                        onClick={() =>
                          go(view === 0 && !search && !plugin ? 9 : 0)
                        }
                      >
                        {view === 0 && !search && !plugin
                          ? "选择官方来源"
                          : "浏览技能市场"}
                      </button>
                    </div>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </main>
      {multi && (
        <div className="tray">
          <b>已选 {chosen.length} 项</b>
          <div className="grow" />
          {removable.length > 0 && (
            <button className="danger" onClick={() => ask("remove", removable)}>
              卸载 {removable.length}
            </button>
          )}
          <button
            className="secondary"
            disabled={!chosen.length || chosen.some((s) => s.retired)}
            onClick={() => download(chosen)}
          >
            <Download />
            下载
          </button>
          <button
            className="primary"
            disabled={!ready.length}
            onClick={() => ask("install", ready)}
          >
            安装 {ready.length} 项
          </button>
          <button
            className="bare"
            aria-label="退出多选"
            onClick={() => {
              setMulti(false);
              pick([]);
            }}
          >
            <X />
          </button>
        </div>
      )}
      {(notice || err || busy) && !dialog && (
        <div className={"toast " + (err ? "error" : "")} role="status">
          {err ? (
            <CircleAlert />
          ) : busy ? (
            <LoaderCircle className="spin" />
          ) : (
            <CircleCheck />
          )}
          {err || busy || notice}
          {!busy && (
            <button
              className="bare"
              aria-label="关闭提示"
              onClick={() => {
                setErr("");
                setNotice("");
              }}
            >
              <X size={17} />
            </button>
          )}
        </div>
      )}
      {dialog && data && (
        <Dialog
          label={
            dialog === "scope"
              ? "安装设置"
              : dialog === "plan"
                ? "确认操作"
                : "技能详情"
          }
          close={close}
        >
          {dialog === "scope" && (
            <>
              <h2>安装设置</h2>
              <p>
                共享目录供 Codex 和 Antigravity 使用，部分版本的 Cursor
                也会读取。切换位置不会迁移已有文件。
              </p>
              <div className="options">
                {(Object.keys(scopes) as Scope[]).map((k) => (
                  <button
                    key={k}
                    disabled={!!busy}
                    className={scope === k ? "chosen" : ""}
                    onClick={() =>
                      switchScope(k, k.startsWith("project") && !data.project)
                    }
                  >
                    {k === "both" ? (
                      <Globe2 />
                    ) : k.startsWith("project") ? (
                      <Folder />
                    ) : k === "cursor" ? (
                      <CursorLogo size={18} />
                    ) : k === "claude" ? (
                      <Asterisk size={18} />
                    ) : (
                      <HostIcon agy={k === "agy"} />
                    )}
                    <div>
                      <b>{scopes[k]}</b>
                      <small>
                        {
                          {
                            both: "~/.agents/skills",
                            codex: "~/.codex/skills",
                            agy: "~/.gemini/config/skills",
                            cursor: "~/.cursor/skills",
                            claude: "~/.claude/skills",
                            projectCursor: "./.cursor/skills",
                            projectClaude: "./.claude/skills",
                            project: "./.agents/skills",
                          }[k]
                        }
                      </small>
                    </div>
                    {scope === k && <CircleCheck size={18} />}
                  </button>
                ))}
              </div>
              {data.project && (
                <>
                  <small className="configpath">
                    <Folder size={15} />
                    {data.project}
                  </small>
                  <button
                    className="link"
                    disabled={!!busy}
                    onClick={() =>
                      switchScope(
                        scope.startsWith("project") ? scope : "project",
                        true,
                      )
                    }
                  >
                    更换项目目录
                  </button>
                </>
              )}
              <div className="hint">
                <Info />
                当前安装仅注册技能，不自动配置外部服务、子代理或钩子。项目入口链接到本机缓存，请勿将链接提交给其他用户。
              </div>
              <small>
                目录快照 · cursor/plugins @ {data.commit.slice(0, 8)}
              </small>
            </>
          )}
          {dialog === "detail" && detail && (
            <>
              <div className="cardhead">
                {detail.vendor ? (
                  <Brand id={detail.vendor} />
                ) : (
                  <Tile {...detail} />
                )}
                <div className="cardtitles">
                  <h2>{detail.title}</h2>
                  <small>{detail.vendor ? detail.source : detail.name}</small>
                </div>
              </div>
              {alternatives.length > 1 && (
                <div className="sourceCompare">
                  <small>同名来源</small>
                  {alternatives.map((a) => (
                    <button
                      key={a.id}
                      className={
                        "secondary " + (detail.id === a.id ? "chosen" : "")
                      }
                      onClick={() => details(a)}
                    >
                      {publisher(a)}
                      {installed(a) ? " · 已安装" : ""}
                    </button>
                  ))}
                </div>
              )}
              <p>{detail.desc}</p>
              {detail.original && (
                <details className="original">
                  <summary>查看上游简介</summary>
                  {detail.original}
                </details>
              )}
              {!!detail.aliases?.length && (
                <details className="original">
                  <summary>已合并 {detail.aliases.length} 个同名入口</summary>
                  {detail.aliases.map((a) => (
                    <div key={a}>{a}</div>
                  ))}
                </details>
              )}
              <div className="meta">
                <span>来源套件</span>
                <button
                  className="link"
                  onClick={() => openPlugin(detail.plugin)}
                >
                  {publisher(detail)}
                  <ArrowUpRight size={14} />
                </button>
                <span>版本与许可</span>
                <b>
                  {detail.version} · {detail.license}
                </b>
                <span>使用方式</span>
                <code>
                  {[
                    "agy",
                    "cursor",
                    "claude",
                    "projectCursor",
                    "projectClaude",
                  ].includes(scope)
                    ? "/" + detail.name
                    : scope === "codex"
                      ? "$" + detail.name
                      : "$" + detail.name + "  /" + detail.name}
                </code>
                <span>上游文档</span>
                <a
                  className="link"
                  rel="noreferrer"
                  target="_blank"
                  href={
                    detail.url ||
                    repo +
                      "/blob/" +
                      data.commit +
                      "/" +
                      detail.source +
                      "/skills/" +
                      detail.name +
                      "/SKILL.md"
                  }
                >
                  SKILL.md <ExternalLink size={14} />
                </a>
              </div>
              <Matrix entry={detail} />
              {!detail.retired && (
                <button
                  className="secondary"
                  onClick={() => {
                    setCheckId(detail.id);
                    go(10);
                  }}
                >
                  <Stethoscope />
                  检测本机兼容性
                </button>
              )}
              <h4>使用条件</h4>
              <ul>
                {[
                  ...detail.needs,
                  "按技能说明使用当前平台可用的工具。安装检查不代表所有流程都已实测。",
                ].map((x) => (
                  <li key={x}>{x}</li>
                ))}
              </ul>
              {detail.state === "external" && (
                <div className="hint">
                  <PackageCheck />
                  已由 pstack 中文版安装。skillX
                  保留原入口，不接管其更新和卸载。
                </div>
              )}
              {detail.state === "occupied" && (
                <div className="hint">
                  <CircleAlert />
                  检测到已有目录 {detail.where}，不会覆盖。
                </div>
              )}
              {detail.state === "conflict" && (
                <div className="hint">
                  <CircleAlert />
                  此名称已被 {detail.conflict} 占用，请先处理同名安装。
                </div>
              )}
              {detail.state === "changed" && (
                <div className="hint">
                  <CircleAlert />
                  入口被改动或缺失，请核对 {data.dest}/{detail.name}。
                </div>
              )}
              {detail.state === "managed" && (
                <div className="hint">
                  <Check />
                  当前版本 {detail.current} · {data.dest}/{detail.name}
                </div>
              )}
              <div className="buttons">
                {!detail.retired && basketButton(detail, true)}
                {!detail.retired && (
                  <button
                    className="secondary"
                    disabled={!!busy}
                    onClick={() => download([detail])}
                  >
                    <ArrowDownToLine />
                    下载 ZIP
                  </button>
                )}
                {detail.state === "free" && (
                  <button
                    className="primary"
                    onClick={() => ask("install", [detail])}
                  >
                    <Plus />
                    安装
                  </button>
                )}
                {detail.state === "managed" && (
                  <>
                    <button
                      className="danger"
                      onClick={() => ask("remove", [detail])}
                    >
                      <Trash2 />
                      卸载
                    </button>
                    {detail.back && (
                      <button
                        className="secondary"
                        onClick={() => ask("rollback", [detail])}
                      >
                        <RotateCcw />
                        回滚
                      </button>
                    )}
                    {detail.update && (
                      <button
                        className="primary"
                        onClick={() => ask("update", [detail])}
                      >
                        更新
                      </button>
                    )}
                  </>
                )}
              </div>
            </>
          )}
          {dialog === "plan" && plan && (
            <>
              <h2>
                确认{actions[plan.action]} {plan.items.length} 个技能
              </h2>
              <p>
                {scopes[scope]} · {data.dest}
              </p>
              <div className="review">
                {plan.items.map((s) => (
                  <div key={s.id}>
                    {s.vendor ? <Brand id={s.vendor} /> : <Tile {...s} />}
                    <div>
                      <b>{s.name}</b>
                      <small>
                        {publisher(s)} ·{" "}
                        {plan.action === "rollback"
                          ? "上一个本地版本"
                          : plan.action === "remove"
                            ? s.current
                            : s.version}
                      </small>
                    </div>
                  </div>
                ))}
              </div>
              {plan.action === "remove" ? (
                <p>
                  只移除选中的 skillX 注册入口。保留本地版本缓存和其他技能。
                </p>
              ) : (
                <>
                  {plan.action === "install" && related.length > 0 && (
                    <div className="related">
                      <b>当前范围缺少关联技能</b>
                      <p>{related.map((r) => r.name).join("、")}</p>
                      <button
                        className="link"
                        onClick={() =>
                          ask("install", [...plan.items, ...related])
                        }
                      >
                        一并加入 {related.length} 项 <Plus size={14} />
                      </button>
                    </div>
                  )}
                  <ul>
                    {[...new Set(plan.items.flatMap((s) => s.needs))].map(
                      (n) => (
                        <li key={n}>{n}</li>
                      ),
                    )}
                  </ul>
                  <div className="hint">
                    <Info />
                    仅注册所选入口，同一插件的关联文件会缓存在本机。安装不会执行脚本或启用
                    MCP 服务。
                  </div>
                </>
              )}
              {new Set(plan.items.map((s) => s.name)).size <
                plan.items.length && (
                <div className="errorline">
                  同名技能需保留一个来源：{duplicates.join("、")}。
                  {plan.items
                    .filter((s) => duplicates.includes(s.name))
                    .map((s) => (
                      <div key={s.id}>
                        <button
                          className="link"
                          onClick={() =>
                            ask(
                              plan.action,
                              plan.items.filter((t) => t.id !== s.id),
                            )
                          }
                        >
                          从清单移除 {s.id}
                        </button>
                      </div>
                    ))}
                </div>
              )}
              <div className="buttons">
                <button className="secondary" disabled={!!busy} onClick={close}>
                  取消
                </button>
                <button
                  disabled={
                    !!busy ||
                    new Set(plan.items.map((s) => s.name)).size <
                      plan.items.length
                  }
                  className={plan.action === "remove" ? "danger" : "primary"}
                  onClick={activate}
                >
                  {busy || "确认" + actions[plan.action]}
                </button>
              </div>
            </>
          )}
          {err && (
            <div role="alert" className="errorline">
              {err}
            </div>
          )}
        </Dialog>
      )}
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
