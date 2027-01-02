import React, { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AuthClient } from "@supabase/auth-js";
import {
  CircleUserRound,
  RefreshCw,
  X,
  LogOut,
  ArrowRight,
  ShoppingBag,
} from "lucide-react";
import { url, apiKey } from "./supabase";
import { type Lists } from "./listSync";
import { Security } from "./Security";
import "./account.css";

type Edits = Record<string, number | true | null>;
type Profile = {
  id: string;
  username: string;
  nickname: string;
  joined: string;
  items: Edits;
  pending: Edits;
};
type StorageApi = (op: string, obj?: unknown) => Promise<any>;
const storageKey = "skillx-session-v1";
function createAuth(api?: StorageApi) {
  const auth = new AuthClient({
    url: url + "/auth/v1",
    headers: { apikey: apiKey },
    storageKey,
    detectSessionInUrl: false,
    storage: api
      ? {
          getItem: async (key) =>
            key === storageKey ? (await api("get")).value : null,
          setItem: async (key, value) => {
            if (key === storageKey) await api("set", { value });
          },
          removeItem: async (key) => {
            if (key === storageKey) await api("clear");
          },
        }
      : undefined,
  });
  return auth;
}
function keys(items: Edits, kind: string) {
  return Object.keys(items)
    .filter((k) => k.startsWith(kind + ":") && items[k])
    .map((k) => k.slice(2));
}
function clean(input: Edits, ids: Set<string>) {
  const out: Edits = {};
  for (const [key, v] of Object.entries(input)) {
    if (!ids.has(key.slice(2))) continue;
    if (
      (/^[fq]:/.test(key) && v === true) ||
      (key.startsWith("d:") && typeof v === "number" && v > 0 && v < 1e14)
    )
      out[key] = v;
  }
  return out;
}
export function useAccount(ids: Set<string>, guest: Lists, store?: StorageApi) {
  const [auth] = useState(() => createAuth(store));
  const writes = useRef(Promise.resolve());
  const restored = useRef("");
  const [ready, prepared] = useState("");
  function cache(id: string, pending: Edits) {
    const key = "sx.changes." + id;
    if (store) {
      writes.current = writes.current
        .then(async () => {
          await store("pending", { id, pending });
        })
        .catch(() => warn("无法暂存更改，请等待同步完成。"));
    } else {
      try {
        if (Object.keys(pending).length)
          sessionStorage.setItem(key, JSON.stringify(pending));
        else sessionStorage.removeItem(key);
      } catch {
        warn("暂存失败，请等待同步完成。");
      }
    }
  }
  const [me, set] = useState<Profile>(),
    [status, tell] = useState(""),
    [warning, warn] = useState("");
  const current = useRef<Profile | undefined>(undefined),
    running = useRef(false),
    active = useRef(ids);
  active.current = ids;
  function update(user?: Profile) {
    current.current = user;
    set(user);
  }
  useEffect(() => {
    const {
      data: { subscription },
    } = auth.onAuthStateChange((_event, session) => {
      const label = session?.user.user_metadata?.nickname;
      const nickname =
        typeof label === "string" ? label.trim().slice(0, 24) : "";
      const prev = current.current;
      if (session?.user.id === prev?.id) {
        if (prev && prev.nickname !== nickname) update({ ...prev, nickname });
        return;
      }
      warn("");
      tell("");
      prepared("");
      restored.current = "";
      if (!session) return update();
      update({
        id: session.user.id,
        username: session.user.email?.split("@")[0] || "",
        nickname,
        joined: new Date(session.user.created_at).toLocaleDateString("zh-CN"),
        items: {},
        pending: {},
      });
    });
    return () => subscription.unsubscribe();
  }, [auth]);
  useEffect(() => {
    if (!me || !ids.size || restored.current === me.id) return;
    const id = me.id;
    restored.current = id;
    async function restore() {
      let saved: Edits = {};
      try {
        await writes.current;
        const data = store
          ? (await store("read", { id })).pending
          : JSON.parse(sessionStorage.getItem("sx.changes." + id) || "{}");
        for (const [key, value] of Object.entries(data)) {
          if (value === null && /^[fqd]:/.test(key) && ids.has(key.slice(2)))
            saved[key] = null;
        }
        saved = { ...saved, ...clean(data, ids) };
      } catch {
        warn("无法读取上次暂存的更改");
      }
      const p = current.current;
      if (p?.id !== id) return;
      const pending = { ...saved, ...p.pending };
      update({ ...p, pending, items: { ...p.items, ...pending } });
      prepared(id);
    }
    void restore();
  }, [me?.id, ids.size]);
  function edit(edits: Edits) {
    const p = current.current;
    if (!p || p.id !== me?.id) return;
    const valid = Object.fromEntries(
      Object.entries(edits).filter(([key]) => ids.has(key.slice(2))),
    );
    if (!Object.keys(valid).length) return;
    const pending = { ...p.pending, ...valid };
    cache(p.id, pending);
    update({
      ...p,
      pending,
      items: { ...p.items, ...valid },
    });
    tell("有更改待同步");
  }
  async function sync() {
    const p = current.current;
    if (!p || p.id !== ready || running.current || !active.current.size) return;
    running.current = true;
    const sent = p.pending;
    try {
      const {
        data: { session },
      } = await auth.getSession();
      if (!session || session.user.id !== p.id) throw Error();
      const res = await fetch(url + "/rest/v1/rpc/skillx_sync", {
        method: "POST",
        headers: {
          apikey: apiKey,
          Authorization: "Bearer " + session.access_token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ edits: sent }),
        signal: AbortSignal.timeout(16000),
        keepalive: JSON.stringify(sent).length < 60000,
        redirect: "error",
      });
      if (!res.ok) throw Error();
      const items = clean(await res.json(), active.current);
      const latest = current.current;
      if (!latest || latest.id !== p.id) return;
      const pending = { ...latest.pending };
      for (const [key, v] of Object.entries(sent))
        if (pending[key] === v) delete pending[key];
      update({ ...latest, items: { ...items, ...pending }, pending });
      if (Object.keys(sent).length) cache(p.id, pending);
      tell(
        Object.keys(pending).length
          ? "有更改待同步"
          : "已同步 · " + new Date().toLocaleTimeString(),
      );
      warn("");
      if (Object.keys(pending).length) setTimeout(sync, 100);
    } catch {
      if (current.current?.id === p.id)
        warn("同步失败，将自动重试。请保持窗口打开，检查网络或重新登录。");
    } finally {
      running.current = false;
    }
  }
  const pending = JSON.stringify(me?.pending);
  useEffect(() => {
    if (!me || !ids.size || ready !== me.id) return;
    const run = () => {
      if (
        !document.hidden ||
        Object.keys(current.current?.pending || {}).length
      )
        void sync();
    };
    const timer = setTimeout(run, 50),
      interval = setInterval(run, 30000);
    window.addEventListener("focus", run);
    window.addEventListener("online", run);
    const guard = (e: BeforeUnloadEvent) => {
      if (Object.keys(current.current?.pending || {}).length) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    window.addEventListener("beforeunload", guard);
    return () => {
      clearTimeout(timer);
      clearInterval(interval);
      window.removeEventListener("focus", run);
      window.removeEventListener("online", run);
      window.removeEventListener("beforeunload", guard);
    };
  }, [me?.id, ids.size, pending, ready]);
  const values = me
    ? { likes: keys(me.items, "f"), list: keys(me.items, "q") }
    : guest;
  function replace(kind: keyof Lists, input: React.SetStateAction<string[]>) {
    const was = values[kind],
      next = typeof input === "function" ? input(was) : input;
    const edits: Edits = {};
    for (const id of new Set([...was, ...next]))
      if (was.includes(id) !== next.includes(id))
        edits[(kind === "likes" ? "f:" : "q:") + id] = next.includes(id)
          ? true
          : null;
    edit(edits);
  }
  function downloaded(rows: string[]) {
    const now = Date.now();
    edit(Object.fromEntries(rows.map((id) => ["d:" + id, now])));
  }
  const button = (
    <Account {...{ auth, me, guest, values, status, warning, sync, edit }} />
  );
  return { button, me, values, replace, downloaded };
}

