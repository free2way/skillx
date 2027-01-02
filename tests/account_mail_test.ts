// In-memory Auth, REST and Resend adapters. No request leaves this process.
import { handler } from "../supabase/functions/account/service.ts";
function check(value: unknown) {
  if (!value) throw new Error("Account verification invariant failed");
}
Deno.test(
  "mail binding and reset use separate proofs, verified address and single redemption",
  async () => {
    const id = crypto.randomUUID(),
      addr = "recipient@example.org";
    let challenge: Record<string, string> | undefined,
      linked = false,
      delivered = "",
      changed = 0;
    const jobs: Promise<unknown>[] = [];
    const config = {
      host: "https://project.example.org",
      secret: "test-backend-only",
      apiKey: "test-client",
      sender: "skillX <noreply@example.org>",
      mailKey: "test-mail",
      background: (job: Promise<unknown>) => jobs.push(job),
      request: async (url: string, opts: RequestInit) => {
        const body = JSON.parse(String(opts.body || "{}"));
        const path = new URL(url).pathname;
        if (path === "/auth/v1/user")
          return Response.json({
            id,
            email: "sample@skillx.invalid",
            email_confirmed_at: "2027-01-01",
          });
        if (path === "/auth/v1/token")
          return Response.json({ user: { id }, access_token: "fresh" });
        if (path === "/auth/v1/logout") return Response.json({});
        if (path === "/rest/v1/rpc/skillx_rate") return Response.json(true);
        if (path === "/rest/v1/skillx_recovery")
          return Response.json(
            opts.method === "GET" && linked
              ? [{ user_id: id, email: addr, verified_at: "2027-01-01" }]
              : [],
          );
        if (path === "/rest/v1/rpc/skillx_claim") {
          if (body.op.startsWith("send-")) {
            challenge = body;
            return Response.json(true);
          }
          if (
            challenge?.op !== "send-" + body.op ||
            body.ticket !== challenge?.ticket ||
            body.digest !== challenge?.digest ||
            body.who !== id ||
            body.addr !== addr
          )
            return Response.json(false);
          if (body.op === "bind") linked = true;
          challenge = undefined;
          return Response.json(true);
        }
        if (url === "https://api.resend.com/emails") {
          check(body.to.length === 1 && body.to[0] === addr);
          delivered = body.text.match(/\d{8}/)[0];
          return Response.json({ id: crypto.randomUUID() });
        }
        if (path === "/auth/v1/admin/users/" + id) {
          check(opts.method === "PUT");
          changed++;
          return Response.json({ id });
        }
        throw Error("Unrecognized test request");
      },
    };
    const handle = handler(config);
    const send = async (op: string, data = {}, token = false) =>
      handle(
        new Request(config.host, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            apikey: "test-client",
            ...(token ? { Authorization: "Bearer session" } : {}),
          },
          body: JSON.stringify({ op, email: addr, ...data }),
        }),
      );
    check((await send("send-bind", { current: "test" })).status === 401);
    const anonymous = await send("send-reset");
    await Promise.all(jobs);
    check(anonymous.ok && !delivered);
    const sent = await send("send-bind", { current: "test" }, true);
    const result = await sent.json();
    check(
      result.ticket && delivered && !JSON.stringify(result).includes(delivered),
    );
    const args = { ticket: result.ticket, code: delivered };
    check(
      !(await send("bind", { ...args, email: "other@example.org" }, true)).ok,
    );
    check((await send("bind", args, true)).ok && linked);
    check(!(await send("bind", args, true)).ok);
    const reset = await send("send-reset");
    await Promise.all(jobs);
    const proof = {
      ticket: (await reset.json()).ticket,
      code: delivered,
      next: "replacement-for-test",
    };
    check(!(await send("reset", { ...proof, code: "bad" })).ok);
    check((await send("reset", proof)).ok);
    check(!(await send("reset", proof)).ok && changed === 1);
  },
);
