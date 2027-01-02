import React, { useEffect, useState } from "react";
import type { GoTrueClient } from "@supabase/auth-js";
import {
  ArrowLeft,
  ChevronRight,
  KeyRound,
  Mail,
  ShieldCheck,
  UserRound,
} from "lucide-react";
import { apiKey, url } from "./supabase";
type Page =
  "settings" | "nickname" | "change" | "generate" | "bind" | "reset" | "backup";
type Info = {
  mail: boolean;
  email?: string;
  verifiedAt?: string;
  backup?: boolean;
};
const errors: Record<string, string> = {
  current: "当前密码不正确，请重新输入。",
  same: "新密码必须与原密码不同。",
  login: "登录已过期，请重新登录。",
  password: "密码至少 10 位，最多 72 字节。",
  update: "未能修改密码。请换一个新密码，找回时需重新获取凭证。",
  unavailable: "此邮箱无法绑定，请换一个邮箱。",
  address: "请输入有效邮箱。",
  rate: "操作过于频繁，请稍后再试。",
  mail: "邮件服务暂不可用，请稍后再试。",
  invalid_proof: "验证码或恢复码无效、过期或已经使用。",
};
const serviceError = "无法连接账号服务，请检查网络后重试。";
export async function accountRequest(
  auth: GoTrueClient,
  id: string | undefined,
  op: string,
  body: Record<string, string> = {},
) {
  const headers: Record<string, string> = {
    apikey: apiKey,
    "Content-Type": "application/json",
  };
  if (id) {
    const {
      data: { session },
    } = await auth.getSession();
    if (!session || session.user.id !== id) throw Error(errors.login);
    headers.Authorization = "Bearer " + session.access_token;
  }
  const res = await fetch(url + "/functions/v1/account", {
    method: "POST",
    headers,
    body: JSON.stringify({ ...body, op }),
    signal: AbortSignal.timeout(25000),
    redirect: "error",
  }).catch(() => {
    throw Error(serviceError);
  });
  const result = await res.json();
  if (!res.ok) throw Error(errors[result.error] || serviceError);
  return result;
}
const titles = {
  settings: "账号与安全",
  nickname: "编辑昵称",
  change: "修改密码",
  generate: "一次性恢复码",
  bind: "绑定邮箱",
  reset: "通过邮箱找回",
  backup: "使用恢复码找回",
};
export function Security({
  auth,
  id,
  nickname,
  back,
  done,
}: {
  auth: GoTrueClient;
  id?: string;
  nickname: string;
  back: () => void;
  done: (note: string) => void;
}) {
  const [page, view] = useState<Page>(id ? "settings" : "reset"),
    [info, show] = useState<Info>(),
    [busy, wait] = useState(false),
    [error, fail] = useState(""),
    [message, tell] = useState(""),
    [secret, reveal] = useState(""),
    [email, address] = useState(""),
    [ticket, issued] = useState(""),
    [cooldown, count] = useState(0);
  useEffect(() => {
    let alive = true;
    accountRequest(auth, id, id ? "profile" : "status")
      .then((v) => {
        if (alive) show(v);
      })
      .catch((e) => {
        if (alive) fail(e.message);
      });
    return () => {
      alive = false;
    };
  }, [id, auth]);
  useEffect(() => {
    if (!cooldown) return;
    const timer = setTimeout(() => count(cooldown - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);
  function go(p: Page) {
    view(p);
    fail("");
    tell("");
    reveal("");
    issued("");
    address("");
  }
  const mail = page === "bind" || page === "reset";
  const needsNew =
    page === "change" || page === "backup" || (page === "reset" && !!ticket);
  const verify =
    page === "generate" || page === "change" || (page === "bind" && !ticket);
  const options = [
    {
      key: "nickname",
      label: "编辑昵称",
      icon: UserRound,
      note: nickname || "设置显示名称",
    },
    {
      key: "change",
      label: "修改密码",
      icon: KeyRound,
      note: "验证当前密码后修改",
    },
    {
      key: "bind",
      label: info?.email ? "更换邮箱" : "绑定邮箱",
      icon: Mail,
      note:
        info?.email ||
        (info?.mail === false
          ? "邮件服务暂不可用"
          : "验证后可通过邮箱找回密码"),
    },
    {
      key: "generate",
      label: "一次性恢复码",
      icon: ShieldCheck,
      note: info?.backup ? "已设置 · 可重新生成" : "没有邮件也能找回密码",
    },
  ] as const;
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (busy) return;
    const form = new FormData(e.currentTarget);
    const value = (key: string) => String(form.get(key) || "");
    const next = value("next"),
      current = value("current"),
      code = value("code").trim().toLowerCase().replace(/[ -]/g, "");
    fail("");
    tell("");
    if (needsNew) {
      if (next !== value("repeat")) return fail("两次输入的新密码不一致。");
      if (next.length < 10 || new TextEncoder().encode(next).length > 72)
        return fail(errors.password);
      if (current === next) return fail(errors.same);
    }
    wait(true);
    try {
      if (page === "nickname") {
        const name = value("nickname").trim();
        if (!name) return fail("请输入昵称。");
        const { error } = await auth.updateUser({ data: { nickname: name } });
        if (error) return fail("保存失败，请稍后再试。");
        done("昵称已更新。");
        return;
      }
      if (mail && !ticket) {
        const addr = value("email").trim();
        const result = await accountRequest(auth, id, "send-" + page, {
          email: addr,
          current,
        });
        address(addr);
        issued(result.ticket);
        count(60);
        tell(
          id
            ? "请查收邮件，在 10 分钟内完成验证。"
            : "若该邮箱已绑定，你将收到验证码。验证码 10 分钟内有效。",
        );
        return;
      }
      if (page === "generate") {
        const result = await accountRequest(auth, id, page, { current });
        reveal(result.recovery.match(/.{4}/g).join("-"));
        show((prev) => ({ ...prev!, backup: true }));
        return;
      }
      if (page === "bind") {
        await accountRequest(auth, id, page, { ticket, email, code });
        done("邮箱已验证并绑定。登录名保持不变。");
        return;
      }
      if (page === "change") {
        await accountRequest(auth, id, page, { current, next });
        const { error } = await auth.signOut({ scope: "local" });
        if (error) {
          fail("密码已更新，请退出后使用新密码登录。");
          return;
        }
        done("密码已更新，请使用新密码登录。");
        return;
      }
      await accountRequest(auth, undefined, page, {
        ticket,
        email,
        code,
        next,
        name: value("name").trim().toLowerCase(),
      });
      done("密码已重置，请用原用户名和新密码登录。");
    } catch (e) {
      fail(e instanceof Error ? e.message : serviceError);
    } finally {
      wait(false);
    }
  }
  return (
    <section className="security">
      {page !== "settings" && (
        <div className="securityTitle">
          <button
            aria-label="返回"
            disabled={busy}
            onClick={() => (id ? go("settings") : back())}
          >
            <ArrowLeft size={17} />
          </button>
          <strong>{titles[page]}</strong>
        </div>
      )}
      {page === "settings" ? (
        <div className="securityLinks">
          {options.map((o) => (
            <button key={o.key} aria-label={o.label} onClick={() => go(o.key)}>
              <o.icon size={18} />
              <span>
                {o.label}
                <small>{o.note}</small>
              </span>
              <ChevronRight size={16} />
            </button>
          ))}
        </div>
      ) : secret ? (
        <div className="recoveryKey">
          <strong>现在保存恢复码</strong>
          <code>{secret}</code>
          <p>
            只显示这一次。请保存在密码管理器中，不要分享给任何人。新码会替代旧码，重置密码后需重新生成。
          </p>
          <button className="acctSubmit" onClick={() => go("settings")}>
            已保存
          </button>
        </div>
      ) : (
        <form key={page + ticket} onSubmit={submit}>
          {page === "nickname" && (
            <label>
              昵称
              <input
                name="nickname"
                maxLength={24}
                required
                autoComplete="nickname"
                defaultValue={nickname}
              />
              <p>昵称仅用于显示，登录名不会改变。</p>
            </label>
          )}
          {page === "generate" && (
            <p>
              忘记密码时，可用用户名和恢复码重置密码。重新生成后，旧码立即失效。
            </p>
          )}
          {page === "backup" && (
            <>
              <label>
                用户名
                <input
                  required
                  name="name"
                  autoCapitalize="none"
                  autoComplete="username"
                />
              </label>
              <label>
                恢复码
                <input
                  type="password"
                  name="code"
                  required
                  autoComplete="off"
                  placeholder="输入已保存的恢复码"
                />
              </label>
            </>
          )}
          {mail && !ticket && (
            <>
              <p>
                {info?.mail === false
                  ? "邮件服务暂不可用。可使用提前保存的恢复码。"
                  : id
                    ? "请输入你能收信的邮箱。新邮箱验证成功前，原有绑定不变。"
                    : "填写个人中心已验证的邮箱，我们会发送一次性验证码。"}
              </p>
              <label>
                {id ? "新邮箱" : "已绑定邮箱"}
                <input
                  type="email"
                  required
                  name="email"
                  maxLength={254}
                  defaultValue={email}
                  autoComplete="email"
                  placeholder="name@example.com"
                />
              </label>
            </>
          )}
          {mail && ticket && (
            <label>
              邮箱验证码<p>{email}</p>
              <input
                name="code"
                required
                autoComplete="one-time-code"
                inputMode="numeric"
                pattern="[0-9]{8}"
                maxLength={8}
                placeholder="8 位数字"
              />
            </label>
          )}
          {verify && (
            <label>
              当前密码
              <input
                type="password"
                required
                name="current"
                autoComplete="current-password"
              />
            </label>
          )}
          {needsNew && (
            <>
              <label>
                新密码
                <input
                  required
                  name="next"
                  type="password"
                  minLength={10}
                  autoComplete="new-password"
                  placeholder="至少 10 位，最多 72 字节"
                />
              </label>
              <label>
                确认新密码
                <input
                  required
                  name="repeat"
                  type="password"
                  minLength={10}
                  autoComplete="new-password"
                />
              </label>
            </>
          )}
          {message && <p role="status">{message}</p>}
          <button
            className="acctSubmit"
            disabled={busy || (mail && !ticket && info?.mail === false)}
          >
            {busy
              ? "处理中…"
              : mail && !ticket
                ? "发送验证码"
                : page === "nickname"
                  ? "保存昵称"
                  : page === "generate"
                    ? "生成恢复码"
                    : page === "bind"
                      ? "确认绑定"
                      : page === "change"
                        ? "确认修改"
                        : "重置密码"}
          </button>
          {mail && ticket && (
            <button
              className="acctSwitch"
              type="button"
              disabled={busy || cooldown > 0}
              onClick={() => {
                issued("");
                tell("");
                fail("");
              }}
            >
              {cooldown ? cooldown + " 秒后可重新申请" : "重新申请验证码"}
            </button>
          )}
        </form>
      )}
      {error && (
        <p className="bad" role="alert">
          {error}
        </p>
      )}
      {!id && (
        <button
          className="acctSwitch"
          disabled={busy}
          onClick={() => go(page === "backup" ? "reset" : "backup")}
        >
          {page === "backup" ? "通过邮箱找回" : "使用恢复码找回"}
        </button>
      )}
    </section>
  );
}
