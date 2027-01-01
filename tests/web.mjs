import { chromium } from "playwright-core";
import { createServer } from "node:http";
import { readFile, mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { unzipSync } from "fflate";
const headers = Object.fromEntries(
  JSON.parse(await readFile("vercel.json", "utf8")).headers[0].headers.map(
    (h) => [h.key, h.value],
  ),
);
const server = createServer(async (req, res) => {
  const path =
    req.url === "/web"
      ? "web.html"
      : req.url === "/"
        ? "index.html"
        : req.url.slice(1);
  if (!/^[a-z.-]+$/.test(path)) return res.writeHead(404).end();
  try {
    const data = await readFile("site-dist/" + path);
    res
      .writeHead(200, {
        ...headers,
        "Content-Type":
          {
            js: "text/javascript",
            css: "text/css",
            html: "text/html; charset=utf-8",
            svg: "image/svg+xml",
            json: "application/json",
            png: "image/png",
          }[path.split(".").at(-1)] || "application/octet-stream",
      })
      .end(data);
  } catch {
    res.writeHead(404).end();
  }
});
const work = await mkdtemp(join(tmpdir(), "skillx-site-"));
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const root = process.env.SITE || "http://127.0.0.1:" + server.address().port;
const b = await chromium.launch({ headless: true });
try {
  const page = await b.newPage({ viewport: { width: 1366, height: 915 } });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") console.log("console", m.text().slice(0, 200));
  });
  page.on("request", (r) => {
    if (new URL(r.url()).pathname.startsWith("/api/"))
      errors.push("local API call");
  });
  const click = (name) =>
    page.getByRole("button", { name, exact: true }).first().click();
  const snap = async (name) => {
    if (process.env.SHOTS)
      await page.screenshot({ path: join(process.env.SHOTS, name + ".png") });
  };
  const widths = async () => {
    for (const width of [320, 390, 768, 1024, 1366]) {
      await page.setViewportSize({ width, height: 915 });
      assert.equal(
        await page.evaluate(() => document.documentElement.scrollWidth),
        width,
      );
    }
  };
  await page.goto(root);
  await widths();
  await page.locator(".openWeb").click();
  await page.locator(".grid article").first().waitFor();
  assert.equal(await page.locator(".number").innerText(), "683");
  await page.mouse.move(0, 0);
  await snap("market-web");
  await widths();
  await page.setViewportSize({ width: 390, height: 850 });
  await snap("web-mobile");
  await page.setViewportSize({ width: 1366, height: 915 });
  await click("切换主题");
  await snap("web-dark");
  await click("切换主题");
  await click("探索 pstack 中文套件");
  await click("全选套件（60）");
  await click("下载清单 60");
  await click("清空清单");
  await click("技能市场");
  await click("收藏 fix-ci");
  await click("加入清单 fix-ci");
  await page.reload();
  // Use real browser file/directory handles in an isolated private filesystem.
  await page.addInitScript(() => {
    window.showDirectoryPicker = async () =>
      (await navigator.storage.getDirectory()).getDirectoryHandle("skillX", {
        create: true,
      });
  });
  await page.reload();
  await click("跨设备同步");
  await click("选择同步文件夹");
  await page.getByText(/上次同步/).waitFor();
  await click("关闭");
  await page.reload();
  await page.locator(".cloudButton.linked").waitFor();
  const entries = await page.evaluate(async () => {
    const dir = await (
      await navigator.storage.getDirectory()
    ).getDirectoryHandle("skillX");
    const entries = [];
    for await (const handle of dir.values())
      entries.push(JSON.parse(await (await handle.getFile()).text()));
    const remote = await dir.getFileHandle(
      "skillx-" + "f".repeat(32) + ".json",
      { create: true },
    );
    const writer = await remote.createWritable();
    await writer.write(
      JSON.stringify({
        format: "skillx-lists/1",
        changes: { "f:cursor-team-kit/fix-ci": -2, "q:pstack/tdd": 1 },
      }),
    );
    await writer.close();
    return entries;
  });
  assert.equal(entries.length, 1);
  assert.equal(entries[0].changes["f:cursor-team-kit/fix-ci"], 1);
  await click("跨设备同步");
  await click("立即同步");
  await page.getByText(/可同步 0 个收藏 · 2 个待下载技能/).waitFor();
  const exported = page.waitForEvent("download");
  await click("导出清单");
  const doc = JSON.parse(await readFile(await (await exported).path(), "utf8"));
  assert.equal(doc.changes["q:pstack/tdd"], 1);
  assert.equal(doc.changes["f:cursor-team-kit/fix-ci"], undefined);
  await click("断开同步");
  await page.getByText(/已断开/).waitFor();
  const loadFile = (changes) =>
    page
      .locator(".cloudDialog input")
      .setInputFiles({
        name: "skillX-lists.json",
        mimeType: "application/json",
        buffer: Buffer.from(
          JSON.stringify({ format: "skillx-lists/1", changes }),
        ),
      });
  await loadFile({ "f:gh-private/secret": 1 });
  await page.getByText(/未知技能/).waitFor();
  await loadFile({ "f:cursor-team-kit/fix-ci": 1 });
  await page.getByText(/已合并清单/).waitFor();
  await click("关闭");
  await click("移出清单 tdd");
  console.log(
    "PASS: folder sync, reconnect, tombstones, export, unknown item rejection, merge",
  );
  await click("我的收藏 1");
  assert.equal(await page.locator(".number").innerText(), "1");
  await click("技能市场");
  const q = page.getByRole("searchbox");
  await q.fill("修复 CI");
  await page.locator(".openSkill").first().click();
  assert.equal(await page.locator(".matrix>div").count(), 4);
  await click("关闭");
  await q.fill("pdf");
  await page.getByLabel("官方来源").selectOption("openai");
  await page
    .locator("article")
    .filter({ hasText: "pdf" })
    .getByRole("button", { name: "查看 pdf · OpenAI", exact: true })
    .click();
  await page.locator("dialog .related .link").first().waitFor();
  await click("关闭");
  if (process.env.LIVE_FILES) await click("加入清单 pdf");
  const n = process.env.LIVE_FILES ? 2 : 1;
  await click("下载清单 " + n);
  await widths();
  const download = async (name) => {
    const result = Promise.race([
      page.waitForEvent("download", { timeout: 95000 }),
      page
        .locator("dialog [role=alert]")
        .waitFor({ timeout: 95000 })
        .then(async () => {
          throw Error(await page.locator("dialog [role=alert]").innerText());
        }),
    ]);
    await click(name);
    const download = await result;
    const path = join(work, download.suggestedFilename());
    await download.saveAs(path);
    return readFile(path);
  };
  const zip = unzipSync(await download("下载 ZIP"));
  assert(zip["cursor-team-kit/skills/fix-ci/SKILL.md"]);
  if (n === 2) assert(zip["official-openai/skills/pdf/SKILL.md"]);
  await click("skillX 导入包");
  const phrase = "test-browser-transfer";
  await page.getByLabel("导入包密码").fill(phrase);
  await page.getByLabel("确认密码").fill(phrase);
  const bytes = await download("下载导入包");
  assert.equal(bytes.subarray(0, 8).toString(), "SKILLX01");
  const key = await crypto.subtle.importKey(
    "raw",
    Buffer.from(phrase),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  const secret = await crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt: bytes.subarray(8, 24),
      iterations: 600000,
      hash: "SHA-256",
    },
    key,
    { name: "AES-GCM", length: 256 },
    false,
    ["decrypt"],
  );
  const plain = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv: bytes.subarray(24, 36),
      additionalData: bytes.subarray(0, 8),
    },
    secret,
    bytes.subarray(36),
  );
  await writeFile(join(work, "transfer.zip"), Buffer.from(plain));
  execFileSync(
    "python3",
    [
      "-B",
      "-c",
      `from manager import Manager
from pathlib import Path
import sys
home=Path(sys.argv[1])
m=Manager(home)
p=m.backups.preview((home/'transfer.zip').read_bytes())
assert p['installs']==int(sys.argv[2])
assert m.backups.handle('apply',dict(**p,confirm=True))['count']==int(sys.argv[2])
assert (home/'.agents/skills/fix-ci/SKILL.md').exists()
if int(sys.argv[2])==2:assert (home/'.agents/skills/pdf/SKILL.md').exists()
print('Desktop import OK:', p['installs'])`,
      work,
      String(n),
    ],
    { stdio: "inherit" },
  );
  await click("关闭");
  await click("MCP 服务");
  assert.equal(await page.locator(".number").innerText(), "580");
  await page.locator(".service").first().click();
  for (const name of ["Codex", "Cursor", "Claude Code", "Antigravity"]) {
    await click(name);
    const config = await page.locator("pre").innerText();
    if (name === "Codex") assert(config.startsWith("[mcp_servers."));
    else assert(JSON.parse(config).mcpServers);
  }
  await widths();
  await click("关闭");
  assert.deepEqual(errors, []);
  console.log(
    "OK: homepage, responsive layout, catalog, favorites, ZIP, desktop import, four MCP formats",
  );
} finally {
  await b.close();
  server.close();
  await rm(work, { recursive: true, force: true });
}
