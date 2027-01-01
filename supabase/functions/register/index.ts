// Public signup. Only this function can create a confirmed, non-deliverable identity.
import { apiKey } from "./client.ts";
Deno.serve(async (req) => {
  const origin = req.headers.get("origin") || "";
  const allowed =
    origin === "https://skillx-gilt.vercel.app" ||
    /^http:\/\/127\.0\.0\.1:\d+$/.test(origin);
  const headers = {
    "Access-Control-Allow-Origin": allowed
      ? origin
      : "https://skillx-gilt.vercel.app",
    "Access-Control-Allow-Headers": "apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Cache-Control": "no-store",
    Vary: "Origin",
  };
  const reply = (status: number) =>
    Response.json({ ok: status === 201 }, { status, headers });
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (
    req.method !== "POST" ||
    (origin && !allowed) ||
    req.headers.get("apikey") !== apiKey
  )
    return reply(403);
  if (
    !req.headers.get("content-type")?.startsWith("application/json") ||
    Number(req.headers.get("content-length")) > 2048
  )
    return reply(400);
  try {
    const text = await req.text();
    if (text.length > 2048) return reply(400);
    const { name, password } = JSON.parse(text);
    if (
      typeof name !== "string" ||
      !/^[a-z0-9][a-z0-9_-]{2,31}$/.test(name) ||
      typeof password !== "string" ||
      password.length < 10 ||
      new TextEncoder().encode(password).length > 72
    )
      return reply(400);
    const host = Deno.env.get("SUPABASE_URL")!;
    const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const post = (path: string, body: unknown) =>
      fetch(host + path, {
        method: "POST",
        headers: {
          apikey: key,
          Authorization: "Bearer " + key,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(body),
        redirect: "error",
      });
    const ip =
      req.headers.get("cf-connecting-ip") ||
      req.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() ||
      "unknown";
    const hash = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(ip + ":" + key),
    );
    const client_hash = Array.from(new Uint8Array(hash), (v) =>
      v.toString(16).padStart(2, "0"),
    ).join("");
    const limit = await post("/rest/v1/rpc/skillx_signup_allowed", {
      client_hash,
    });
    if (!limit.ok) return reply(503);
    if ((await limit.json()) !== true) return reply(429);
    const res = await post("/auth/v1/admin/users", {
      email: name + "@skillx.invalid",
      password,
      email_confirm: true,
    });
    if (res.ok) return reply(201);
    return reply(
      res.status === 422 || res.status === 409
        ? 409
        : res.status >= 500
          ? 503
          : 400,
    );
  } catch {
    return reply(400);
  }
});