function Account({
  auth,
  me,
  guest,
  values,
  status,
  warning,
  sync,
  edit,
}: {
  auth: ReturnType<typeof createAuth>;
  me?: Profile;
  guest: Lists;
  values: Lists;
  status: string;
  warning: string;
  sync: () => Promise<void>;
  edit: (e: Edits) => void;
}) {
  const [open, show] = useState(false),
    [register, mode] = useState(false),
    [busy, wait] = useState(false),
    [message, tell] = useState(""),
    [error, fail] = useState("");
  const ref = useRef<HTMLDialogElement>(null);
  const [panel, setPanel] = useState<"main" | "security" | "recover">("main");
  const label = me?.nickname || me?.username || "";
  function navigate(next: typeof panel) {
    setPanel(next);
    fail("");
    tell("");
    mode(false);
  }
  const secured = me ? panel === "security" : panel === "recover";
  useEffect(() => {
    if (open) ref.current?.scrollTo(0, 0);
  }, [panel, open]);
  useEffect(() => {
    if (open) ref.current?.showModal();
  }, [open]);
  function close() {
    show(false);
    setPanel("main");
    fail("");
    tell("");
    mode(false);
  }
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget);
    const name = String(form.get("name")).trim().toLowerCase(),
      password = String(form.get("password"));
    if (!/^[a-z0-9][a-z0-9_-]{2,31}$/.test(name)) {
      fail(
        "用户名需为 3 至 32 位英文字母、数字、下划线或短横线，以字母或数字开头。",
      );
      return;
    }
    if (new TextEncoder().encode(password).length > 72) {
      fail("密码不能超过 72 字节");
      return;
    }
    if (register && form.get("repeat") !== password) {
      fail("两次输入的密码不一致");
      return;
    }
    wait(true);
    fail("");
    tell("");
    try {
      if (register) {
        const res = await fetch(url + "/functions/v1/register", {
          method: "POST",
          headers: { apikey: apiKey, "Content-Type": "application/json" },
          body: JSON.stringify({ name, password }),
          redirect: "error",
          signal: AbortSignal.timeout(20000),
        });
        if (!res.ok) {
          fail(
            res.status === 409
              ? "用户名不可用，请换一个或直接登录。"
              : res.status === 429
                ? "注册过于频繁，请稍后重试。"
                : "注册未完成，请检查用户名和密码并重试。",
          );
          return;
        }
        tell("注册成功，请牢记用户名和密码。");
      }
      const { error } = await auth.signInWithPassword({
        email: name + "@skillx.invalid",
        password,
      });
      if (error) {
        fail(
          error.status === 429
            ? "登录过于频繁，请稍后再试。"
            : register
              ? "账号已创建，请切换到登录。"
              : "用户名或密码不正确，或网络暂不可用。",
        );
      }
    } catch {
      fail("连接失败，请检查网络并重试。");
    } finally {
      wait(false);
    }
  }
  async function logout() {
    wait(true);
    try {
      if (!me) return;

      const { error } = await auth.signOut({ scope: "local" });
      if (error) throw error;
      close();
    } catch {
      fail("未能退出，请检查网络后重试。");
    } finally {
      wait(false);
    }
  }
  const history = me
    ? keys(me.items, "d").sort(
        (a, b) => Number(me.items["d:" + b]) - Number(me.items["d:" + a]),
      )
    : [];
  return (
    <>
      <button
        className={
          "acctButton " + (me ? "signed" : "") + (warning ? " bad" : "")
        }
        aria-label={me ? "我的账号" : "登录或注册"}
        title={me ? "个人中心 · " + label : "登录或注册"}
        onClick={() => show(true)}
      >
        {me ? (
          <span>{Array.from(label)[0]?.toUpperCase()}</span>
        ) : (
          <>
            <CircleUserRound size={18} />
            <b>登录</b>
          </>
        )}
      </button>
      {open &&
        createPortal(
          <dialog
            className="cloudDialog acctDialog"
            aria-label="skillX 账号"
            ref={ref}
            onCancel={close}
            onClick={(e) => {
              if (e.target === e.currentTarget) close();
            }}
          >
            <div className="cloudInner">
              <button className="cloudExit" aria-label="关闭" onClick={close}>
                <X size={19} />
              </button>
              <div className={"cloudHeading " + (me ? "profileHead" : "")}>
                <span>
                  {me ? (
                    Array.from(label)[0]?.toUpperCase()
                  ) : (
                    <img src="/mark.svg" alt="" width="30" />
                  )}
                </span>
                <div>
                  <h2>
                    {me
                      ? label
                      : secured
                        ? "找回密码"
                        : register
                          ? "注册 skillX"
                          : "登录 skillX"}
                  </h2>
                  <p>
                    {me
                      ? "@" + me.username + " · " + me.joined + " 加入"
                      : secured
                        ? "重置密码后继续使用原来的用户名"
                        : "在 Web 和 Mac 之间同步你的技能"}
                  </p>
                </div>
              </div>
              {me && (
                <div className="acctSection">
                  <button
                    aria-pressed={!secured}
                    onClick={() => navigate("main")}
                  >
                    个人中心
                  </button>
                  <button
                    aria-pressed={secured}
                    onClick={() => navigate("security")}
                  >
                    账号与安全
                  </button>
                </div>
              )}
              {secured ? (
                <Security
                  key={me?.id || "guest"}
                  auth={auth}
                  id={me?.id}
                  nickname={me?.nickname || ""}
                  back={() => navigate("main")}
                  done={(note) => {
                    navigate("main");
                    tell(note);
                  }}
                />
              ) : me ? (
                <>
                  <div className="acctStats">
                    {[
                      [values.likes.length, "收藏"],
                      [values.list.length, "待下载"],
                      [history.length, "已下载"],
                    ].map(([n, label]) => (
                      <div key={label}>
                        <b>{n}</b>
                        {label}
                      </div>
                    ))}
                  </div>
                  <div className="acctLine">
                    <p className={warning ? "bad" : ""} role="status">
                      {warning || status || "正在同步…"}
                    </p>
                    <button onClick={() => sync()}>
                      <RefreshCw size={14} />
                      立即同步
                    </button>
                  </div>
                  {!!(guest.likes.length + guest.list.length) && (
                    <div className="acctLine">
                      <p>访客清单独立保留</p>
                      <button
                        onClick={() =>
                          edit(
                            Object.fromEntries(
                              [
                                ...guest.likes.map((id) => "f:" + id),
                                ...guest.list.map((id) => "q:" + id),
                              ].map((key) => [key, true]),
                            ),
                          )
                        }
                      >
                        合并本机公开条目
                      </button>
                    </div>
                  )}
                  <strong>最近下载</strong>
                  {!history.length ? (
                    <p>生成技能包后，可在这里查看每项技能的最近下载时间。</p>
                  ) : (
                    <div className="acctHistory">
                      {history.map((id) => (
                        <div className="acctLine" key={id}>
                          <p>
                            {id}
                            <small>
                              {new Date(
                                Number(me.items["d:" + id]),
                              ).toLocaleString()}
                            </small>
                          </p>
                          <button
                            title="加入下载清单"
                            aria-label={"重新加入 " + id}
                            disabled={values.list.includes(id)}
                            onClick={() => edit({ ["q:" + id]: true })}
                          >
                            <ShoppingBag size={16} />
                          </button>
                          <button
                            aria-label={"删除下载记录 " + id}
                            onClick={() => edit({ ["d:" + id]: null })}
                          >
                            <X size={15} />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  <button
                    disabled={busy}
                    className="acctSwitch"
                    onClick={logout}
                  >
                    <LogOut size={15} />
                    退出登录
                  </button>
                </>
              ) : (
                <>
                  <form onSubmit={submit} key={String(register)}>
                    <label>
                      用户名
                      <input
                        name="name"
                        type="text"
                        required
                        autoCapitalize="none"
                        autoComplete="username"
                        placeholder="3–32 位字母、数字、下划线或短横线"
                        maxLength={32}
                      />
                    </label>
                    <label>
                      密码
                      <input
                        name="password"
                        type="password"
                        required
                        autoComplete={
                          register ? "new-password" : "current-password"
                        }
                        minLength={register ? 10 : 1}
                        placeholder={register ? "至少 10 位" : "输入密码"}
                      />
                    </label>
                    {register && (
                      <label>
                        确认密码
                        <input
                          name="repeat"
                          type="password"
                          required
                          autoComplete="new-password"
                          minLength={10}
                        />
                      </label>
                    )}
                    {register && (
                      <p>
                        用户名不区分大小写。注册后可在「账号与安全」绑定邮箱或生成恢复码。
                      </p>
                    )}
                    <button className="acctSubmit" disabled={busy}>
                      {busy ? "连接中…" : register ? "创建账号" : "登录"}
                      <ArrowRight size={16} />
                    </button>
                  </form>
                  <div className="acctActions">
                    <button
                      className="acctSwitch"
                      disabled={busy}
                      onClick={() => {
                        mode(!register);
                        fail("");
                        tell("");
                      }}
                    >
                      {register ? "已有账号？登录" : "没有账号？注册"}
                    </button>
                    {!register && (
                      <button
                        className="acctSwitch"
                        disabled={busy}
                        onClick={() => navigate("recover")}
                      >
                        忘记密码？
                      </button>
                    )}
                  </div>
                  <p>
                    登录后，内置公开技能的收藏、清单与最近下载时间保存到
                    Supabase。访客清单可手动合并。私有仓库、凭据和文件内容留在本机。
                  </p>
                </>
              )}
              {message && (
                <p className="profileNote" role="status">
                  {message}
                </p>
              )}
              {error && (
                <p className="bad" role="alert">
                  {error}
                </p>
              )}
            </div>
          </dialog>,
          document.body,
        )}
    </>
  );
}
