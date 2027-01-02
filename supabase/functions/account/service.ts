type Options = {
  host: string;
  secret: string;
  apiKey: string;
  sender?: string;
  mailKey?: string;
  request: (url: string, options: RequestInit) => Promise<Response>;
  background: (task: Promise<unknown>) => void;
};
type RecordRow = {
  user_id: string;
  username: string;
  email: string | null;
  verified_at: string | null;
  backup_hash: string | null;
};
class Problem extends Error {
  constructor(
    public status: number,
    reason: string,
  ) {
    super(reason);
  }
}
const invalid = () => new Problem(400, "invalid_proof");
const encoder = new TextEncoder();
const hex = (bytes: ArrayBuffer) =>
  Array.from(new Uint8Array(bytes), (x) =>
    x.toString(16).padStart(2, "0"),
  ).join("");
function password(p: unknown): asserts p is string {
  if (typeof p !== "string" || p.length < 10 || encoder.encode(p).length > 72)
    throw new Problem(400, "password");
}
function email(input: unknown) {
  if (
    typeof input !== "string" ||
    input.length > 254 ||
    !/^[-a-z0-9._+]+@([a-z0-9-]+\.)+[a-z]{2,63}$/i.test(input) ||
    input.toLowerCase().endsWith(".invalid")
  )
    throw new Problem(400, "address");
  return input.toLowerCase();
}

