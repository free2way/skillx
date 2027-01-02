import { apiKey } from "./client.ts";
import { handler } from "./service.ts";

declare const EdgeRuntime: { waitUntil(task: Promise<unknown>): void };
Deno.serve(
  handler({
    host: Deno.env.get("SUPABASE_URL")!,
    secret: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    apiKey,
    sender: Deno.env.get("SKILLX_MAIL_FROM"),
    mailKey: Deno.env.get("RESEND_API_KEY"),
    request: fetch,
    background: (task) => EdgeRuntime.waitUntil(task),
  }),
);
