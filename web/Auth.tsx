import React, { useState, useEffect } from "react";
import {
  KeyRound,
  ShieldCheck,
  Plus,
  RefreshCw,
  Trash2,
  Github,
  LockKeyhole,
  Activity,
  LoaderCircle,
  CheckCircle2,
  AlertCircle,
} from "lucide-react";
import { api, Dialog } from "./shared";
type Auth = {
  id: string;
  kind: "github" | "bearer" | "api";
  url: string;
  label: string;
  header: string;
  linked: boolean;
};
type Vault = { persistent: boolean; items: Auth[] };
const labels = {
  github: "GitHub Token",
  bearer: "Bearer Token",
  api: "API Key",
};
const err = (e: unknown) => (e instanceof Error ? e.message : "操作未完成");
function useVault() {
  const [vault, set] = useState<Vault>(),
    [error, fail] = useState("");
  async function reload() {
    try {
      set(await api("vault/list"));
      fail("");
    } catch (e) {
      fail(err(e));
    }
  }
  useEffect(() => {
    reload();
  }, []);
  return { vault, reload, error };
}
function Form({
  mode,
  entry,
  scope,
  url,
  close,
  saved,
  persistent,
}: {
  mode: "add" | "rotate" | "delete";
  entry?: Auth;
  scope?: "github" | "mcp";
  url?: string;
  close: () => void;
  saved: (id: string) => void;
  persistent?: boolean;
}) {
  const [kind, type] = useState<Auth["kind"]>(
      entry?.kind || (scope === "mcp" ? "bearer" : "github"),
    ),
    [label, title] = useState(entry?.label || ""),
    [address, bind] = useState(entry?.url || url || ""),
    [header, change] = useState("X-API-Key"),
    [secret, update] = useState(""),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const action = { add: "添加凭据", rotate: "更新密钥", delete: "删除凭据" }[
    mode
  ];
  async function submit() {
    wait(true);
    fail("");
    try {
      const result = await api("vault/" + mode, {
        id: entry?.id,
        kind,
        label,
        secret,
        url: address,
        header,
      });
      update("");
      saved(result.id);
    } catch (e) {
      fail(err(e));
      wait(false);
    }
  }
  return (
    <Dialog
      close={() => {
        if (!busy) close();
      }}
      label={action}
    >
      <h2>{action}</h2>
      {mode === "add" ? (
        <>
          <label className="field">
            认证方式
            <select
              className="selectbox"
              value={kind}
              onChange={(e) => {
                type(e.target.value as Auth["kind"]);
                update("");
              }}
            >
              {(Object.keys(labels) as Auth["kind"][])
                .filter(
                  (k) => !scope || (scope === "github") === (k === "github"),
                )
                .map((k) => (
                  <option value={k} key={k}>
                    {labels[k]}
                  </option>
                ))}
            </select>
          </label>
          <label className="field">
            凭据名称
            <input
              placeholder={
                kind === "github" ? "如 团队代码库" : "如 工作区 API"
              }
              maxLength={50}
              value={label}
              onChange={(e) => title(e.target.value)}
            />
          </label>
          {kind !== "github" && (
            <label className="field">
              绑定服务地址
              <input
                value={address}
                readOnly={!!url}
                onChange={(e) => bind(e.target.value)}
                placeholder="https://example.com/mcp"
              />
            </label>
          )}
          {kind === "api" && (
            <label className="field">
              请求头名称
              <input value={header} onChange={(e) => change(e.target.value)} />
            </label>
          )}
        </>
      ) : (
        <p>
          {label} · {labels[kind]}
          <br />
          {address}
        </p>
      )}
      {mode === "delete" ? (
        <div className="hint">
          <AlertCircle />
          删除后无法恢复。此操作不会在服务商处撤销令牌。
        </div>
      ) : (
        <>
          <label className="field">
            {mode === "rotate" ? "新密钥" : "令牌或密钥"}
            <input
              type="password"
              autoComplete="new-password"
              spellCheck={false}
              value={secret}
              onChange={(e) => update(e.target.value)}
              placeholder="只填写值，无需 Bearer 前缀"
            />
          </label>
          {kind === "github" && (
            <small>
              建议使用仅限指定仓库、Contents 只读的精细权限令牌。{" "}
              <a
                href="https://github.com/settings/personal-access-tokens/new"
                target="_blank"
                rel="noreferrer"
                className="link"
              >
                前往 GitHub 创建 ↗
              </a>
            </small>
          )}
          <div className="hint">
            <ShieldCheck />
            {persistent
              ? "保存在 macOS 钥匙串中，保存后不会显示密钥。"
              : "当前仅存于本次服务内存，退出后清除。桌面版可保存到 macOS 钥匙串。"}
          </div>
        </>
      )}
      {error && (
        <div role="alert" className="errorline">
          {error}
        </div>
      )}
      <div className="buttons">
        <button className="secondary" disabled={busy} onClick={close}>
          取消
        </button>
        <button
          className={mode === "delete" ? "danger" : "primary"}
          disabled={busy || (mode !== "delete" && (!secret || !label))}
          onClick={submit}
        >
          确认{action}
        </button>
      </div>
    </Dialog>
  );
}
export function Credentials({
  search,
  notice,
}: {
  search: string;
  notice: (s: string) => void;
}) {
  const { vault, reload, error } = useVault();
  const [form, edit] = useState<{
    mode: "add" | "rotate" | "delete";
    entry?: Auth;
  }>();
  const visible =
    vault?.items.filter((a) =>
      [a.label, a.url, labels[a.kind]]
        .join(" ")
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
    ) || [];
  return (
    <section className="connect">
      <div className="heading">
        <div className="headtitle">
          <h1>认证管理</h1>
          <span className="counter">{visible.length}</span>
        </div>
        <button className="primary" onClick={() => edit({ mode: "add" })}>
          <Plus />
          添加凭据
        </button>
      </div>
      <div className="vault-banner">
        <span>
          <ShieldCheck size={30} />
        </span>
        <div>
          <h2>{vault?.persistent ? "macOS 钥匙串" : "临时会话"}</h2>
          <p>
            {vault?.persistent
              ? "密钥由系统保管。更新后，新连接将使用新密钥。"
              : "密钥在本地服务退出时清除。请使用桌面版持久保存并关联 MCP 客户端。"}
          </p>
        </div>
      </div>
      {error && <div className="errorline">{error}</div>}
      {[true, false].map((gh) => {
        const items = visible.filter((a) => (a.kind === "github") === gh);
        return (
          <React.Fragment key={String(gh)}>
            <div className="subheading">
              <h2>{gh ? "GitHub 仓库访问" : "MCP 服务认证"}</h2>
              <span className="counter">{items.length}</span>
            </div>
            <div className="connect-panel">
              {!items.length ? (
                <div className="vault-empty">
                  {gh ? <Github /> : <LockKeyhole />}
                  <div>
                    <b>
                      {search
                        ? "没有匹配的凭据"
                        : gh
                          ? "连接私有仓库"
                          : "为指定地址保存密钥"}
                    </b>
                    <small>
                      {gh
                        ? "使用 GitHub 个人访问令牌读取已授权的仓库。"
                        : "支持 Bearer Token 和自定义 API Key 请求头。"}
                    </small>
                  </div>
                  <button
                    className="secondary"
                    onClick={() =>
                      edit({
                        mode: "add",
                        entry: { kind: gh ? "github" : "bearer" } as Auth,
                      })
                    }
                  >
                    添加
                  </button>
                </div>
              ) : (
                items.map((a) => (
                  <div className="serviceRow" key={a.id}>
                    <span className="tile t2">
                      {gh ? <Github /> : <KeyRound />}
                    </span>
                    <div className="flextext">
                      <b>{a.label}</b>
                      <small>{a.url}</small>
                    </div>
                    <span className="statuslabel">
                      {labels[a.kind]}
                      {a.linked ? " · 已关联" : ""}
                    </span>
                    <div className="serviceActions">
                      <button
                        className="bare"
                        aria-label={"更新 " + a.label}
                        onClick={() => edit({ mode: "rotate", entry: a })}
                      >
                        <RefreshCw size={16} />
                      </button>
                      <button
                        className="bare"
                        aria-label={"删除 " + a.label}
                        onClick={() => edit({ mode: "delete", entry: a })}
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </React.Fragment>
        );
      })}
      {form && (
        <Form
          {...form}
          persistent={vault?.persistent}
          close={() => edit(undefined)}
          saved={() => {
            edit(undefined);
            reload();
            notice("凭据已" + (form.mode === "delete" ? "删除" : "保存"));
          }}
        />
      )}
    </section>
  );
}
export function AuthPicker({
  scope,
  url,
  id,
  choose,
}: {
  scope: "github" | "mcp";
  url?: string;
  id?: string;
  choose: (id: string) => void;
}) {
  const { vault, reload, error } = useVault(),
    [adding, open] = useState(false);
  const options =
    vault?.items.filter((c) =>
      scope === "github"
        ? c.kind === "github"
        : c.kind !== "github" && c.url === url?.trim(),
    ) || [];
  const unavailable = id && !options.some((c) => c.id === id);
  return (
    <div className="authpicker">
      <label className="field">
        {scope === "github" ? "访问方式" : "认证凭据"}
        <select
          className="selectbox"
          value={id || ""}
          onChange={(e) => choose(e.target.value)}
        >
          <option value="">{scope === "github" ? "公开访问" : "无认证"}</option>
          {unavailable && (
            <option value={id} disabled>
              请重新选择凭据
            </option>
          )}
          {options.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label} · {labels[c.kind]}
            </option>
          ))}
        </select>
      </label>
      <button
        className="secondary"
        type="button"
        disabled={scope === "mcp" && !url?.startsWith("https://")}
        onClick={() => open(true)}
      >
        <KeyRound size={15} />
        新增凭据
      </button>
      {error && <small>{error}</small>}
      {adding && (
        <Form
          mode="add"
          scope={scope}
          url={url}
          close={() => open(false)}
          saved={async (uid) => {
            await reload();
            choose(uid);
            open(false);
          }}
          persistent={vault?.persistent}
        />
      )}
    </div>
  );
}
type Draft = {
  transport: string;
  command?: string;
  args?: string[];
  url?: string;
  auth?: string;
};
type Result = {
  ok: boolean;
  version?: string;
  ms?: number;
  message?: string;
  capabilities?: string[];
};
export function Probe({ draft }: { draft: Draft }) {
  const [busy, wait] = useState(false),
    [result, show] = useState<Result>(),
    [confirm, ask] = useState(false);
  const local = draft.transport === "stdio";
  async function test() {
    ask(false);
    wait(true);
    show(undefined);
    try {
      show(
        await api("mcp/test", {
          ...draft,
          args: (draft.args || []).filter(Boolean),
          confirmLocal: local,
        }),
      );
    } catch (e) {
      show({ ok: false, message: err(e) });
    } finally {
      wait(false);
    }
  }
  return (
    <div className="testbar">
      <button
        className="secondary"
        disabled={busy || !(local ? draft.command : draft.url)}
        onClick={() => (local ? ask(true) : test())}
      >
        {busy ? (
          <LoaderCircle className="spin" size={16} />
        ) : (
          <Activity size={16} />
        )}
        {busy ? "正在握手…" : "测试连接"}
      </button>
      {result && (
        <span role="status" className={result.ok ? "passed" : "failed"}>
          {result.ok ? <CheckCircle2 size={16} /> : <AlertCircle size={16} />}
          {result.ok
            ? "已连接 · " +
              result.ms +
              " ms · " +
              result.version +
              (result.capabilities?.length
                ? " · " + result.capabilities.join(" / ")
                : "")
            : result.message}
        </span>
      )}
      {confirm && (
        <Dialog label="测试本地命令" close={() => ask(false)}>
          <h2>测试本地命令</h2>
          <p>
            将实际运行下列程序。程序可使用当前用户的权限，请核对路径及参数。
          </p>
          <pre>
            {JSON.stringify([draft.command, ...(draft.args || [])], null, 2)}
          </pre>
          <div className="buttons">
            <button className="secondary" onClick={() => ask(false)}>
              取消
            </button>
            <button className="primary" onClick={test}>
              确认运行
            </button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