export function handler(config: Options) {
  const { host, secret, apiKey, mailKey, sender, request } = config;
  const ready = !!(sender && mailKey);
  const signing = crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const protect = async (...values: string[]) =>
    hex(
      await crypto.subtle.sign(
        "HMAC",
        await signing,
        encoder.encode(JSON.stringify(["skillx-account-1", ...values])),
      ),
    );
  const post = async (
    path: string,
    data: unknown,
    method = "POST",
    token = secret,
  ) =>
    request(host + path, {
      method,
      headers: {
        apikey: token === secret ? secret : apiKey,
        Authorization: "Bearer " + token,
        "Content-Type": "application/json",
        Prefer: "resolution=merge-duplicates,return=minimal",
      },
      body: method === "GET" ? undefined : JSON.stringify(data),
      signal: AbortSignal.timeout(12000),
      redirect: "error",
    });
  async function rpc(name: string, data: unknown) {
    const res = await post("/rest/v1/rpc/skillx_" + name, data);
    if (!res.ok)
      throw new Problem(
        res.status === 409 ? 409 : 503,
        res.status === 409 ? "unavailable" : "service",
      );
    return (await res.json()) === true;
  }
  async function rate(
    bucket: string,
    value: string,
    max: number,
    seconds = 3600,
  ) {
    if (
      !(await rpc("rate", {
        scope_key: await protect("limit", bucket, value),
        max_count: max,
        seconds,
      }))
    )
      throw new Problem(429, "rate");
  }
  async function profile(
    field: "user_id" | "username" | "email",
    value: string,
  ): Promise<RecordRow | undefined> {
    const res = await post(
      "/rest/v1/skillx_recovery?" +
        field +
        "=eq." +
        encodeURIComponent(value) +
        "&limit=1",
      null,
      "GET",
    );
    if (!res.ok) throw new Problem(503, "service");
    return (await res.json())[0];
  }
  async function save(
    user_id: string,
    username: string,
    extra: Record<string, unknown> = {},
  ) {
    const res = await post("/rest/v1/skillx_recovery?on_conflict=user_id", {
      user_id,
      username,
      ...extra,
    });
    if (!res.ok) throw new Problem(503, "service");
  }
  async function identity(req: Request, current?: unknown) {
    const token = req.headers
      .get("authorization")
      ?.match(/^Bearer ([^ ]+)$/i)?.[1];
    if (!token) throw new Problem(401, "login");
    const res = await post("/auth/v1/user", null, "GET", token);
    if (!res.ok) throw new Problem(401, "login");
    const user = await res.json();
    if (
      !user.email_confirmed_at ||
      !/^([a-z0-9][a-z0-9_-]{2,31})@skillx\.invalid$/.test(user.email)
    )
      throw new Problem(401, "login");
    if (current !== undefined) {
      await rate("current", user.id, 10, 900);
      if (typeof current !== "string" || !current)
        throw new Problem(400, "current");
      // Validate the supplied password even on projects where current_password is optional.
      const checked = await request(
        host + "/auth/v1/token?grant_type=password",
        {
          method: "POST",
          headers: { apikey: apiKey, "Content-Type": "application/json" },
          body: JSON.stringify({ email: user.email, password: current }),
          redirect: "error",
          signal: AbortSignal.timeout(12000),
        },
      );
      if (!checked.ok)
        throw new Problem(
          checked.status === 429 ? 429 : 400,
          checked.status === 429 ? "rate" : "current",
        );
      const session = await checked.json();
      if (session.user.id !== user.id || !session.access_token)
        throw new Problem(401, "login");
      const signedOut = await post(
        "/auth/v1/logout?scope=local",
        {},
        "POST",
        session.access_token,
      );
      if (!signedOut.ok) throw new Problem(503, "service");
    }
    return { id: user.id as string, name: user.email.split("@")[0] as string };
  }
  async function change(id: string, next: string) {
    const res = await post(
      "/auth/v1/admin/users/" + id,
      { password: next },
      "PUT",
    );
    if (!res.ok) throw new Problem(400, "update");
  }
  async function claim(
    op: string,
    who: string,
    ticket: string | null,
    addr: string | null,
    digest: string,
  ) {
    return rpc("claim", { op, who, ticket, addr, digest });
  }
  async function issue(
    who: string,
    addr: string,
    ticket: string,
    purpose: "bind" | "reset",
  ) {
    const code = String(
      crypto.getRandomValues(new Uint32Array(1))[0] % 100000000,
    ).padStart(8, "0");
    const proof = await protect(purpose, who, addr, ticket, code);
    if (!(await claim("send-" + purpose, who, ticket, addr, proof)))
      throw invalid();
    const task = purpose === "bind" ? "绑定邮箱" : "重置密码";
    const result = await request("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: "Bearer " + mailKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: sender,
        to: [addr],
        subject: "skillX · " + task + "验证码",
        text:
          "你正在为 skillX 账号" +
          task +
          "。验证码为 " +
          code +
          "，10 分钟内有效。请勿将验证码告诉他人。如非本人操作，请忽略此邮件。",
      }),
      redirect: "error",
      signal: AbortSignal.timeout(10000),
    });
    if (!result.ok) throw new Problem(503, "mail");
  }
  return async (req: Request) => {
    const origin = req.headers.get("origin") || "";
    const allowed =
      origin === "https://skillx-gilt.vercel.app" ||
      /^http:\/\/127\.0\.0\.1:\d+$/.test(origin);
    const headers = {
      "Access-Control-Allow-Origin": allowed
        ? origin
        : "https://skillx-gilt.vercel.app",
      "Access-Control-Allow-Headers": "apikey, authorization, content-type",
      "Access-Control-Allow-Methods": "POST, OPTIONS",
      "Cache-Control": "no-store",
      Vary: "Origin",
    };
    const reply = (data: unknown, status = 200) =>
      Response.json(data, { status, headers });
    if (req.method === "OPTIONS") return new Response(null, { headers });
    if (
      req.method !== "POST" ||
      (origin && !allowed) ||
      req.headers.get("apikey") !== apiKey
    )
      return reply({ error: "forbidden" }, 403);
    try {
      if (
        !req.headers.get("content-type")?.startsWith("application/json") ||
        Number(req.headers.get("content-length")) > 4096
      )
        throw invalid();
      const raw = await req.text();
      if (raw.length > 4096) throw invalid();
      const input = JSON.parse(raw);
      const { op, current, next, ticket, code } = input;
      const ip =
        req.headers.get("cf-connecting-ip") ||
        req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ||
        "unknown";
      if (op === "status") return reply({ mail: ready });
      if (op === "profile") {
        const { id } = await identity(req);
        const row = await profile("user_id", id);
        return reply({
          mail: ready,
          email: row?.email || "",
          verifiedAt: row?.verified_at || null,
          backup: !!row?.backup_hash,
        });
      }
      if (
        ![
          "change",
          "generate",
          "backup",
          "send-bind",
          "send-reset",
          "bind",
          "reset",
        ].includes(op)
      )
        throw invalid();
      await rate("ip", ip, 60, 900);
      if (["change", "generate", "send-bind"].includes(op)) {
        if (!current) throw new Problem(400, "current");
        const { id, name } = await identity(req, current);
        if (op === "change") {
          password(next);
          if (next === current) throw new Problem(400, "same");
          await change(id, next);
          return reply({ ok: true });
        }
        if (op === "generate") {
          const value = hex(crypto.getRandomValues(new Uint8Array(16)).buffer);
          await save(id, name, {
            backup_hash: await protect("backup", id, value),
          });
          return reply({ recovery: value });
        }
        if (!ready) throw new Problem(503, "mail");
        const addr = email(input.email);
        await rate("bind", id, 5);
        await rate("mail", addr, 6);
        await rate("cooldown", addr, 1, 60);
        await save(id, name);
        const issued = crypto.randomUUID();
        await issue(id, addr, issued, "bind");
        return reply({ ticket: issued });
      }
      if (op === "backup") {
        password(next);
        if (
          !/^[a-z0-9][a-z0-9_-]{2,31}$/.test(input.name) ||
          !/^([0-9a-f]{32})$/.test(code)
        )
          throw invalid();
        await rate("backup", input.name, 6, 900);
        const row = await profile("username", input.name);
        if (
          !row ||
          !(await claim(
            op,
            row.user_id,
            null,
            null,
            await protect("backup", row.user_id, code),
          ))
        )
          throw invalid();
        await change(row.user_id, next);
        return reply({ ok: true });
      }
      const addr = email(input.email);
      if (op === "send-reset") {
        if (!ready) throw new Problem(503, "mail");
        await rate("mail", addr, 6);
        await rate("cooldown", addr, 1, 60);
        const issued = crypto.randomUUID();
        // Avoid disclosing whether an address has a linked account via timing or response.
        config.background(
          (async () => {
            const row = await profile("email", addr);
            if (row?.verified_at)
              await issue(row.user_id, addr, issued, "reset");
          })().catch(() => console.error("Recovery delivery unavailable")),
        );
        return reply({ ticket: issued });
      }
      if (
        typeof ticket !== "string" ||
        !/^[0-9a-f-]{36}$/.test(ticket) ||
        typeof code !== "string" ||
        !/^\d{8}$/.test(code)
      )
        throw invalid();
      if (op === "reset") password(next);
      const who =
        op === "bind"
          ? (await identity(req)).id
          : (await profile("email", addr))?.user_id;
      if (
        !who ||
        !(await claim(
          op,
          who,
          ticket,
          addr,
          await protect(op, who, addr, ticket, code),
        ))
      )
        throw invalid();
      if (op === "reset") await change(who, next);
      return reply({ ok: true });
    } catch (err) {
      if (err instanceof Problem)
        return reply({ error: err.message }, err.status);
      return reply({ error: "service" }, 503);
    }
  };
}
