// Explicit opt-in only. Exercises the production Supabase project with a fresh test identity.
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { chromium } from "playwright-core";
import { spawn } from "node:child_process";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createServer } from "node:http";
if (!process.env.LIVE_ACCOUNT)
  throw Error("Set LIVE_ACCOUNT=1 to create a remote test user");
const home = await mkdtemp(join(tmpdir(), "sx-account-"));
const srv = spawn(
  "python3",
  ["-B", "server.py", "--port", "0", "--session-only"],
  { env: { ...process.env, HOME: home } },
);
const desktop = await new Promise((resolve) =>
  srv.stdout.once("data", (s) =>
    resolve(s.toString().trim().split(/\s+/).pop()),
  ),
);
const headers = Object.fromEntries(
  JSON.parse(await readFile("vercel.json", "utf8")).headers[0].headers.map(
    (h) => [h.key, h.value],
  ),
);
const server = createServer(async (req, res) => {
  const path = req.url === "/web" ? "web.html" : req.url.slice(1);
  if (!/^[a-z.-]+$/.test(path)) return res.writeHead(404).end();
  try {
    const bytes = await readFile("site-dist/" + path);
    res
      .writeHead(200, {
        ...headers,
        "Content-Type":
          {
            css: "text/css",
            html: "text/html;charset=utf-8",
            js: "text/javascript",
            svg: "image/svg+xml",
            json: "application/json",
          }[path.split(".").at(-1)] || "application/octet-stream",
      })
      .end(bytes);
  } catch {
    res.writeHead(404).end();
  }
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const website =
  (process.env.SITE || "http://127.0.0.1:" + server.address().port) + "/web";
const browser = await chromium.launch({ headless: true });
const user = "sxqa" + randomBytes(10).toString("hex"),
  password = randomBytes(20).toString("hex");
console.log("Disposable account", user);
const app = await browser.newPage(),
  web = await browser.newPage();
const errors = [];
const btn = (page, name) =>
  page.getByRole("button", { name, exact: true }).first();
const click = (page, name) => btn(page, name).click();
const synced = (page) =>
  page
    .locator(".acctDialog [role=status]")
    .filter({ hasText: "已同步" })
    .waitFor();
async function login(page, register) {
  await click(page, "登录或注册");
  if (register) await click(page, "没有账号？注册");
  await page.locator("input[name=name]").fill(user);
  await page.locator("input[name=password]").fill(password);
  if (register) await page.locator("input[name=repeat]").fill(password);
  await page.locator(".acctSubmit").click();
  await synced(page);
}
try {
  for (const p of [web, app]) {
    p.setDefaultTimeout(18000);
    p.on("pageerror", (err) => errors.push(err.message));
    p.on("response", (r) => {
      if (r.url().includes("supabase.co"))
        console.log(r.status(), new URL(r.url()).pathname);
    });
  }
  await web.goto(website);
  await click(web, "收藏 fix-ci");
  await login(web, true);
  await click(web, "合并本机公开条目");
  await web.locator(".acctStats b").first().getByText("1").waitFor();
  await click(web, "关闭");
  await click(web, "加入清单 fix-ci");
  await click(web, "下载清单 1");
  const zip = web.waitForEvent("download");
  await click(web, "下载 ZIP");
  await zip;
  await click(web, "关闭");
  await click(web, "我的账号");
  await web.locator(".acctHistory").waitFor();
  await synced(web);
  if (process.env.SHOTS)
    await web.screenshot({ path: join(process.env.SHOTS, "account.png") });
  await web.reload();
  await btn(web, "我的账号").waitFor();
  await app.goto(desktop);
  await login(app, false);
  assert.deepEqual(await app.locator(".acctStats b").allTextContents(), [
    "1",
    "1",
    "1",
  ]);
  await click(app, "关闭");
  await click(app, "下载清单 1");
  await click(app, "移出下载清单 fix-ci");
  await click(app, "我的收藏 1");
  await click(app, "取消收藏 fix-ci");
  await click(app, "我的账号");
  await synced(app);
  await click(web, "我的账号");
  await click(web, "立即同步");
  await web.waitForFunction(
    () =>
      [...document.querySelectorAll(".acctStats b")]
        .map((el) => el.textContent)
        .join("") === "001",
  );
  await click(web, "重新加入 cursor-team-kit/fix-ci");
  await synced(web);
  for (const p of [app, web]) {
    await click(p, "退出登录");
    await btn(p, "登录或注册").waitFor();
  }
  await btn(web, "我的收藏 1").waitFor();
  await btn(web, "下载清单 0").waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS: register, Web download, desktop login, history, removal, refresh, logout, guest isolation",
  );
} finally {
  for (const p of [web, app])
    console.log(
      (
        await p
          .locator(".acctDialog [role=alert],.acctDialog .bad")
          .allTextContents()
      ).join(" "),
    );
  await browser.close();
  server.close();
  srv.kill();
  await rm(home, { recursive: true, force: true });
}
