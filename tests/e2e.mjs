import { createServer } from "node:http";
import { chromium } from "playwright-core";
import { mkdtemp, mkdir, readFile, lstat, rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
const home = await mkdtemp(join(tmpdir(), "skillx-browser-"));
const project = join(home, "demo");
await mkdir(project);
const srv = spawn(
  "python3",
  ["-B", "server.py", "--port", "0", "--session-only", "--project", project],
  { env: { ...process.env, HOME: home }, stdio: ["ignore", "pipe", "inherit"] },
);
const url = await new Promise((resolve, reject) => {
  srv.stdout.once("data", (s) =>
    resolve(s.toString().trim().split(/\s+/).pop()),
  );
  srv.once("error", reject);
  srv.once("exit", () => reject(new Error("server failed")));
});
const mock = createServer(async (req, res) => {
  let raw = "";
  for await (const chunk of req) raw += chunk;
  const body = JSON.parse(raw);
  if (body.method === "initialize") {
    res.writeHead(200, {
      "Content-Type": "application/json",
      "Mcp-Session-Id": "e2e",
    });
    res.end(
      JSON.stringify({
        jsonrpc: "2.0",
        id: body.id,
        result: {
          protocolVersion: "2025-11-25",
          serverInfo: { name: "fixture", version: "1" },
          capabilities: { tools: {} },
        },
      }),
    );
  } else {
    res.writeHead(req.headers["mcp-session-id"] === "e2e" ? 202 : 403);
    res.end();
  }
});
await new Promise((done) => mock.listen(0, "127.0.0.1", done));
let b;
try {
  b = await chromium.launch({ headless: true });
  const page = await b.newPage({ viewport: { width: 1366, height: 870 } });
  page.setDefaultTimeout(4500);
  const errors = [];
  page.on("pageerror", (err) => errors.push(String(err)));
  await page.goto(url);
  const click = async (s) =>
    page.getByRole("button", { name: s, exact: true }).first().click();
  const text = async (s) =>
    page.getByText(s, { exact: true }).first().waitFor();
  const snap = async (name) => {
    if (process.env.SHOTS)
      await page.screenshot({ path: join(process.env.SHOTS, name + ".png") });
  };
  await text("122");
  await snap("market");
  const updatePage = await b.newPage({
    viewport: { width: 1100, height: 780 },
  });
  updatePage.setDefaultTimeout(6500);
  updatePage.on("pageerror", (e) => errors.push(String(e)));
  await updatePage.route("**/", async (route) => {
    const original = await route.fetch();
    const body = (await original.text()).replace(
      'content="web"',
      'content="desktop"',
    );
    await route.fulfill({ response: original, body });
  });
  let phase = "current",
    auto = true,
    upgrade = false;
  await updatePage.route("**/api/update/*", async (route) => {
    const op = route.request().url().split("/").pop();
    const req = route.request().postDataJSON();
    if (op === "settings") auto = req.auto;
    if (op === "check") phase = "available";
    if (op === "install") {
      upgrade = req.version === "0.10.1";
      phase = "downloading";
    }
    await route.fulfill({
      json: {
        phase,
        auto,
        current: "0.10.0",
        latest: "0.10.1",
        checked: Math.floor(Date.now() / 1000),
        size: 18709232,
        received: 7000000,
        notes:
          "## 本次更新\n- 示例版本说明，用于演示更新界面。\n- 自动验证安装包签名，升级后保留已有技能和设置。",
        link: "https://github.com/free2way/skillx/releases/tag/v0.10.1",
      },
    });
  });
  await updatePage.route("**/api/session/get", (route) =>
    route.fulfill({ json: { value: null } }),
  );
  await updatePage.route("**/api/lists/status", (route) =>
    route.fulfill({ json: { name: "" } }),
  );
  await updatePage.goto(url);
  await updatePage.getByRole("button", { name: "软件更新" }).click();
  await updatePage.getByText("已是最新版本").waitFor();
  await updatePage.getByRole("checkbox", { name: "每天自动检查更新" }).click();
  await updatePage.locator(".updateSwitch input:not(:checked)").waitFor();
  assert.equal(auto, false);
  await updatePage.getByRole("checkbox", { name: "每天自动检查更新" }).click();
  await updatePage.locator(".updateSwitch input:checked").waitFor();
  await updatePage
    .getByRole("button", { name: "检查更新", exact: true })
    .click();
  const installUpdate = updatePage.getByRole("button", {
    name: "一键升级并重启",
  });
  await installUpdate.waitFor();
  if (process.env.SHOTS)
    await updatePage.screenshot({
      path: join(process.env.SHOTS, "updates.png"),
    });
  await installUpdate.click();
  await updatePage.locator(".updateProgress progress").waitFor();
  assert(upgrade);
  await updatePage.close();
  console.log(
    "PASS: desktop update controls, preferences and progress with simulated offer.",
  );
  const skillsPage = await b.newPage({
    viewport: { width: 1320, height: 870 },
  });
  skillsPage.on("pageerror", (e) => errors.push(String(e)));
  skillsPage.setDefaultTimeout(6000);
  const sources = ["Cursor", "OpenAI", "Anthropic"].map((name, i) => ({
    name,
    key: name,
    state: "ok",
    checked: Math.floor(Date.now() / 1000),
    message: ["6806285b", "ca89e132", "390d4a8c"][i],
  }));
  const version = (version, hash) => ({ version, hash: hash.repeat(8) });
  const skillRows = [
    ["fix-ci", 0, "~/.agents/skills", "1.1.0", "1.2.0", "bb3fe3ae", "2836c9c7"],
    [
      "pdf",
      2,
      "~/.claude/skills",
      "674fe093",
      "390d4a8c",
      "e47123ad",
      "29ae263b",
    ],
    [
      "playwright",
      1,
      "~/.codex/skills",
      "322a1c20",
      "ca89e132",
      "a7b8a41b",
      "62bde007",
    ],
    [
      "verify-this",
      0,
      "~/.cursor/skills",
      "1.1.0",
      "1.2.0",
      "bb3fe3ae",
      "2836c9c7",
    ],
  ].map(([name, i, location, v, w, a, z]) => ({
    key: name,
    id: name,
    name,
    source: sources[i].name,
    location,
    current: version(v, a),
    target: version(w, z),
    history: [],
    blocked: "",
    reason: "已是最新",
  }));
  let revision = 0;
  await skillsPage.route("**/api/skills/*", async (route) => {
    const op = route.request().url().split("/").pop(),
      req = route.request().postDataJSON();
    if (op === "apply") {
      assert.equal(req.revision, String(revision));
      assert.equal(req.action, revision ? "rollback" : "update");
      assert.equal(req.choices.length, 4);
      for (const [i, r] of skillRows.entries()) {
        const target = revision ? r.history[0] : r.target;
        assert.equal(req.choices[i].hash, target.hash);
        r.history = [r.current];
        r.current = target;
        r.target = null;
      }
      revision++;
      await route.fulfill({ json: { count: 4 } });
    } else
      await route.fulfill({
        json: {
          auto: true,
          checking: false,
          sources,
          rows: skillRows,
          revision: String(revision),
        },
      });
  });
  await skillsPage.goto(url);
  const press = async (name) =>
    skillsPage.getByRole("button", { name, exact: true }).click();
  await press("技能更新 4");
  await skillsPage.getByLabel("全选可升级项").check();
  await skillsPage.mouse.move(0, 0);
  if (process.env.SHOTS)
    await skillsPage.screenshot({
      path: join(process.env.SHOTS, "skills.png"),
    });
  await press("升级所选（4）");
  await press("确认升级");
  await press("版本回滚 4");
  await skillsPage.setViewportSize({ width: 390, height: 844 });
  assert.equal(await skillsPage.evaluate(() => document.body.scrollWidth), 390);
  await skillsPage.getByLabel("全选可回滚项").check();
  await press("回滚所选（4）");
  await press("确认回滚");
  await skillsPage.getByText(/已回滚 4/).waitFor();
  assert.equal(revision, 2);
  await skillsPage.close();
  console.log(
    "PASS: skill update confirmation, bulk upgrade, mobile history and rollback.",
  );
  await click("官方来源");
  await page.locator(".vendorTile").first().waitFor();
  assert.equal(await page.locator(".vendorTile").count(), 9);
  const vendor = (key) => page.locator('[data-source="' + key + '"]');
  await page.setViewportSize({ width: 1390, height: 1050 });
  await page.mouse.move(2, 2);
  await page.waitForTimeout(200);
  await snap("official");
  await page.setViewportSize({ width: 1366, height: 870 });
  await vendor("microsoft").getByText("预览目录").click();
  await page.locator(".vbrowse a").first().waitFor();
  assert.equal(await page.locator(".vbrowse a").count(), 214);
  await page.getByPlaceholder("搜索名称或中文介绍").fill("存储队列");
  assert.equal(await page.locator(".vbrowse a").count(), 3);
  await click("取消");
  await page.setViewportSize({ width: 390, height: 844 });
  await page.evaluate(() => scrollTo(0, 0));
  await snap("official-mobile");
  assert.equal(await page.evaluate(() => document.body.scrollWidth), 390);
  await page.setViewportSize({ width: 1366, height: 870 });
  await click("锁定 Cursor");
  await page.getByRole("button", { name: "解锁 Cursor" }).waitFor();
  assert(
    await page.getByRole("button", { name: "检查更新 Cursor" }).isDisabled(),
  );
  await click("解锁 Cursor");
  await page.getByRole("button", { name: "锁定 Cursor" }).waitFor();
  await click("技能市场");
  const q = page.locator("input[type=search]");
  await q.fill("修复 CI");
  await text("fix-ci");
  await q.fill("fix-ci");
  await click("加入下载清单 fix-ci");
  await page.reload();
  await click("下载清单 1");
  const queueDownload = page.waitForEvent("download");
  await click("下载可用项 (1)");
  assert.equal(
    (await readFile(await (await queueDownload).path()))
      .subarray(0, 2)
      .toString(),
    "PK",
  );
  await click("移出下载清单 fix-ci");
  await click("技能市场");
  await click("收藏 fix-ci");
  await click("我的收藏 1");
  await text("fix-ci");
  await click("fix-ci");
  await snap("detail");
  await click("检测本机兼容性");
  assert.equal(
    await page.locator("#dxSkill").inputValue(),
    "cursor-team-kit/fix-ci",
  );
  await click("开始检测");
  const codexCard = page.locator('[data-client="codex"]');
  await codexCard.waitFor({ timeout: 22000 });
  assert.equal(await page.locator(".dxGrid article").count(), 4);
  await page.locator(".dxTool b").getByText("gh", { exact: true }).waitFor();
  await snap("check");
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.body.scrollWidth), 390);
  await snap("check-mobile");
  await page.setViewportSize({ width: 1366, height: 870 });
  const card = page.locator('[data-client="claude"]');
  await card.getByText("一键修复").click();
  await card.getByText("已安装，文件校验通过").waitFor({ timeout: 25000 });
  assert((await lstat(join(home, ".claude/skills/fix-ci"))).isSymbolicLink());
  assert.equal(await card.locator("button").count(), 0);
  console.log(
    "PASS: four-client discovery, dependency status, scoped repair, rescan and mobile.",
  );
  await click("我的收藏 1");
  await click("fix-ci");
  await page.locator("dialog .primary").click();
  await click("确认安装");
  await page.locator(".done").waitFor();
  assert(
    (
      await readFile(join(home, ".agents/skills/fix-ci/SKILL.md"), "utf8")
    ).includes("修复 CI"),
  );
  await page.reload();
  await click("技能更新");
  await click("查看全部安装");
  await page.locator(".suRow").nth(1).waitFor();
  assert.equal(await page.locator(".suRow").count(), 2);
  await page.getByLabel("筛选安装位置").selectOption("~/.claude/skills");
  assert.equal(await page.locator(".suRow").count(), 1);
  await click("备份与迁移");
  await page.locator(".bkStats b").first().getByText("2").waitFor();
  await page.mouse.move(0, 0);
  await snap("backup");
  await page.setViewportSize({ width: 390, height: 844 });
  assert.equal(await page.evaluate(() => document.body.scrollWidth), 390);
  await page.setViewportSize({ width: 1366, height: 870 });
  await click("创建备份");
  const phrase = "backup-test-only";
  await page.getByLabel("备份密码", { exact: true }).fill(phrase);
  await page.getByLabel("再次输入密码").fill(phrase);
  const saving = page.waitForEvent("download");
  await click("加密并保存");
  const archive = await saving;
  const local = join(home, "copy.skillx");
  await archive.saveAs(local);
  const bytes = await readFile(local);
  assert.equal(bytes.subarray(0, 8).toString(), "SKILLX01");
  assert(!bytes.includes("fix-ci"));
  await click("已安装 1");
  await click("fix-ci");
  await click("卸载");
  await click("确认卸载");
  await text("该位置暂无已安装技能");
  await assert.rejects(lstat(join(home, ".agents/skills/fix-ci")));
  await click("浏览技能市场");
  await click("下一套");
  await click("查看套件");
  assert.equal(await page.locator(".headtitle .counter").innerText(), "18");
  await click("技能市场");
  await click("切换主题");
  await page.waitForTimeout(300);
  await snap("dark");
  await click("切换主题");
  await click("共享目录 · 全局");
  await snap("targets");
  await page.locator(".options button").last().click();
  await text("当前项目 · 共享目录");
  await click("多选");
  await page.locator(".skill").nth(0).click();
  await page.locator(".skill").nth(1).click();
  const pending = page.waitForEvent("download");
  await click("下载");
  const file = await pending;
  assert.equal(
    (await readFile(await file.path())).slice(0, 2).toString(),
    "PK",
  );
  await click("安装 2 项");
  await text("当前范围缺少关联技能");
  await snap("plan");
  await click("确认安装");
  await click("已安装 2");
  assert.equal(await page.locator(".skill").count(), 2);
  assert(
    (await lstat(join(project, ".agents/skills/fix-ci"))).isSymbolicLink(),
  );
  await click("列表视图");
  await page.locator(".list").waitFor();
  await click("操作记录");
  await page.locator(".events").waitFor();
  assert.equal(await page.locator(".events>div").count(), 4);
  await click("备份与迁移");
  await page.locator(".bk input[type=file]").setInputFiles(local);
  await page.getByLabel("备份密码", { exact: true }).fill("wrong-password");
  await click("解锁并预览");
  await page.getByText(/密码错误或文件已损坏/).waitFor();
  await page.getByLabel("备份密码", { exact: true }).fill(phrase);
  await click("解锁并预览");
  await text("新安装");
  await assert.rejects(lstat(join(home, ".agents/skills/fix-ci")));
  await click("核对并恢复");
  await click("确认恢复");
  await text("恢复完成");
  assert((await lstat(join(home, ".agents/skills/fix-ci"))).isSymbolicLink());
  console.log(
    "PASS: encrypted export, password rejection, preview and offline restore.",
  );
  await click("操作记录");
  await click("技能市场");
  await click("卡片视图");
  await page.setViewportSize({ width: 390, height: 844 });
  await click("切换侧栏");
  await click("技能套件");
  await page.locator(".bundle").first().click();
  await page.locator(".packIntro").waitFor();
  assert.equal(await page.evaluate(() => document.body.scrollWidth), 390);
  await page.setViewportSize({ width: 1366, height: 870 });
  await click("MCP 服务");
  await click("Claude Code");
  await page
    .locator(".configpath")
    .filter({ hasText: ".claude.json" })
    .waitFor();
  await text("580");
  await click("添加服务");
  await page.locator("dialog input").first().fill("skillx-e2e");
  await page
    .locator("dialog input")
    .nth(1)
    .fill("http://127.0.0.1:" + mock.address().port + "/mcp");
  await click("测试连接");
  await page.locator(".passed").waitFor();
  await snap("probe");
  await page.locator("dialog input").nth(1).fill("https://example.org/mcp");
  await click("预览变更");
  await click("确认添加");
  const cfg = async () =>
    JSON.parse(await readFile(join(home, ".claude.json"), "utf8")).mcpServers[
      "skillx-e2e"
    ];
  for (const op of ["停用", "启用", "移除"]) {
    await click(op + " skillx-e2e");
    assert.equal(
      (await cfg())?.url,
      op === "启用" ? undefined : "https://example.org/mcp",
    );
    await click("预览变更");
    await click("确认" + op);
    await page.locator("dialog").waitFor({ state: "detached" });
  }
  assert.equal(await cfg(), undefined);
  await click("Cursor");
  await page
    .locator(".configpath")
    .filter({ hasText: ".cursor/mcp.json" })
    .waitFor();
  await page.locator(".toast").waitFor({ state: "detached", timeout: 6000 });
  await snap("mcp");
  await page.getByLabel("MCP 配置范围").selectOption("project");
  await page
    .locator(".configpath")
    .filter({ hasText: "demo/.cursor/mcp.json" })
    .waitFor();
  await page.locator(".serviceCard .smalladd").first().click();
  assert.match(
    await page.locator("dialog input").nth(1).inputValue(),
    /^https:/,
  );
  await click("取消");
  await page.getByLabel("MCP 配置范围").selectOption("global");
  await page
    .locator(".configpath")
    .filter({ hasText: "~/.cursor/mcp.json" })
    .waitFor();
  await q.fill("example.invalid");
  await text("没有匹配的公开端点");
  await q.fill("");
  await page.setViewportSize({ width: 390, height: 844 });
  await snap("mcp-mobile");
  assert.equal(await page.evaluate(() => document.body.scrollWidth), 390);
  await page.setViewportSize({ width: 1366, height: 870 });
  await click("认证管理");
  await click("添加凭据");
  await page.getByPlaceholder("如 团队代码库").fill("团队代码库");
  await page.locator("dialog input[type=password]").fill("dummy-credential");
  await click("确认添加凭据");
  await text("团队代码库");
  await click("更新 团队代码库");
  await page.locator("dialog input[type=password]").fill("new-dummy");
  await click("确认更新密钥");
  await page.locator("dialog").waitFor({ state: "detached" });
  await snap("vault");
  await click("GitHub 仓库");
  await page.getByLabel("访问方式").selectOption({ index: 1 });
  await snap("private");
  await click("认证管理");
  await click("删除 团队代码库");
  await click("确认删除凭据");
  await text("连接私有仓库");
  await click("GitHub 仓库");
  await page
    .locator(".importbox input")
    .first()
    .fill("vercel-labs/agent-skills");
  await snap("github");
  if (process.env.ONLINE) {
    await click("读取仓库");
    await page.locator("dialog .scanitem").first().waitFor({ timeout: 120000 });
    await click("清空");
    await page.locator("dialog .scanitem input").first().check();
    await snap("github-scan");
    await click("导入 1 项");
    await page.locator(".packIntro").waitFor({ timeout: 20000 });
    await page.locator(".scope").click();
    await page
      .locator(".options button")
      .filter({ hasText: "Cursor · 全局" })
      .click();
    await text("Cursor · 全局");
    await click("GitHub 仓库");
    await click("查看技能");
    await page.locator(".skill").first().click();
    await page.locator("dialog .primary").click();
    await click("确认安装");
    await page.locator(".done").waitFor();
    const { readdir } = await import("node:fs/promises");
    assert.equal((await readdir(join(home, ".cursor/skills"))).length, 1);
    console.log(
      "PASS: GitHub preview, selective import and Cursor installation.",
    );
  }
  if (process.env.ONLINE) {
    await click("官方来源");
    for (const id of ["openai", "anthropics"]) {
      await vendor(id).getByText("启用来源").click();
      await vendor(id).getByText("浏览技能").waitFor({ timeout: 90000 });
    }
    await click("技能市场");
    await q.fill("pdf");
    assert.equal(await page.locator('.title[title="pdf"]').count(), 1);
    await click("pdf");
    await page.locator(".sourceCompare").getByText("Anthropic").click();
    await text("anthropics/skills");
    assert.equal(await page.locator(".matrix div").count(), 4);
    await page.waitForTimeout(250);
    await snap("variants");
    await page.locator("dialog .primary").click();
    await click("确认安装");
    await page.locator("dialog").waitFor({ state: "detached" });
    await click("官方来源");
    await click("停用 Anthropic");
    await click("确认停用");
    await vendor("anthropics").getByText("启用来源").waitFor();
    await vendor("anthropics").getByText("启用来源").click();
    await vendor("anthropics").getByText("浏览技能").click();
    await page.locator(".packIntro").waitFor();
    await snap("official-skills");
    console.log(
      "PASS: official source preview, activation, lock, deduplication, alternate install and offline reactivation.",
    );
  }
  console.log("PASS: MCP lifecycle, search and mobile layout.");
  assert.deepEqual(errors, []);
  console.log(
    "PASS: search, favorites, install, persist, uninstall, packages, theme, project, ZIP, batch, list, history, mobile.",
  );
} catch (e) {
  console.error(e);
  if (b)
    console.error(
      (await b.contexts()[0].pages()[0].locator("body").innerText()).slice(
        -700,
      ),
    );
  process.exitCode = 1;
} finally {
  await b?.close();
  mock.close();
  srv.kill();
  await rm(home, { recursive: true, force: true });
}
