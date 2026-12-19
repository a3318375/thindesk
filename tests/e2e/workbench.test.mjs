import { addDemo } from "../fixtures/demo.ts";
import { readStoredDesk } from "../../server/desk-store.ts";
import { openWorkbench } from "../navigation.mjs";
import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { launchBrowser } from "../browser.mjs";
import { review } from "../fixtures/conversation.mjs";

let browser, server, root, stateHome, url;
const goCatalog = [{ id: "deepseek-v4.1-flash", type: "chat" }, { id: "qwen3-embedding-8b", type: "embedding" }];
before(async () => {
  root = await mkdtemp(join(tmpdir(), "yoyodesk-e2e-"));
  stateHome = await mkdtemp(join(tmpdir(), "yoyodesk-xdg-state-"));
  await writeFile(join(root, "go-models.json"), JSON.stringify(goCatalog));
  server = spawn(process.execPath, ["--import", "./tests/fixtures/go-fetch.mjs", "server/index.ts"], {
    env: { ...process.env, TMPDIR: root, XDG_STATE_HOME: stateHome, PORT: "0", HOST: "127.0.0.1", YOYODESK_RUN_LAUNCHER: "process", CODEX_HOME: join(root,"codex-config"), PI_CODING_AGENT_DIR: join(root,"pi-config"), YOYODESK_DATA: root, YOYODESK_PERSONAL_DIR: join(root,"personal-assistant"), YOYODESK_CODEX: resolve("tests/fixtures/codex.mjs"), YOYODESK_PI: resolve("tests/fixtures/pi.mjs") },
    stdio: ["ignore", "pipe", "inherit"],
  });
  const [message] = await Promise.race([
    once(server.stdout, "data"),
    once(server, "exit").then(() => {
      throw Error("测试服务器启动失败");
    }),
  ]);
  url = String(message).trim();
  browser = await launchBrowser();
});
let initial;
beforeEach(async()=>{
  const db=new DatabaseSync(join(root,"workspace.sqlite"));
  try {
    initial??=JSON.stringify(addDemo(readStoredDesk(db)));
    db.prepare("UPDATE desks SET body=? WHERE id='personal'").run(initial);
  } finally {db.close();}
});
after(async () => {
  await browser?.close();
  if (server?.exitCode === null) {
    const stopped = once(server, "exit");
    server.kill();
    await stopped;
  }
  if (stateHome) await rm(stateHome, { recursive: true, force: true });
  if (root) await rm(root, { recursive: true, force: true });
});

test("网页委托写入草稿，子代理结果独立展示，刷新保留来源和任务卡", async () => {
  const ctx = await browser.newContext();
  try {
    const page = await ctx.newPage();
    await page.goto(url);
    await page.getByRole("button", { name: "创建项目", exact: true }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "项目名称" }).fill("委托验证");
    await dialog.getByRole("textbox", { name: "服务器目录" }).fill(join(root, "delegation"));
    await dialog.getByRole("button", { name: "创建项目", exact: true }).click();
    const composer = page.getByRole("textbox", { name: "消息" });
    await composer.fill("/delegate");
    await composer.press("Enter");
    await dialog.getByRole("textbox", { name: "委托任务" }).fill("模拟子代理委托");
    await dialog.getByRole("button", { name: "放入输入框" }).click();
    assert.match(await composer.inputValue(), /模拟子代理委托/);
    assert.equal(await page.locator("[data-slot=task-card]").count(), 0);
    await page.getByRole("button", { name: "发送消息" }).click();
    for (const reload of [false, true]) {
      if (reload) await page.reload();
      await page.getByText("主线程汇总完毕", { exact: true }).waitFor();
      await page.locator('[role=treeitem] [data-channel="web"]').first().waitFor();
      const card = page.locator("[data-slot=task-card][data-state=done]");
      const toggle = card.getByRole("button");
      assert.equal(await toggle.getAttribute("aria-expanded"), "false");
      await card.getByText("test-fast", { exact: true }).waitFor();
      await toggle.click();
      await card.getByText("子线程独立报告", { exact: true }).waitFor();
    }
  } finally {
    await ctx.close();
  }
});

test("创建目录和会话，中文输入，刷新恢复，另一标签页收到更新", async () => {
  const ctx = await browser.newContext({ locale: "zh-CN" });
  try {
    const p = await ctx.newPage();
    const errors = [];
    p.on("pageerror", (e) => errors.push(e.message));
    await p.goto(url);
    await p
      .getByRole("button", { name: "创建项目", exact: true })
      .first()
      .click();
    const dialog = p.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "项目名称" }).fill("测试项目");
    await dialog.getByRole("textbox", {name:"服务器目录"}).fill(join(root,"测试"));
    await dialog.getByRole("button", { name: "创建项目", exact: true }).click();
    const input = p.getByRole("textbox", { name: "消息" });
    await input.fill("第一行");
    await input.press("Shift+Enter");
    await input.pressSequentially("second");
    await input.dispatchEvent("keydown", {
      key: "Enter",
      code: "Enter",
      isComposing: true,
    });
    assert.equal(await input.inputValue(), "第一行\nsecond");
    await input.press("Enter");
    await p.locator(".bubble").waitFor();
    assert.equal(await p.locator(".bubble").innerText(), "第一行\nsecond");
    const href = p.url();
    await p.reload();
    await p.locator(".bubble").waitFor();
    assert.equal(p.url(), href);
    const second = await ctx.newPage();
    await second.goto(href);
    await second.locator(".bubble").waitFor();
    await p.getByRole("button", {name:"发送消息"}).waitFor();
    await p.getByRole("textbox", { name: "消息" }).fill("同步");
    await p.getByRole("button", { name: "发送消息" }).click();
    await second.locator(".bubble").filter({ hasText: "同步" }).waitFor();
    const contents = "第一段\nsecond line";
    await p.locator('input[type="file"]').setInputFiles({
      name: "记录.txt",
      mimeType: "text/plain",
      buffer: Buffer.from(contents),
    });
    await p.getByRole("button", { name: "发送消息" }).click();
    const link = second.getByRole("link", { name: "下载 记录.txt" });
    await link.waitFor();
    const fileUrl = url + (await link.getAttribute("href"));
    const response = await ctx.request.get(fileUrl);
    assert.equal(await response.text(), contents);
    const other = await browser.newContext();
    try {
      assert.equal((await other.request.get(fileUrl)).status(), 200);
    } finally {
      await other.close();
    }
    await p.getByRole("button", { name: "打开右侧边栏" }).click();
    await p.getByRole("button", { name: /工作区文件/ }).click();
    const inspector = p.getByRole("complementary", { name: "右侧边栏" });
    await inspector
      .getByRole("button", { name: "记录.txt", exact: true })
      .click();
    await inspector.locator("pre").filter({ hasText: "second line" }).waitFor();
    assert.equal(await inspector.locator("pre").textContent(), contents);
    await p.getByRole("button", { name: "收起右侧边栏" }).click();
    assert.deepEqual(errors, []);
  } finally {
    await ctx.close();
  }
});

test("移动侧栏、主题、弹窗焦点和任务表单", async () => {
  const ctx = await browser.newContext({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    locale: "zh-CN",
  });
  try {
    const p = await ctx.newPage();
    await p.goto(url);
    await p
      .getByRole("button", { name: "打开侧边栏", exact: true })
      .last()
      .click();
    for (const name of ["项目", "最近"]) {
      const heading = p.getByRole("button", { name, exact: true });
      await heading.tap();
      assert.equal(await heading.evaluate(el => getComputedStyle(el).backgroundColor), "rgba(0, 0, 0, 0)");
    }
    await p.getByRole("button", { name: "设置", exact: true }).click();
    await p.getByRole("button", { name: "深色", exact: true }).click();
    assert.equal(await p.locator("html").getAttribute("data-theme"), "dark");
    await p.keyboard.press("Escape");
    await openWorkbench(p, "自动化任务");
    await p.getByRole("button", { name: "新建自动化任务" }).click();
    const d = p.getByRole("dialog");
    await d.getByLabel("自动化任务名称").fill("检查");
    await d.getByLabel("自动化任务内容").fill("检查工作区");
    await d.getByRole("button", { name: "创建", exact: true }).click();
    await p.getByRole("button", { name: /检查/ }).click();
    await p.getByRole("button", { name: "暂停", exact: true }).click();
    await p.getByRole("button", { name: "已暂停", exact: true }).click();
    await p.getByRole("button", { name: /检查/ }).waitFor();
  } finally {
    await ctx.close();
  }
});

test("终末地风格与明暗外观独立，保留草稿和会话，窄屏可切回经典", async () => {
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 }, colorScheme: "light" });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const html = page.locator("html");
  try {
    await page.goto(url);
    await button("选择项目").first().click();
    await page.getByRole("menuitem", { name: "示例 · YoyoDesk", exact: true }).click();
    const input = page.getByRole("textbox", { name: "消息", exact: true });
    await input.fill("切换风格时保留这份草稿");
    await button("设置").click();
    assert.equal(await button("经典").getAttribute("aria-pressed"), "true");
    await button("终末地").click();
    assert.equal(await html.getAttribute("data-skin"), "endfield");
    assert.equal(await html.getAttribute("data-theme"), "light");
    await button("深色").click();
    await page.keyboard.press("Escape");
    assert.equal(await input.inputValue(), "切换风格时保留这份草稿");
    await page.reload();
    await page.locator(".recentSessions").waitFor();
    assert.equal(await html.getAttribute("data-theme"), "dark");
    assert.equal(await html.getAttribute("data-skin"), "endfield");
    assert.equal(await page.locator("[data-composer]").evaluate(el => getComputedStyle(el).borderRadius), "0px");
    const title = "复核微信按钮的悬停状态";
    await page.getByRole("treeitem", { name: title, exact: true }).first().click();
    await page.getByRole("heading", { name: title, exact: true }).waitFor();
    await page.locator(".messageActivity button[data-status=complete]").click();
    await page.locator(".runLog").waitFor();
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 844 });
      assert.ok(await page.locator(".conversation, [data-composer], .logViewport").evaluateAll(
        els => els.every(el => el.scrollWidth <= el.clientWidth + 1),
      ));
    }
    await button("打开侧边栏").last().click();
    await button("设置").click();
    await button("经典").click();
    assert.equal(await html.getAttribute("data-skin"), "classic");
    assert.equal(await html.getAttribute("data-theme"), "dark");
    await page.keyboard.press("Escape");
    await page.locator(".runLog").waitFor();
    assert.equal(await page.locator("[data-slot=chat-title]").textContent(), title);
  } finally {
    await page.close();
  }
});

test("界面字体可跟随风格或单独选择，聊天和洞察共用字体，日志跟随明暗", async () => {
  const page = await browser.newPage({ viewport: {width: 1440, height: 920}, colorScheme: "light" });
  const button = name => page.getByRole("button", { name, exact: true });
  const family = selector => page.locator(selector).first().evaluate(el => getComputedStyle(el).fontFamily.split(",")[0]);
  const chooseFont = async name => {
    const trigger = page.getByTitle("界面字体", { exact: true });
    await trigger.click();
    const menu = page.getByRole("menu", { name: "界面字体" });
    const option = menu.getByRole("menuitem", { name, exact: true });
    await option.waitFor();
    const box = await trigger.boundingBox(), popup = await menu.boundingBox();
    assert.ok(Math.abs(box.x + box.width - popup.x - popup.width) <= 1);
    assert.ok(popup.x >= 0 && popup.x + popup.width <= page.viewportSize().width);
    await option.click();
  };
  try {
    await page.goto(url);
    await button("设置").click();
    assert.equal(await family("html"), '"Geist Variable"');
    await button("终末地").click();
    assert.equal(await family("html"), "Saira");
    await chooseFont("原版 · Geist");
    await button("终末地 II").click();
    await page.reload();
    await button("设置").waitFor();
    assert.equal(await family("[data-composer] textarea"), '"Geist Variable"');
    await button("设置").click();
    await chooseFont("系统默认");
    assert.equal(await family("html"), "system-ui");
    await chooseFont("跟随界面风格");
    assert.equal(await family("[data-composer] textarea"), "Saira");
    await button("终末地").click();
    await page.keyboard.press("Escape");
    await page.getByRole("treeitem", { name: "复核微信按钮的悬停状态", exact: true }).first().click();
    await page.locator(".messageActivity button[data-status=complete]").click();
    for (const selector of [".messages .markdown", ".userMessage .bubble", ".logTime", "[data-composer] textarea"]) {
      assert.equal(await family(selector), "Saira", selector);
    }
    const viewport = page.locator(".logViewport").first();
    assert.equal(await viewport.evaluate(el => getComputedStyle(el).colorScheme), "light");
    await page.emulateMedia({colorScheme: "dark"});
    await page.waitForSelector('html[data-theme="dark"]');
    assert.equal(await viewport.evaluate(el => getComputedStyle(el).colorScheme), "dark");
    await openWorkbench(page, "上下文洞察");
    const numbers = '[data-slot="endfield-insights"] [data-size] p + p > span';
    await page.locator(numbers).first().waitFor();
    assert.equal(await page.locator(numbers).count(), 6);
    assert.equal(await family(numbers), "Saira");
    await page.setViewportSize({ width: 320, height: 760 });
    await button("返回会话").click();
    await button("打开侧边栏").last().click();
    await button("设置").click();
    await button("经典").click();
    await chooseFont("终末地 · Saira");
    assert.equal(await family(".messages .markdown"), "Saira");
  } finally {
    await page.close();
  }
});

test("终末地 II 切换保留草稿、输入法和追加队列，手机可切回第一版", async () => {
  const page = await browser.newPage({ viewport: { width: 1366, height: 900 } });
  const button = name => page.getByRole("button", { name, exact: true });
  const input = page.getByRole("textbox", { name: "消息", exact: true });
  const form = page.locator("[data-composer]");
  try {
    await page.goto(url);
    await button("选择项目").first().click();
    await page.getByRole("menuitem", { name: "示例 · YoyoDesk", exact: true }).click();
    await input.fill("等待停止测试");
    await button("设置").click();
    await button("终末地 II").click();
    await page.keyboard.press("Escape");
    await page.reload();
    await page.locator(".recentSessions li button").first().waitFor();
    assert.equal(await page.locator("html").getAttribute("data-skin"), "endfield-ii");
    assert.equal(await input.inputValue(), "等待停止测试");
    await form.locator('[data-variant="sunken"] textarea').waitFor();
    await input.dispatchEvent("keydown", { key: "Enter", isComposing: true });
    assert.equal(await input.inputValue(), "等待停止测试");
    await button("发送消息").click();
    await button("停止生成").waitFor();
    await input.fill("追加一条");
    await input.press("Shift+Enter");
    await input.pressSequentially("next");
    for (const width of [390, 320]) {
      await page.setViewportSize({ width, height: 760 });
      assert.ok(await form.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
      assert.ok(await input.evaluate(el => el.clientHeight >= 2 * parseFloat(getComputedStyle(el).lineHeight)));
      for (const label of ["停止生成", "追加提问"]) {
        const box = await button(label).boundingBox();
        assert.ok(box && box.x >= 0 && box.x + box.width <= width);
      }
    }
    await button("追加提问").click();
    const queue = page.getByRole("region", { name: "待发送的追加问题" });
    await queue.getByText(/追加一条/).first().waitFor();
    await input.fill("保留新草稿");
    await button("打开侧边栏").last().click();
    await button("设置").click();
    await button("终末地").click();
    await page.keyboard.press("Escape");
    assert.equal(await input.inputValue(), "保留新草稿");
    assert.equal(await form.locator('[data-variant="sunken"]').count(), 0);
    await queue.getByRole("button", { name: "取消这条追加问题" }).click();
    await button("停止生成").click();
    await page.getByText("已停止生成。", { exact: true }).waitFor();
  } finally {
    await page.close();
  }
});

test("正式会话页显示推理、工具输出、代码与公式，拒绝审批和停止状态可恢复", async () => {
  const ctx = await browser.newContext();
  try {
    await ctx.request.get(url + "/api/desk");
    const db = new DatabaseSync(join(root, "workspace.sqlite"));
    try {
      db.prepare("UPDATE desks SET body=? WHERE id=?").run(
        JSON.stringify(review),
        "personal",
      );
    } finally {
      db.close();
    }
    const p = await ctx.newPage();
    await p.goto(url + "/#review");
    await p.getByText("检查结果").waitFor();
    await p.locator(".markdown table").waitFor();
    await p.locator(".katex").waitFor();
    await p.getByRole("button", { name: "复制代码", exact: true }).click();
    await p.getByRole("button", { name: "已复制", exact: true }).waitFor();
    assert.equal(await p.locator('[data-slot="run-activity"] > div > button[aria-controls]').getAttribute("aria-expanded"), "false");
    await p.locator('[data-slot="run-activity"] > div > button[aria-controls]').click();
    await p.locator(".activityReasoning").getByText("比较实现与接口约定。").waitFor();
    if (!(await p.locator(".commandRecord pre").isVisible()))
      await p.getByRole("button", { name: /^终端/ }).click();
    await p.locator(".commandRecord pre").waitFor();
    await p.getByRole("button", { name: "拒绝", exact: true }).click();
    await p.getByText("已拒绝").waitFor();
    await p.getByRole("button", { name: "停止生成" }).click();
    await p.getByRole("button", { name: "发送消息" }).waitFor();
    await p.reload();
    await p.getByText("已拒绝").waitFor();
  } finally {
    await ctx.close();
  }
});

test("IM 配置在新入口中保存，Agent 信息可见，界面语言刷新后仍保留", async () => {
  const ctx = await browser.newContext({ locale: "zh-CN" });
  try {
    const page = await ctx.newPage();
    await page.goto(url);
    const channels = page.getByRole("navigation", { name: "主要导航" }).getByRole("button", {
      name: "IM机器人",
      exact: true,
    });
    await openWorkbench(page, "IM机器人");
    const dialog = page.getByRole("dialog", { name: "设置", exact: true });
    assert.equal(await channels.count(), 0);
    await dialog.getByRole("tab", { name: "Telegram" }).click();
    await dialog.getByLabel("Telegram 代理").fill("http://localhost:1");
    await dialog.getByRole("button", { name: "保存配置" }).click();
    await dialog.getByText("配置已保存", { exact: true }).waitFor();
    await page.keyboard.press("Escape");
    await openWorkbench(page, "IM机器人");
    await dialog.getByRole("tab", { name: "Telegram" }).click();
    await dialog.getByLabel("Telegram 代理").waitFor();
    assert.equal(await dialog.getByLabel("Telegram 代理").inputValue(), "http://localhost:1");
    assert.equal(await dialog.getByRole("tab").count(), 3);
    assert.equal(
      await dialog.getByRole("navigation").getByRole("button", { name: "模型", exact: true }).count(),
      1,
    );
    await dialog.getByRole("button", { name: "Agent 设置" }).click();
    await dialog.getByRole("heading", { name: "Codex CLI" }).waitFor();
    await dialog.getByRole("heading", { name: "Pi CLI" }).waitFor();
    await dialog
      .getByRole("button", { name: "通用设置", exact: true })
      .first()
      .click();
    await dialog.getByRole("button", { name: "中文", exact: true }).click();
    await page.getByRole("menuitem", { name: "English", exact: true }).click();
    await page.reload();
    await page.waitForFunction(() => document.documentElement.lang === "en");
    assert.equal(
      await page.getByRole("button", { name: "IM机器人", exact: true }).count(),
      0,
    );
  } finally {
    await ctx.close();
  }
});

test("项目示例展开五条、继续翻阅、打开旧会话、重新折叠；同一批数据进入洞察", async () => {
  const ctx = await browser.newContext({ locale: "zh-CN", reducedMotion: "reduce" });
  try {
    const p = await ctx.newPage();
    await p.goto(url);
    const project = p.getByRole("treeitem", {
      name: "示例 · YoyoDesk",
      exact: true,
    });
    await project.waitFor();
    const group = p.getByRole("tree", { name: "项目会话" });
    assert.equal(await group.locator('[data-kind=file]:has([data-channel])').count(), 5);
    await group.getByRole("treeitem", { name: "展开其余 7 个会话" }).click();
    assert.equal(await group.locator('[data-kind=file]:has([data-channel])').count(), 10);
    await group.getByRole("treeitem", { name: "展开其余 2 个会话" }).click();
    await group
      .getByRole("treeitem", { name: "首次布局评审", exact: true })
      .click();
    await p
      .getByText("整理初版工作台的布局检查项。", { exact: true })
      .waitFor();
    await project.click();
    assert.equal(await group.locator('[data-kind=file]:has([data-channel])').count(), 0);
    await openWorkbench(p, "上下文洞察");
    await p.getByText("包含示例数据", { exact: true }).waitFor();
    const stats = p
      .getByText("全部会话", { exact: true })
      .locator("..")
      .locator("b");
    const all = await stats.textContent();
    await p.getByRole("button", { name: "今天", exact: true }).click();
    assert.ok(
      Number(await stats.textContent()) > 0 &&
        Number(await stats.textContent()) < Number(all),
    );
    await p.getByRole("button", { name: "全部", exact: true }).first().click();
    assert.equal(await stats.textContent(), "16");
    assert.ok(
      (await p
        .getByText("Token 消耗", { exact: true })
        .first()
        .locator("..")
        .locator("b")
        .innerText()) !== "—",
    );
    await p.reload();
    assert.equal(
      (await (await ctx.request.get(url + "/api/desk")).json()).sessions.filter(
        (s) => s.sampleUsage,
      ).length,
      16,
    );
  } finally {
    await ctx.close();
  }
});
test("设置移除工作台和插件管理；微信按钮悬停保持可读，弹窗和手机面板没有横向溢出", async () => {
  const ctx = await browser.newContext({
    locale: "zh-CN",
    viewport: { width: 1440, height: 900 },
  });
  try {
    const p = await ctx.newPage();
    await p.goto(url);
    await openWorkbench(p, "IM机器人");
    const dialog = p.getByRole("dialog", { name: "设置", exact: true });
    for (const selector of ["svg", "span"]) {
      const positions = await dialog.locator(".settingsGrid > nav > button > " + selector).evaluateAll(items => items.map(item => item.getBoundingClientRect().left));
      assert.ok(positions.length > 1 && Math.max(...positions) - Math.min(...positions) < 1);
    }
    for (const name of ["工作台", "插件管理"])
      assert.equal(await dialog.getByRole("button", { name, exact: true }).count(), 0);
    const qr = dialog.getByRole("button", {
      name: "微信扫码登录",
      exact: true,
    });
    const contrast = () => qr.evaluate(element => {
      function luminance(color) {
        const canvas = document.createElement("canvas").getContext("2d");
        canvas.fillStyle = color;
        canvas.fillRect(0, 0, 1, 1);
        const [r,g,b] = Array.from(canvas.getImageData(0, 0, 1, 1).data).slice(0,3).map(value => {
          const channel = value / 255;
          return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
        });
        return 0.2126*r + 0.7152*g + 0.0722*b;
      }
      const style = getComputedStyle(element);
      const [low,high] = [style.color,style.backgroundColor].map(luminance).sort((a,b)=>a-b);
      return (high+0.05)/(low+0.05);
    });
    const initial = await qr.boundingBox();
    assert.ok(await contrast() >= 4.5);
    await qr.hover();
    await qr.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
    assert.ok(await contrast() >= 4.5);
    assert.equal((await qr.boundingBox()).width, initial.width);
    assert.equal(await qr.evaluate(e=>e.classList.contains("ui-button")), true);
    for (const width of [1440, 390]) {
      await p.setViewportSize({ width, height: 900 });
      const panel = dialog.getByRole("tabpanel", {
        name: "微信设置",
        exact: true,
      });
      assert.ok(
        await panel.evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
      );
      assert.ok(
        await dialog.evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
      );
      await dialog.getByRole("tab", { name: "Telegram", exact: true }).click();
      await dialog.getByLabel("Telegram Bot Token", { exact: true }).waitFor();
      await dialog.getByRole("tab", { name: "微信", exact: true }).click();
    }
  } finally {
    await ctx.close();
  }
});
test("参考视口下 IM 与洞察的布局，窄屏显示和时间范围偏好", async () => {
  const page = await browser.newPage({
    viewport: { width: 1912, height: 922 },
    locale: "zh-CN",
  });
  try {
    await page.goto(url);
    const button = (name) =>
      page.getByRole("button", { name, exact: true }).first();
    await openWorkbench(page, "IM机器人");
    const dialog = page.getByRole("dialog", { name: "设置" });
    const narrowCard = dialog.getByRole("tabpanel").locator("section").first();
    assert.ok((await narrowCard.boundingBox()).width >= 240);
    assert.equal(await dialog.getByRole("tab").count(), 3);
    await page.keyboard.press("Escape");
    await openWorkbench(page, "上下文洞察");
    const search = page.getByRole("textbox", { name: "搜索会话" });
    await search.scrollIntoViewIfNeeded();
    assert.ok(await search.isVisible());
    const entry = page
      .locator("main")
      .getByRole("button", { name: /复核微信按钮的悬停状态/ });
    assert.ok((await entry.boundingBox()).y > (await search.boundingBox()).y);
    await button("全部").click();
    await page.getByRole("combobox", { name: /归档筛选/ }).click();
    await page.getByRole("option",{name:"仅已归档",exact:true}).click();
    await page
      .locator("main")
      .getByRole("button", { name: /旧版图标核查/ })
      .click();
    await page.getByRole("dialog", { name: "旧版图标核查" }).waitFor();
    await page.keyboard.press("Escape");
    await button("统计设置").click();
    await page.getByRole("combobox", { name: /默认时间范围/ }).click();
    await page.getByRole("option",{name:"今天",exact:true}).click();
    await page.keyboard.press("Escape");
    await page.reload();
    await openWorkbench(page, "上下文洞察");
    assert.equal(await button("今天").getAttribute("aria-pressed"), "true");
    await page.setViewportSize({ width: 390, height: 844 });
    const dashboard = page.locator("main article");
    assert.ok(
      await dashboard.evaluate((e) => e.scrollWidth <= e.clientWidth + 1),
    );
  } finally {
    await page.close();
  }
});
test("项目会话直接展示问答、工作步骤、反馈和视图切换", async () => {
  const page = await browser.newPage({
    viewport: { width: 1912, height: 922 },
    locale: "zh-CN",
  });
  try {
    await page.goto(url);
    await page
      .getByRole("treeitem", { name: "复核微信按钮的悬停状态", exact: true }).first()
      .click();
    const message = page.locator(".messages [data-slot=message]").first();
    const frame = await message.boundingBox();
    assert.ok(frame.x > 280 && frame.width <= 980 && frame.width === 768);
    assert.equal(await page.locator(".messages [data-slot=message-header], .messages [data-slot=message-avatar]").count(), 0);
    await page.locator('[data-slot="run-activity"] > div > button[aria-controls]').click();
    await page.getByRole("button", { name: /^终端/ }).click();
    await page.getByText("npm run build", { exact: true }).waitFor();
    const vote = page.getByRole("button", { name: "赞同回答", exact: true });
    await vote.click();
    await page.reload();
    assert.equal(await vote.getAttribute("aria-pressed"), "true");
    await page.getByRole("button", { name: "会话视图", exact: true }).click();
    await page.getByRole("menuitem", { name: "工具记录", exact: true }).click();
    assert.equal(await page.locator(".bubble").count(), 0);
    await page.getByRole("button", { name: "返回对话", exact: true }).click();
    await page.locator(".bubble").waitFor();
  } finally {
    await page.close();
  }
});

test("QQ 来源、统一活动折叠、指定轮次的上下文与分支", async () => {
  const page = await browser.newPage({
    viewport: { width: 1912, height: 922 },
    locale: "zh-CN",
  });
  try {
    await page.goto(url);
    const row = page.getByRole("treeitem", {
      name: "确认是否为 Codex",
      exact: true,
    }).first();
    assert.equal(
      await row.locator(".sessionChannel").getAttribute("data-channel"),
      "QQ",
    );
    await row.click();
    await page.locator(".threadHead").getByText(/QQ/).waitFor();
    await page
      .locator("[data-slot=chat-title]")
      .filter({ hasText: "确认是否为 Codex" })
      .waitFor();
    const summary = page.locator('[data-slot="run-activity"] > div > button[aria-controls]');
    assert.match(await summary.innerText(), /已完成.*7 秒/);
    assert.equal(await page.locator(".activityReasoning").count(), 0);
    await summary.click();
    await page.locator(".activityReasoning").getByText(/消息来源：QQ/).waitFor();
    assert.equal(await page.locator(".runSummary, .thoughtPreview, .analysisMarker").count(), 0);
    await summary.click();
    await page.locator(".activityReasoning").waitFor({ state: "hidden" });
    await page.locator(".assistantMessage .markdown").getByText(/这里是 YoyoDesk/).waitFor();
    await summary.click();
    await page.locator(".activityReasoning").waitFor();
    const turnUsage = page.locator(".turnUsage");
    await turnUsage.locator("summary").click();
    await turnUsage.getByText(/本轮用量/).waitFor();
    await turnUsage.locator("summary").click();
    await page.getByRole("textbox", { name: "消息" }).fill("后一轮消息");
    await page.getByRole("button", { name: "发送消息", exact: true }).click();
    await page.locator(".bubble").filter({ hasText: "后一轮消息" }).waitFor();
    await page.getByRole("button", { name: "在上下文视图中查看此轮" }).first().click();
    assert.equal(
      await page
        .locator(".messages")
        .getByText("后一轮消息", { exact: true })
        .count(),
      0,
    );
    await page
      .locator(".messages")
      .getByText(/你现在是 codex 吗/)
      .waitFor();
    await page.getByRole("button", { name: "返回对话", exact: true }).click();
    await page.getByRole("button", { name: "复制到新会话" }).first().click();
    await page
      .locator("[data-slot=chat-title]")
      .filter({ hasText: "确认是否为 Codex · 副本" })
      .waitFor();
    assert.equal(
      await page.locator("[data-slot=chat-title]").textContent(),
      "确认是否为 Codex · 副本",
    );
    assert.equal(await page.locator(".bubble").count(), 1);
    await openWorkbench(page, "上下文洞察");
    const card = page.getByText("Token 统计", { exact: true }).locator("../..");
    assert.equal(
      await card.locator("header [data-icon]").getAttribute("data-icon"),
      "database",
    );
    assert.equal(await card.locator("circle[stroke-dasharray]").count(), 4);
  } finally {
    await page.close();
  }
});
test("清空示例后刷新工作台不会生成项目或聊天", async () => {
  const db = new DatabaseSync(join(root, "workspace.sqlite"));
  try {
    db.prepare("UPDATE desks SET body=? WHERE id='personal'").run(
      JSON.stringify({ folders: [], workspaces: [], sessions: [], jobs: [], hasDemo: true })
    );
  } finally { db.close(); }
  for (let read = 0; read < 2; read++) {
    const desk = await (await fetch(url + "/api/desk")).json();
    assert.deepEqual(desk.workspaces, []);
    assert.deepEqual(desk.sessions, []);
  }
});

test("会话指令面板与输入框对齐，可筛选、选择权限和下载日志", async () => {
  const page = await browser.newPage({ viewport: { width: 1912, height: 922 } });
  try {
    await page.goto(url);
    await page.getByRole("treeitem", { name: "确认是否为 Codex", exact: true }).first().click();
    await page.locator(".messages .bubble").waitFor();
    const add = page.getByRole("button", { name: "添加文件或调用指令" });
    const input = page.getByRole("textbox", { name: "消息" });
    await input.fill("保留草稿");
    await add.click();
    const list = page.getByRole("listbox", { name: "触发候选建议" });
    const card = await page.locator("[data-composer]").boundingBox();
    await list.waitFor();
    const menu = await page.locator(".commandMenu").boundingBox();
    assert.ok(Math.abs(menu.x - card.x) <= 1);
    assert.equal(menu.width, card.width);
    assert.ok(Math.abs(card.y - menu.y - menu.height - 4) <= 2);
    assert.equal(await list.getByRole("option").count(), 9);
    await input.press("ArrowDown");
    await input.press("Enter");
    assert.equal(await input.inputValue(), "/goal 保留草稿");
    await input.fill("/per");
    assert.equal(await list.getByRole("option").count(), 1);
    await list.locator('[role="option"][data-selected="true"]').waitFor();
    await input.press("Enter");
    await page.getByRole("menuitem", { name: "仅可查看" }).click();
    const access = page.getByRole("button", { name: "访问模式，当前：仅可查看" });
    await access.click();
    assert.equal(await page.getByRole("menu").getByRole("menuitem").count(), 3);
    await page.keyboard.press("Escape");
    await input.fill("/exp");
    await list.locator('[role="option"][data-selected="true"]').waitFor();
    const waitDownload = page.waitForEvent("download");
    await input.press("Enter");
    const downloaded = await waitDownload;
    assert.match(downloaded.suggestedFilename(), /\.zip$/);
    const { unzipSync, strFromU8 } = await import("fflate");
    const { readFile } = await import("node:fs/promises");
    const archive = unzipSync(await readFile(await downloaded.path()));
    assert.equal(JSON.parse(strFromU8(archive["session.json"])).title, "确认是否为 Codex");
    await page.setViewportSize({width: 390, height: 700});
    await add.click();
    const narrow = await list.boundingBox();
    assert.ok(narrow.x >= 0 && narrow.x + narrow.width <= 390 && narrow.y >= 0);
    await input.press("Escape");
    assert.equal(await list.count(), 0);
  } finally {
    await page.close();
  }
});

test("Codex 会话可中断、刷新、续聊，另一浏览器能看到回复", async () => {
  const ctx=await browser.newContext();
  const other=await browser.newContext();
  try {
    const page=await ctx.newPage();
    await page.goto(url);
    await page.getByRole("button",{name:"创建项目",exact:true}).click();
    const dialog=page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "项目名称" }).fill("测试项目");
    await dialog.getByRole("textbox",{name:"服务器目录"}).fill(join(root,"cli"));
    await dialog.getByRole("button",{name:"创建项目",exact:true}).click();
    await page.getByRole("textbox",{name:"消息"}).fill("等待停止测试");
    await page.getByRole("button",{name:"发送消息"}).click();
    await page.getByRole("button",{name:"停止生成"}).waitFor();
    const link=page.url(),sid=new URL(link).hash.slice(1);
    const desk=async()=> (await (await ctx.request.get(url+"/api/desk")).json()).sessions.find(s=>s.id===sid);
    await page.getByRole("button",{name:"停止生成"}).waitFor();
    // The native thread ID must survive stopping, even across a browser reload.
    for(let i=0;i<100 && !(await desk())?.codexThread;i++) await new Promise(r=>setTimeout(r,20));
    const thread=(await desk()).codexThread;
    assert.ok(thread);
    const busy=await ctx.request.post(url+"/api/desk",{headers:{origin:url},data:{action:"message",session:sid,workspace:join(root,"cli"),text:"重复发送",attachments:[]}});
    assert.equal(busy.status(),200);
    const pending=(await desk()).queue;
    assert.equal(pending.length,1);
    await ctx.request.post(url+"/api/desk",{headers:{origin:url},data:{action:"queue-remove",session:sid,id:pending[0].id}});
    await page.getByRole("button",{name:"停止生成"}).click();
    await page.getByText("已停止生成。",{exact:true}).waitFor();
    await page.reload();
    await page.getByRole("textbox",{name:"消息"}).fill("继续");
    await page.getByRole("button",{name:"发送消息"}).click();
    const second=await other.newPage();
    await second.goto(link);
    await second.locator(".messages .markdown").filter({hasText:"测试回复"}).waitFor();
    assert.equal((await desk()).codexThread,thread);
    await second.locator(".threadUsage").getByText(/1.5.*tok/).waitFor();
    assert.equal((await desk()).tokenUsage.total.totalTokens, 1500);
    await second.reload();
    await second.locator(".threadHead").getByRole("button", { name: "上下文已用 15%" }).waitFor();
  }finally{await other.close();await ctx.close();}
});

test("原生生图独立显示进度、成图和中断，刷新后可打开归档原图", async () => {
  const project = await mkdtemp(join(root, "generation-"));
  const post = async body => {
    const response = await fetch(url + "/api/desk", { method: "POST", headers: { "Content-Type": "application/json", Origin: url }, body: JSON.stringify(body) });
    assert.equal(response.status, 200);
    return response.json();
  };
  const send = (text, session) => post({ action: "message", workspace: project, session, agent: "codex", text, attachments: [] });
  await post({ action: "workspace", path: project, name: "生图" });
  const session = (await send("测试生图")).sessions.find(s => s.workspace === project).id;
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" });
  try {
    await page.goto(url + "/#" + session);
    const pending = page.locator('[data-slot=image-generation][data-state=generating]');
    await pending.getByText("正在生成图片").waitFor();
    const thumb = page.getByRole("button", { name: "预览 生成的图片 1" });
    await thumb.waitFor();
    await pending.waitFor({ state: "detached" });
    const reply = (await (await fetch(url + "/api/sessions/" + session + "?view=full")).json()).messages.at(-1);
    assert.equal(reply.text, "");
    assert.doesNotMatch(JSON.stringify(reply), /iVBORw0/);
    await rm(join(root, "codex-config", "generated_images"), { recursive: true });
    await page.reload();
    await thumb.click();
    const viewer = page.getByRole("dialog", { name: "回复图片" });
    for (const index of [1, 2]) {
      if (index === 2) await page.keyboard.press("ArrowRight");
      const image = viewer.getByRole("img", { name: "生成的图片 " + index });
      await image.evaluate(el => el.decode());
      const src = new URL(await image.getAttribute("src"), url);
      assert.equal((await fetch(src)).headers.get("content-type"), "image/png");
      src.searchParams.set("message", "wrong-message");
      assert.equal((await fetch(src)).status, 404);
    }
    await page.keyboard.press("Escape");
    await send("测试生图限额", session);
    await page.locator('[data-slot=image-generation][data-state=error]').getByText("图片生成额度已用完").waitFor();
    await send("测试生图中断", session);
    await pending.waitFor();
    await post({ action: "stop", session });
    await page.getByText("图片生成已停止", { exact: true }).waitFor();
    await pending.waitFor({ state: "detached" });
  } finally { await page.close(); }
});

test("回复单图直接打开 beUI 放大弹窗，保留外链和缺图提示", async () => {
  const db = new DatabaseSync(join(root, "workspace.sqlite"));
  let id;
  try {
    const state = JSON.parse(JSON.stringify(readStoredDesk(db)));
    const session = state.sessions[0];
    id = session.id;
    session.messages[1].text = "![示例](./sample-image.png)\n\n图示 [![来源图](./sample-image.png)](https://example.org/) 和 ![缺失](./missing-image.png)";
    db.prepare("UPDATE desks SET body=? WHERE id='personal'").run(JSON.stringify(state));
  } finally { db.close(); }
  const page = await browser.newPage();
  try {
    await page.route(url => url.pathname === "/api/project-image" && url.searchParams.get("path") === "./sample-image.png",
      route => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="576" height="231"><rect width="576" height="231" fill="purple"/></svg>' }));
    await page.route(url => url.pathname === "/api/project-image" && url.searchParams.get("path") === "./missing-image.png",
      route => route.fulfill({ status: 404, body: "" }));
    await page.goto(url + "/#" + id);
    await page.getByText("图片加载失败", { exact: true }).waitFor();
    assert.equal(await page.getByRole("link", { name: "访问图片链接" }).getAttribute("href"), "https://example.org/");
    for (const alt of ["示例", "来源图"]) {
      const thumb = page.getByRole("button", { name: "预览 " + alt });
      await thumb.locator("img").evaluate(img => img.decode());
      const preview = await thumb.boundingBox();
      assert.ok(preview.width >= 420);
      await thumb.click();
      const modal = page.getByRole("dialog", { name: "回复图片" });
      await modal.getByRole("img", { name: alt }).waitFor();
      await modal.getByRole("button", { name: "放大" }).click();
      assert.equal(await modal.getByRole("button", { name: "缩小" }).getAttribute("aria-pressed"), "true");
      await page.keyboard.press("Escape");
      await modal.waitFor({ state: "hidden" });
    }
    assert.equal(await page.locator(".assistantMessage [data-slot=image-generation]").count(), 0);
  } finally { await page.close(); }
});

test("历史设计稿表格按行显示 beUI 图片卡、原图和说明，普通表格保留", async () => {
  const project = await mkdtemp(join(root, "image-project-"));
  const filename = "设计 稿.png";
  const bytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64");
  const absolute = join(project, filename);
  // Simulate a reply saved before the visual directory was archived.
  const visual = join(stateHome, "yoyodesk", "visual", "历史记录");
  await mkdir(visual, { recursive: true });
  const screenshot = join(visual, "桌面 截图.png");
  const unlinked = join(visual, "其他截图.png");
  await writeFile(unlinked, bytes);
  await writeFile(screenshot, bytes);
  await writeFile(absolute, bytes);
  await writeFile(join(project, "second.png"), bytes);
  await writeFile(join(project, "fake.png"), "not an image");
  await writeFile(join(root, "outside.png"), bytes);
  await symlink(join(root, "outside.png"), join(project, "link.png"));
  const fixture = structuredClone(review);
  const session = fixture.sessions[0];
  session.workspace = project;
  session.running = false;
  session.messages[1].text = `| 设计稿 | 用途 |\n| --- | --- |\n| [看原图](${encodeURI(absolute)}) | 对照 |\n| [第二稿](second.png) | **布局** |\n\n| 名称 | 数量 |\n| --- | --- |\n| 方案 | 2 |\n\n![内嵌图](${encodeURI(filename)})`;
  session.messages[1].text += "\n\n[桌面截图][desktop] · [运行中](second.png)\n\n[desktop]: <" + screenshot + ">";
  session.messages[1].text += "\n\n下面是另一组图片。\n\n- ![第一版](second.png)\n- [第二版](second.png)";
  const db = new DatabaseSync(join(root, "workspace.sqlite"));
  try { db.prepare("UPDATE desks SET body=? WHERE id='personal'").run(JSON.stringify(fixture)); }
  finally { db.close(); }
  const page = await browser.newPage();
  try {
    await page.goto(url + "/#review");
    const card = page.locator(".projectImage").filter({ hasText: "看原图" });
    await card.scrollIntoViewIfNeeded();
    await card.locator('img').evaluate(img => img.decode());
    assert.equal(await page.getByRole("table").count(), 1);
    assert.equal(await page.getByRole("table").locator(".projectImage").count(), 0);
    await page.getByRole("cell", { name: "方案" }).waitFor();
    assert.match(await card.evaluate(el => el.parentElement.nextElementSibling.textContent), /用途.*对照/);
    await page.locator(".projectImage").filter({ hasText: "第二稿" }).scrollIntoViewIfNeeded();
    await page.locator(".assistantMessage strong").filter({ hasText: /^布局$/ }).waitFor();
    await page.getByRole("img", { name: "内嵌图", exact: true }).evaluate(img => img.decode());
    await card.getByRole("button", { name: "预览 看原图" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "放大" }).click();
    await page.keyboard.press("Escape");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
    const link = card.getByRole("link", { name: "看原图" });
    const popup = page.waitForEvent("popup");
    await link.click();
    const original = await popup;
    await original.locator("img").evaluate(img => img.decode());
    assert.deepEqual(await (await page.request.get(original.url())).body(), bytes);
    const groups = page.locator('.replyImageStrip:not([data-count="1"])');
    assert.equal(await groups.count(), 2);
    assert.equal(await groups.nth(1).getByRole("button").count(), 2);
    assert.match(await groups.nth(1).evaluate(el => el.parentElement.previousElementSibling?.textContent ?? ""), /下面是另一组图片/);
    const gallery = groups.first();
    const thumbs = gallery.getByRole("button");
    assert.equal(await thumbs.count(), 3);
    for (const width of [1280, 320]) {
      await page.setViewportSize({ width, height: 800 });
      const boxes = await Promise.all([0, 1, 2].map(i => thumbs.nth(i).boundingBox()));
      assert.ok(boxes.every(box => Math.abs(box.y - boxes[0].y) < 1 && box.x + box.width <= width));
      assert.ok(boxes[1].x > boxes[0].x && boxes[2].x > boxes[1].x);
    }
    await gallery.getByRole("button", { name: "预览 内嵌图" }).click();
    const viewer = page.getByRole("dialog", { name: "回复图片" });
    await viewer.getByText("1 / 3", { exact: true }).waitFor();
    await page.keyboard.press("ArrowRight");
    await viewer.getByText("2 / 3", { exact: true }).waitFor();
    const originalScreenshot = new URL(await viewer.getByRole("link", {name: "打开原图"}).getAttribute("href"), url);
    assert.equal(await viewer.getByRole("link", {name: "下载 桌面截图"}).getAttribute("download"), "桌面 截图.png");
    await page.keyboard.press("Escape");
    assert.equal(originalScreenshot.searchParams.get("message"), session.messages[1].id);
    await rm(screenshot);
    assert.deepEqual(await (await page.request.get(originalScreenshot.href)).body(), bytes);
    for (const [key, value] of [["message", session.messages[0].id], ["message", ""], ["path", unlinked]]) {
      const unrelated = new URL(originalScreenshot);
      unrelated.searchParams.set(key, value);
      assert.equal((await page.request.get(unrelated.href)).status(), 404);
    }
    for (const path of ["../outside.png", "link.png", "fake.png", "missing.png"]) {
      const result = await page.request.get(url + "/api/project-image?" + new URLSearchParams({ session: session.id, path }));
      assert.equal(result.status(), 404);
    }
    await original.close();
  } finally { await page.close(); }
});

for (const location of ["临时目录", "工作台截图目录"]) test(`运行结束时保存回复引用的${location}截图，首次打开时可读取原图`, async () => {
  const project = await mkdtemp(join(root, "report-project-"));
  const directory = location === "工作台截图目录" ? join(stateHome, "yoyodesk/visual/run-log") : root;
  await mkdir(directory, { recursive: true });
  const tempImage = join(directory, "worker-screen.png");
  const bytes = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64");
  await writeFile(tempImage, bytes);
  const post = body => fetch(url + "/api/desk", {
    method: "POST", headers: { "Content-Type": "application/json", Origin: url }, body: JSON.stringify(body),
  });
  assert.equal((await post({ action: "workspace", path: project, name: "截图" })).status, 200);
  const result = await post({ action: "message", workspace: project, agent: "codex", permission: "完全权限",
    text: "返回临时截图：" + tempImage, attachments: [] });
  assert.equal(result.status, 200);
  const session = (await result.json()).sessions[0].id;
  const fullSession = url + "/api/sessions/" + session + "?view=full";
  let reply;
  for (let attempt = 0; attempt < 150; attempt++) {
    reply = (await (await fetch(fullSession)).json()).messages.at(-1);
    if (reply.runStatus === "complete") break;
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.equal(reply.runStatus, "complete");
  await rm(tempImage);
  const image = await fetch(url + "/api/project-image?" + new URLSearchParams({ session, message: reply.id, path: tempImage }));
  assert.equal(image.headers.get("content-type"), "image/png");
  assert.deepEqual(Buffer.from(await image.arrayBuffer()), bytes);
});

test("粘贴截图后可只发图片，Codex 收到图片且刷新后附件保留", async () => {
  const page = await browser.newPage();
  const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=";
  try {
    await page.goto(url);
    await page.getByRole("button", { name: "创建项目", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "项目名称" }).fill("测试项目");
    await dialog.getByRole("textbox", { name: "服务器目录" }).fill(join(root, "images"));
    await dialog.getByRole("button", { name: "创建项目", exact: true }).click();
    const input = page.getByRole("textbox", { name: "消息" });
    await input.evaluate((el, base64) => {
      const data = new DataTransfer();
      data.items.add(new File([Uint8Array.from(atob(base64), c => c.charCodeAt(0))], "截图.png", { type: "image/png" }));
      el.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
    }, png);
    await page.getByRole("button", { name: "截图.png", exact: true }).waitFor();
    assert.equal(await input.inputValue(), "");
    await page.getByRole("button", { name: "发送消息" }).click();
    await page.getByText("已收到测试图片", { exact: true }).waitFor();
    await page.reload();
    await page.getByRole("button", { name: "预览 截图.png" }).click();
    const preview = page.getByRole("dialog", { name: "图片附件", exact: true });
    const attachment = preview.getByRole("link", { name: "下载 截图.png", exact: true });
    const response = await page.request.get(url + await attachment.getAttribute("href"));
    assert.deepEqual(await response.body(), Buffer.from(png, "base64"));
    await preview.locator("img").waitFor();
    await page.waitForFunction(() => document.querySelector('[role="dialog"] img')?.naturalWidth === 1);
    await preview.getByRole("button", { name: "关闭预览", exact: true }).click();
  } finally {
    await page.close();
  }
});

test("同名上传图片在草稿和历史中按顺序切换，下载对应原图且窄屏并排", async () => {
  const page = await browser.newPage({ viewport: {width: 1280, height: 800}, reducedMotion: "reduce" });
  const images = [
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a+gAAAABJRU5ErkJggg==",
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=",
  ].map(base64 => ({name: "image.png", mimeType: "image/png", buffer: Buffer.from(base64, "base64")}));
  try {
    await page.goto(url);
    await page.getByRole("treeitem", { name: "确认是否为 Codex", exact: true }).first().click();
    await page.locator('input[type="file"]').setInputFiles(images);
    const dialog = page.getByRole("dialog", {name:"图片附件", exact:true});
    await page.getByRole("button", {name:"image.png", exact:true}).nth(1).click();
    await dialog.getByText("2 / 2", {exact:true}).waitFor();
    await page.keyboard.press("ArrowLeft");
    await dialog.getByText("1 / 2", {exact:true}).waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({state:"hidden"});
    await page.getByRole("button", {name:"发送消息",exact:true}).click();
    const gallery = page.locator(".storedAttachments").last();
    const thumbs = gallery.getByRole("button", {name:"预览 image.png", exact:true});
    await thumbs.nth(1).waitFor();
    await page.reload();
    await thumbs.nth(1).waitFor();
    assert.equal(await gallery.getByRole("link").count(), 0);
    assert.equal(await gallery.getByText("图片已就绪").count(), 0);
    for (const width of [1280, 320]) {
      await page.setViewportSize({width,height:800});
      // Resizing can scroll the message list. Measure both thumbnails in the same frame.
      const boxes = await thumbs.evaluateAll(elements => elements.map(el => {
        const { x, y, right, width } = el.getBoundingClientRect();
        return { x, y, right, width };
      }));
      const [first, second] = boxes;
      const layout = JSON.stringify({ width, boxes });
      assert.equal(boxes.length, 2, layout);
      assert.ok(first.width > 0 && second.width > 0, layout);
      assert.ok(Math.abs(first.y - second.y) < 1 && first.right <= second.x + 1, layout);
      assert.ok(second.right <= width, layout);
    }
    await thumbs.first().click();
    const download = dialog.getByRole("link", {name:"下载 image.png"});
    const firstUrl = await download.getAttribute("href");
    await dialog.getByRole("button", {name:"下一张"}).click();
    await dialog.getByText("2 / 2", {exact:true}).waitFor();
    const secondUrl = await download.getAttribute("href");
    assert.notEqual(firstUrl, secondUrl);
    assert.deepEqual(await (await page.request.get(url+secondUrl)).body(), images[1].buffer);
    await dialog.getByRole("button", {name:"放大"}).click();
    await dialog.getByRole("button", {name:"缩小"}).waitFor();
    await page.keyboard.press("Escape");
    await dialog.waitFor({state:"hidden"});
    assert.equal(await thumbs.first().evaluate(el => document.activeElement === el), true);
  } finally { await page.close(); }
});

test("长代码和终端输出限制在消息内，输入栏两端按钮居中对齐", async () => {
  const ctx = await browser.newContext();
  try {
    const fixture = structuredClone(review);
    fixture.sessions[0].messages[1].text += "\n\n```js\nconst long = '" + "x".repeat(3000) + "';\n```";
    fixture.sessions[0].messages[1].command += "\n" + "output".repeat(500);
    const db = new DatabaseSync(join(root, "workspace.sqlite"));
    try { db.prepare("UPDATE desks SET body=? WHERE id='personal'").run(JSON.stringify(fixture)); }
    finally { db.close(); }
    const page = await ctx.newPage();
    await page.goto(url + "/#review");
    await page.locator(".markdown pre").first().waitFor();
    assert.equal(await page.locator('[data-slot="run-activity"] > div > button[aria-controls]').getAttribute("aria-expanded"), "false");
    await page.locator('[data-slot="run-activity"] > div > button[aria-controls]').click();
    await page.getByRole("button", { name: /^终端/ }).click();
    await page.locator(".commandRecord pre").waitFor();
    const input = page.getByRole("textbox", { name: "消息" });
    const typography = await input.evaluate(el => ({
      fonts: getComputedStyle(el).fontFamily.split(",").slice(0, 2).map(font => font.trim()),
      size: getComputedStyle(el).fontSize,
      line: getComputedStyle(el).lineHeight,
      code: getComputedStyle(document.querySelector(".markdown pre")).fontFamily.split(",")[0],
    }));
    assert.deepEqual(typography, {fonts: ['"Geist Variable"', '"Noto Sans SC"'], size: "16px", line: "24px", code: '"Geist Mono Variable"'});
    const chatText = page.locator(".userMessage .bubble, .assistantMessage [data-slot=message-bubble-content] .markdown, [data-slot=prompt-input-measure], [data-composer] textarea");
    assert.deepEqual(await chatText.evaluateAll(items => [...new Set(items.map(el => getComputedStyle(el).fontSize))]), ["16px"]);
    for (const name of [/^访问模式，当前/, "配置思考强度", /^选择运行器和模型/]) {
      assert.equal(await page.getByRole("button", { name }).evaluate(el => getComputedStyle(el).fontSize), "13px");
    }
    for (const width of [1382, 390]) {
      await page.setViewportSize({ width, height: 790 });
      const dimensions = await page.evaluate(() => {
        const composer = document.querySelector("[data-composer]");
        const buttons = [...composer.querySelectorAll("button")];
        const first = buttons[0].getBoundingClientRect(), last = buttons.at(-1).getBoundingClientRect();
        const messages = document.querySelector(".messages");
        return { delta: Math.abs(first.y + first.height / 2 - last.y - last.height / 2),
          buttonWidthDelta: Math.abs(first.width - last.width),
          overflow: messages.scrollWidth - messages.clientWidth,
          pageOverflow: document.documentElement.scrollWidth - innerWidth };
      });
      assert.ok(dimensions.delta < 1, JSON.stringify(dimensions));
      assert.ok(dimensions.buttonWidthDelta < 1, JSON.stringify(dimensions));
      assert.ok(dimensions.overflow <= 1, JSON.stringify(dimensions));
      assert.ok(dimensions.pageOverflow <= 1, JSON.stringify(dimensions));
      for (const value of ["", "一行文字"]) {
        await input.fill(value);
        const size = await input.evaluate(el => ({ height: el.clientHeight, content: el.scrollHeight }));
        assert.ok(size.content <= size.height + 1, JSON.stringify(size));
      }
      const shortHeight = await input.evaluate(el => el.clientHeight);
      await input.fill(Array(30).fill("多行文字").join("\n"));
      const longSize = await input.evaluate(el => ({ height: el.clientHeight, content: el.scrollHeight }));
      assert.ok(longSize.height > shortHeight);
      assert.ok(longSize.content > longSize.height);
    }
    await page.setViewportSize({width: 1382, height: 790});
    await page.getByRole("button", {name: "设置", exact: true}).click();
    await page.getByRole("spinbutton", {name: "字号大小"}).fill("20");
    await page.keyboard.press("Escape");
    assert.deepEqual(await chatText.evaluateAll(items => [...new Set(items.map(el => getComputedStyle(el).fontSize))]), ["20px"]);
    await input.fill("一行文字");
    await page.waitForFunction(() => document.querySelector("[data-composer] textarea").clientHeight === 60);
  } finally { await ctx.close(); }
});


test("新会话立即显示消息，失败不覆盖下一条草稿，刷新可带附件重试", async () => {
  const ctx = await browser.newContext();
  try {
    const page = await ctx.newPage();
    await page.goto(url);
    await page.getByRole("button", { name: "创建项目", exact: true }).click();
    await page.getByRole("textbox", { name: "项目名称" }).fill("测试项目");
    await page.getByRole("textbox", { name: "服务器目录" }).fill(join(root, "retry"));
    await page.getByRole("button", { name: "创建项目", exact: true }).click();
    const gate = Promise.withResolvers();
    let original;
    await page.route(/\/api\/desk(?:\?.*)?$/, async route => {
      if (route.request().method() === "POST" && route.request().postDataJSON().action === "message") {
        original = route.request().postDataJSON();
        await gate.promise;
        return route.fulfill({ status: 503, contentType: "application/json", body: JSON.stringify({ error: "测试连接失败" }) });
      }
      return route.continue();
    });
    const input = page.getByRole("textbox", { name: "消息" });
    await input.fill("需要保留的草稿");
    await page.locator('input[type="file"]').setInputFiles({ name: "待发送.txt", mimeType: "text/plain", buffer: Buffer.from("保留附件") });
    await page.getByRole("button", { name: "待发送.txt", exact: true }).waitFor();
    await page.getByRole("button", { name: "发送消息" }).click();
    const bubble = page.locator(".userMessage").filter({ hasText: "需要保留的草稿" });
    await bubble.getByText("发送中…").waitFor();
    assert.equal(await input.inputValue(), "");
    assert.ok(await bubble.getByText("待发送.txt").isVisible());
    assert.ok(await input.evaluate(el => el === document.activeElement));
    assert.equal(await page.evaluate(path => sessionStorage.getItem("draft/" + path + "/") || "", join(root, "retry")), "");
    await input.fill("下一条草稿");
    assert.ok(await page.getByRole("button", { name: "发送消息", exact: true }).isEnabled());
    gate.resolve();
    const retry = bubble.getByRole("button", { name: "发送失败，点击重试" });
    await retry.waitFor();
    assert.equal(await retry.getAttribute("title"), "测试连接失败");
    assert.equal(await input.inputValue(), "下一条草稿");
    await page.reload();
    await retry.waitFor();
    assert.equal(await input.inputValue(), "下一条草稿");
    await page.unroute(/\/api\/desk(?:\?.*)?$/);
    await retry.click();
    await page.getByRole("link", { name: "下载 待发送.txt", exact: true }).waitFor();
    await page.getByText("测试回复", { exact: true }).waitFor();
    // A replay after a lost receipt must not enqueue a second turn or create another attachment.
    const replay = await ctx.request.post(url + "/api/desk", { headers: { origin: url }, data: original });
    assert.equal(replay.status(), 200);
    const session = (await replay.json()).sessions.find(s => s.id === original.newSessionId);
    assert.equal(session.messages.filter(m => m.role === "user").length, 1);
    assert.equal(session.messages[0].id, original.clientMessageId);
    assert.equal(session.queue.length, 0);
    assert.equal(await input.inputValue(), "下一条草稿");
  } finally { await ctx.close(); }
});


test("首条消息回执未到也能连续发送，保持同一个会话与提交顺序", async () => {
  const ctx = await browser.newContext();
  const gate = Promise.withResolvers();
  try {
    const page = await ctx.newPage();
    await page.goto(url);
    await page.getByRole("button", { name: "创建项目", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "项目名称" }).fill("连续发送");
    await dialog.getByRole("textbox", { name: "服务器目录" }).fill(join(root, "rapid-send"));
    await dialog.getByRole("button", { name: "创建项目", exact: true }).click();
    const requests = [];
    await page.route(/\/api\/desk\?/, async route => {
      if (route.request().method() === "POST" && route.request().postDataJSON().action === "message") {
        requests.push(route.request().postDataJSON());
        await gate.promise;
      }
      return route.continue();
    });
    const input = page.getByRole("textbox", { name: "消息", exact: true });
    for (const text of ["先发这条", "再发这条"]) {
      await input.fill(text);
      await input.press("Enter");
      const location = text === "先发这条" ? ".userMessage" : "[data-slot=message-queue]";
      await page.locator(location).getByText(text, { exact: true }).waitFor();
      assert.equal(await input.inputValue(), "");
    }
    const id = new URL(page.url()).hash.slice(1);
    assert.deepEqual(await page.locator(".userMessage .bubble").allTextContents(), ["先发这条"]);
    gate.resolve();
    await page.waitForFunction(() => document.querySelectorAll(".assistantMessage .markdown").length === 2);
    assert.deepEqual(requests.map(r => r.text), ["先发这条", "再发这条"]);
    assert.ok(requests.every(r => (r.session || r.newSessionId) === id));
    assert.deepEqual(await page.locator(".userMessage .bubble").allTextContents(), ["先发这条", "再发这条"]);
  } finally { gate.resolve(); await ctx.close(); }
});

test("执行中追加消息在慢请求、失败和重试期间都留在队列，执行时才进入聊天", async () => {
  const page = await browser.newPage();
  const gate = Promise.withResolvers();
  try {
    const workspace = await mkdtemp(join(root, "pending-queue-"));
    const post = data => page.request.post(url + "/api/desk", { headers: { origin: url }, data: { workspace, ...data } });
    assert.ok((await post({ action: "workspace", path: workspace, name: "队列" })).ok());
    const first = await post({ action: "message", agent: "codex", text: "等待停止测试", attachments: [] });
    assert.ok(first.ok());
    const sid = (await first.json()).sessions.find(s => s.workspace === workspace).id;
    await page.goto(url + "/#" + sid);
    await page.getByRole("button", { name: "停止生成" }).waitFor();
    const followup = "等这轮结束再发";
    const routePattern = /\/api\/desk\?/;
    await page.route(routePattern, async route => {
      if (route.request().method() !== "POST" || route.request().postDataJSON().text !== followup) return route.continue();
      await gate.promise;
      return route.fulfill({ status: 503, json: { error: "测试连接失败" } });
    });
    const input = page.getByRole("textbox", { name: "消息" });
    await input.fill(followup);
    await page.getByRole("button", { name: "追加提问" }).click();
    const row = page.locator("[data-queue-id]").filter({ hasText: followup });
    await row.getByText("发送中…").waitFor();
    const id = await row.getAttribute("data-queue-id");
    const bubble = page.locator(`.userMessage[data-message-id="${id}"]`);
    assert.equal(await bubble.count(), 0);
    assert.equal(await input.inputValue(), "");
    assert.ok(await row.getByRole("button", { name: "补充到本轮" }).isDisabled());
    await input.fill("保留下一条草稿");
    gate.resolve();
    const retry = row.getByRole("button", { name: "发送失败，点击重试" });
    await retry.waitFor();
    await page.reload();
    await retry.waitFor();
    assert.equal(await bubble.count(), 0);
    assert.equal(await input.inputValue(), "保留下一条草稿");
    await page.unroute(routePattern);
    await retry.click();
    await row.locator('button[aria-label="补充到本轮"]:enabled').waitFor();
    assert.equal(await row.getAttribute("data-queue-id"), id);
    assert.equal(await bubble.count(), 0);
    await post({ action: "stop", session: sid });
    await page.getByRole("button", { name: "继续发送", exact: true }).click();
    await bubble.getByText(followup, { exact: true }).waitFor();
    await row.waitFor({ state: "detached" });
    assert.equal(await bubble.count(), 1);
  } finally { gate.resolve(); await page.close(); }
});

test("长会话只加载最近一页，终端按需请求，翻页与导出保留完整历史", async () => {
  const ctx = await browser.newContext();
  try {
    const fixture = structuredClone(review);
    const session = fixture.sessions[0];
    session.running = false;
    session.messages = Array.from({ length: 70 }, (_, index) => ({
      id: "history-" + index, role: index % 2 ? "assistant" : "user",
      text: "历史消息 " + index,
      ...(index % 2 ? { command: "npm run build\n" + "large output ".repeat(5000) } : {}),
    }));
    const db = new DatabaseSync(join(root, "workspace.sqlite"));
    try { db.prepare("UPDATE desks SET body=? WHERE id='personal'").run(JSON.stringify(fixture)); }
    finally { db.close(); }
    const page = await ctx.newPage();
    const requests = [];
    page.on("request", request => requests.push(request.url()));
    await page.goto(url + "/#review");
    await page.locator(".bubble").filter({ hasText: "历史消息 68" }).waitFor();
    assert.equal(await page.locator(".messages [data-slot=message]").count(), 20);
    assert.equal(await page.locator(".commandRecord pre").count(), 0);
    const response = await ctx.request.get(url + "/api/desk?view=workspace&session=review");
    const projected = await response.json();
    const current = projected.sessions.find(item => item.id === "review");
    assert.equal(current.messageCount, 70);
    assert.equal(current.messageOffset, 50);
    assert.equal(current.messages.length, 20);
    assert.ok(current.messages.every(message => message.command === undefined));
    assert.ok(projected.sessions.filter(item => item.id !== "review").every(item => item.messages.length === 0));
    assert.ok((await response.body()).length < 30000);
    const before = requests.filter(path => /\/messages\//.test(path)).length;
    await page.getByRole("textbox", { name: "消息" }).fill("继续输入不重绘历史");
    assert.equal(requests.filter(path => /\/messages\//.test(path)).length, before);
    await page.locator(".messages").evaluate(element => { element.scrollTop = 0; element.dispatchEvent(new Event("scroll")); });
    await page.getByRole("button", { name: "回到最新消息", exact: true }).click();
    await page.waitForFunction(() => { const element = document.querySelector(".messages"); return element.scrollHeight - element.scrollTop - element.clientHeight < 48; });
    const latest = page.locator(".messages [data-slot=message]").last();
    await latest.locator('[data-slot="run-activity"] > div > button[aria-controls]').click();
    await latest.getByRole("button", { name: /^终端/ }).click();
    await latest.locator(".commandRecord pre").waitFor();
    assert.equal(requests.filter(path => /\/messages\//.test(path)).length, before + 1);
    let releaseHistory;
    const historyPending = new Promise(resolve => {
      void page.route(/\/api\/sessions\/review\?before=/, async route => {
        await new Promise(release => { releaseHistory = release; resolve(); });
        await route.continue();
      });
    });
    await page.getByRole("button", { name: "加载更早消息", exact: true }).click();
    await historyPending;
    const reading = page.locator('[data-message-id="history-50"]');
    const readingTop = (await reading.boundingBox()).y;
    const dbLive = new DatabaseSync(join(root, "workspace.sqlite"));
    try {
      const latest = JSON.parse(JSON.stringify(readStoredDesk(dbLive)));
      latest.sessions.find(item => item.id === "review").messages.push(
        { id: "history-70", role: "user", text: "翻页时的新消息" },
        { id: "history-71", role: "assistant", text: "翻页时的新回复" },
      );
      dbLive.prepare("UPDATE desks SET body=? WHERE id='personal'").run(JSON.stringify(latest));
    } finally { dbLive.close(); }
    const renamed = await ctx.request.post(url + "/api/desk", { headers: { origin: url }, data: { action: "rename", session: "review", name: "历史仍然保留" } });
    assert.equal(renamed.status(), 200);
    await page.locator("[data-slot=chat-title]").filter({ hasText: "历史仍然保留" }).waitFor();
    releaseHistory();
    await page.locator(".bubble").filter({ hasText: "历史消息 30" }).waitFor();
    assert.equal(await page.locator(".messages [data-slot=message]").count(), 42);
    assert.ok(Math.abs((await reading.boundingBox()).y - readingTop) <= 1, "翻页时并发到达的新回复不改变阅读位置");
    await page.getByText("翻页时的新回复", { exact: true }).waitFor();
    const input = page.getByRole("textbox", { name: "消息" });
    await input.fill("/exp");
    const download = page.waitForEvent("download");
    await page.getByRole("option").filter({ hasText: "下载日志" }).click();
    const file = await download;
    const { readFile } = await import("node:fs/promises");
    const { unzipSync, strFromU8 } = await import("fflate");
    assert.equal(JSON.parse(strFromU8(unzipSync(await readFile(await file.path()))["session.json"])).messages.length, 72);
    await page.reload();
    await page.locator(".bubble").filter({ hasText: "翻页时的新消息" }).waitFor();
    assert.equal(await page.locator(".messages [data-slot=message]").count(), 20);
  } finally { await ctx.close(); }
});

test("官方式附件缩略图可预览和单独删除，新聊天使用简洁导航", async () => {
  const ctx = await browser.newContext();
  try {
    const page = await ctx.newPage();
    await page.goto(url);
    await page.getByRole("treeitem", { name: "确认是否为 Codex", exact: true }).first().click();
    await page.locator(".bubble").waitFor();
    const border = await page.getByRole("button", { name: "新建会话", exact: true }).evaluate(element => ({ width: getComputedStyle(element).borderTopWidth, color: getComputedStyle(element).borderTopColor }));
    assert.equal(border.width, "0px");
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64");
    await page.locator('input[type="file"]').setInputFiles([{ name: "缩略图.png", mimeType: "image/png", buffer: png }, { name: "文档.txt", mimeType: "text/plain", buffer: Buffer.from("文字附件") }]);
    const tile = page.getByRole("button", { name: "缩略图.png", exact: true });
    await tile.locator("img").waitFor();
    assert.equal(Math.round((await tile.boundingBox()).width), 56);
    await tile.click();
    await page.getByRole("dialog", { name: "图片附件" }).waitFor();
    await page.getByRole("button", { name: "关闭预览", exact: true }).click();
    await page.getByRole("button", { name: "移除 缩略图.png", exact: true }).click();
    assert.equal(await tile.count(), 0);
    await page.getByRole("button", { name: "文档.txt", exact: true }).waitFor();
    await page.getByRole("button", { name: "移除 文档.txt", exact: true }).click();
    assert.equal(await page.locator(".aui-attachment-root").count(), 0);
  } finally { await ctx.close(); }
});


test("模型选择器将选择传给 CLI，Codex 与 Pi 切换、续聊和停止均可用", async () => {
  const ctx = await browser.newContext();
  try {
    await ctx.addInitScript(() => {
      if (!localStorage.getItem("preferences")) localStorage.setItem("preferences", JSON.stringify({ "聊天模型": "{}" }));
    });
    const page = await ctx.newPage();
    await page.goto(url);
    await page.getByRole("button", { name: "创建项目", exact: true }).click();
    await page.getByRole("textbox", { name: "项目名称" }).fill("测试项目");
    await page.getByRole("textbox", { name: "服务器目录" }).fill(join(root, "models"));
    await page.getByRole("button", { name: "创建项目", exact: true }).click();
    async function choose(agent, model) {
      await page.getByRole("button", { name: /^选择运行器和模型/ }).click();
      await page.getByRole("menuitem", { name: agent, exact: true }).click();
      await page.getByRole("textbox", { name: "搜索 " + agent + " 模型" }).fill(model);
      await page.getByRole("menuitem", { name: model, exact: true }).click();
    }
    await choose("Codex", "test-fast");
    const input = page.getByRole("textbox", { name: "消息" });
    await input.fill("模型选择测试");
    await page.getByRole("button", { name: "发送消息" }).click();
    await page.getByText("测试回复 · test-fast", { exact: true }).waitFor();
    const id = new URL(page.url()).hash.slice(1);
    const state = async () => (await (await ctx.request.get(url + "/api/desk")).json()).sessions.find(item => item.id === id);
    assert.equal((await state()).model, "test-fast");
    const codexThread = (await state()).codexThread;
    assert.ok(codexThread);
    await choose("Pi", "test/pi-fast");
    await input.fill("切换 Pi 接着聊");
    await page.getByRole("button", { name: "发送消息" }).click();
    await page.getByText("Pi 测试回复 · test/pi-fast · 已带入历史", { exact: true }).waitFor();
    const piSession = (await state()).piSession;
    assert.ok(piSession);
    assert.equal((await state()).codexThread, undefined);
    await page.reload();
    await page.getByRole("button", { name: /选择运行器和模型，当前：Pi/ }).waitFor();
    await page.getByRole("textbox", { name: "消息" }).fill("继续 Pi");
    await page.getByRole("button", { name: "发送消息" }).click();
    await page.getByText("Pi 测试回复 · test/pi-fast · effort:low", { exact: true }).waitFor();
    assert.equal((await state()).piSession, piSession);
    assert.equal((await state()).tokenUsage.total.totalTokens, 350);
    await page.locator('input[type="file"]').setInputFiles({ name: "pi图片.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=", "base64") });
    await page.getByRole("button", { name: "pi图片.png", exact: true }).waitFor();
    await page.getByRole("button", { name: "发送消息" }).click();
    await page.getByText("Pi 测试回复 · test/pi-fast · effort:low · 已收到图片", { exact: true }).waitFor();
    await page.getByRole("textbox", { name: "消息" }).fill("等待停止测试");
    await page.getByRole("button", { name: "发送消息" }).click();
    await page.getByRole("button", { name: "停止生成" }).click();
    await page.getByText("已停止生成。", { exact: true }).waitFor();
    await choose("Codex", "test-fast");
    await page.getByRole("textbox", { name: "消息" }).fill("回到 Codex");
    await page.getByRole("button", { name: "发送消息" }).click();
    await page.getByText("测试回复 · test-fast · 已带入 Pi 历史", { exact: true }).waitFor();
    assert.notEqual((await state()).codexThread, codexThread);
    assert.equal((await state()).piSession, undefined);
  } finally { await ctx.close(); }
});


test("追加问题刷新保留、跨标签页同步，原生补充不打断当前回复", async () => {
  const ctx = await browser.newContext();
  try {
    const page = await ctx.newPage();
    await page.goto(url);
    await page.getByRole("button", { name: "创建项目", exact: true }).click();
    await page.getByRole("textbox", { name: "项目名称" }).fill("测试项目");
    await page.getByRole("textbox", { name: "服务器目录" }).fill(join(root, "queue"));
    await page.getByRole("button", { name: "创建项目", exact: true }).click();
    const input = page.getByRole("textbox", { name: "消息" });
    await input.fill("等待停止测试");
    await input.press("Enter");
    await page.getByRole("button", { name: "停止生成" }).waitFor();
    const href = page.url();
    await input.fill("排队第一问");
    await input.press("Enter");
    const queue = page.getByRole("region", { name: "待发送的追加问题" });
    await queue.getByText("排队第一问", { exact: true }).waitFor();
    await input.fill("排队第二问");
    await page.getByRole("button", { name: "追加提问", exact: true }).click();
    await queue.getByText("排队第二问", { exact: true }).waitFor();
    await page.reload();
    await queue.getByText("排队第二问", { exact: true }).waitFor();
    const second = await ctx.newPage();
    await second.goto(href);
    await second.getByText("排队第一问", { exact: true }).waitFor();
    await queue.getByRole("listitem").filter({ hasText: "排队第一问" }).getByRole("button", { name: "取消这条追加问题" }).click();
    await second.getByText("排队第一问", { exact: true }).waitFor({ state: "detached" });
    await queue.getByRole("listitem").filter({ hasText: "排队第二问" }).getByRole("button", { name: "补充到本轮" }).click();
    await page.locator(".bubble").filter({ hasText: "排队第二问" }).waitFor();
    await page.locator(".messages .markdown").filter({ hasText: "测试回复" }).waitFor();
    await queue.waitFor({ state: "detached" });
    assert.equal(await page.locator(".bubble").count(), 2);
  } finally { await ctx.close(); }
});

for (const agent of ["codex", "pi"]) test(`${agent} 停止暂停队列，继续发送按顺序执行并保留附件与模型`, async () => {
  const ctx = await browser.newContext();
  try {
    const page = await ctx.newPage();
    await page.goto(url);
    await page.getByRole("button", { name: "创建项目", exact: true }).click();
    const workspace = join(root, "queue-resume-" + agent);
    await page.getByRole("textbox", { name: "项目名称" }).fill("测试项目");
    await page.getByRole("textbox", { name: "服务器目录" }).fill(workspace);
    await page.getByRole("button", { name: "创建项目", exact: true }).click();
    const input = page.getByRole("textbox", { name: "消息" });
    await input.fill("等待停止测试"); await input.press("Enter");
    await page.getByRole("button", { name: "停止生成" }).waitFor();
    const sid = new URL(page.url()).hash.slice(1);
    const post = data => ctx.request.post(url + "/api/desk", { headers: { origin: url }, data: { session: sid, workspace, agent, ...data } });
    await post({ action: "message", text: "先执行", model: "test-fast", attachments: [{ name: "排队.txt", base64: Buffer.from("queued file").toString("base64") }] });
    await post({ action: "message", text: "再执行", model: "test-deep", attachments: [] });
    await page.getByText("再执行", { exact: true }).waitFor();
    await page.getByRole("button", { name: "停止生成" }).click();
    await page.getByRole("button", { name: "继续发送", exact: true }).waitFor();
    await page.reload();
    await page.getByRole("button", { name: "继续发送", exact: true }).click();
    await page.locator(".messages .markdown").filter({ hasText: agent === "pi" ? "Pi 测试回复 · test-deep" : "测试回复 · test-deep" }).waitFor();
    assert.deepEqual(await page.locator(".bubble").allTextContents(), ["等待停止测试", "先执行", "再执行"]);
    const file = page.getByRole("link", { name: "下载 排队.txt", exact: true });
    assert.equal(await (await ctx.request.get(url + await file.getAttribute("href"))).text(), "queued file");
    await page.getByRole("region", { name: "待发送的追加问题" }).waitFor({ state: "detached" });
  } finally { await ctx.close(); }
});

test("创建项目分别保存名称和目录，刷新及另一浏览器显示名称", async () => {
  const ctx = await browser.newContext();
  const other = await browser.newContext();
  try {
    const page = await ctx.newPage();
    await page.goto(url);
    const primary = page.getByRole("navigation", { name: "主要导航" });
    assert.deepEqual(await primary.getByRole("button").allTextContents(), ["新聊天", "个人助手", "设置"]);
    assert.equal(await page.getByRole("button", { name: "搜索会话", exact: true }).count(), 0);
    await page.getByRole("button", { name: "创建项目", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "创建项目", exact: true });
    const create = dialog.getByRole("button", { name: "创建项目", exact: true });
    assert.equal(await create.isEnabled(), false);
    const directory = join(root, "different-directory-name");
    await dialog.getByRole("textbox", { name: "项目名称" }).fill("我的代码库");
    await dialog.getByRole("textbox", { name: "服务器目录" }).fill(directory);
    await create.click();
    const project = page.getByRole("region", { name: "项目列表" }).getByRole("treeitem", { name: "我的代码库", exact: true });
    await project.waitFor();
    await page.getByRole("textbox", { name: "消息" }).fill("验证项目目录");
    await page.getByRole("button", { name: "发送消息", exact: true }).click();
    await page.locator(".messages .markdown").filter({ hasText: "测试回复" }).waitFor();
    const sid = new URL(page.url()).hash.slice(1);
    const desk = await (await ctx.request.get(url + "/api/desk")).json();
    assert.equal(desk.workspaceNames[directory], "我的代码库");
    assert.equal(desk.sessions.find(session => session.id === sid).workspace, directory);
    await page.reload();
    await project.waitFor();
    const second = await other.newPage();
    await second.goto(page.url());
    await second.getByRole("treeitem", { name: "我的代码库", exact: true }).waitFor();
    // Starting another conversation by path keeps the project's display name.
    await ctx.request.post(url + "/api/desk", { headers: { origin: url }, data: { action: "workspace", path: directory } });
    assert.equal((await (await ctx.request.get(url + "/api/desk")).json()).workspaceNames[directory], "我的代码库");
  } finally { await ctx.close(); await other.close(); }
});

test("输入框与正文同宽，权限在左模型在右；侧栏二级整理排序持久保存", async () => {
  const ctx = await browser.newContext({ viewport: { width: 1912, height: 922 } });
  try {
    const page = await ctx.newPage();
    let releaseThread;
    const holdThread = new Promise(resolve => { releaseThread = resolve; });
    await page.route(/\/assets\/Thread-[^/]+\.js$/, async route => {
      await holdThread;
      await route.continue();
    });
    await page.goto(url);
    await page.getByRole("treeitem", { name: "确认是否为 Codex", exact: true }).first().click();
    const loading = page.getByRole("status", { name: "正在加载会话" });
    let composerBeforeLoad;
    try {
      await loading.waitFor();
      composerBeforeLoad = await page.locator("[data-composer]").boundingBox();
    } finally { releaseThread(); }
    await page.locator(".bubble").waitFor();
    const loadedComposer = await page.locator("[data-composer]").boundingBox();
    assert.ok(Math.abs(loadedComposer.y - composerBeforeLoad.y) <= 1);
    for (const width of [1912, 1280, 390, 320]) {
      await page.setViewportSize({ width, height: 922 });
      const composer = await page.locator("[data-composer]").boundingBox();
      const desktop = width >= 768;
      assert.equal(composer.height, desktop ? 102 : 78);
      assert.ok(Math.abs(922 - composer.y - composer.height - (desktop ? 24 : 12)) <= 1);
      assert.equal(await page.locator("[data-composer]").evaluate(el => getComputedStyle(el).borderRadius), "16px");
      const body = await page.locator(".messages [data-slot=message]").first().boundingBox();
      assert.ok(Math.abs(composer.x - body.x) < 1 && Math.abs(composer.width - body.width) < 1);
      const permission = await page.getByRole("button", { name: /^访问模式，当前/ }).boundingBox();
      const model = await page.getByRole("button", { name: /^选择运行器和模型/ }).boundingBox();
      const send = await page.getByRole("button", { name: "发送消息", exact: true }).boundingBox();
      assert.ok(permission.x + permission.width <= model.x + 1);
      assert.ok(model.x + model.width <= send.x);
      assert.ok(Math.abs(permission.y + permission.height / 2 - send.y - send.height / 2) < 1);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await page.setViewportSize({ width: 1912, height: 922 });
    const views = page.getByRole("button", { name: "整理与排序", exact: true });
    for (const name of ["项目", "最近"]) {
      const label = page.getByRole("button", { name, exact: true });
      await label.hover();
      const metrics = await label.evaluate(el => ({
        size: getComputedStyle(el).fontSize,
        height: el.getBoundingClientRect().height,
        background: getComputedStyle(el).backgroundColor,
      }));
      assert.deepEqual(metrics, { size: "12px", height: 32, background: "rgba(0, 0, 0, 0)" });
    }
    await views.click();
    const organize = page.getByRole("menuitem", { name: "整理侧边栏", exact: true });
    assert.equal(await organize.evaluate(el => getComputedStyle(el).fontFamily.split(",")[0]), '"Geist Variable"');
    await organize.hover();
    await page.getByRole("menuitem", { name: "合并显示", exact: true }).click();
    assert.equal(await page.locator(".projectList").count(), 0);
    await views.click();
    await page.getByRole("menuitem", { name: "最近会话排序", exact: true }).hover();
    await page.getByRole("menuitem", { name: "手动排序", exact: true }).click();
    const rows = page.locator(".recentList [role=treeitem]");
    const secondTitle = await rows.nth(1).getAttribute("aria-label");
    await rows.nth(1).dragTo(rows.nth(0));
    assert.equal(await rows.nth(0).getAttribute("aria-label"), secondTitle);
    await page.reload();
    await rows.first().waitFor();
    assert.equal(await page.locator(".projectList").count(), 0);
    assert.equal(await rows.nth(0).getAttribute("aria-label"), secondTitle);
    assert.equal(await rows.first().getAttribute("draggable"), "true");
    await views.click();
    await page.getByRole("menuitem", { name: "整理侧边栏", exact: true }).hover();
    await page.getByRole("menuitem", { name: "分项目显示", exact: true }).click();
    await page.getByRole("region", { name: "项目列表" }).waitFor();
  } finally { await ctx.close(); }
});

test("文件变更树按项目相对目录分组，同名文件分别打开各自的 diff", async () => {
  const db = new DatabaseSync(join(root, "workspace.sqlite"));
  const workspace = "/data/projects/tree-example";
  const paths = ["core/src/index.ts", "ui/src/index.ts", "core/src/test.ts", "README.md"];
  try {
    const desk = readStoredDesk(db);
    const changes = paths.map(path => ({ path: workspace + "/" + path, diff: "@@ -0,0 +1 @@\n+" + path }));
    desk.sessions.unshift({ id: "tree", title: "文件树", workspace, messages: [
      { id: "user", role: "user", text: "查看修改" },
      { id: "reply", role: "assistant", text: "修改完成", runStatus: "complete", activity: [{
        id: "edit", kind: "tool", label: "修改文件", toolType: "diff", status: "complete",
        files: changes.map(({ path }) => ({ path, added: 1, removed: 0 })), output: JSON.stringify(changes),
      }] },
    ] });
    db.prepare("UPDATE desks SET body=? WHERE id='personal'").run(JSON.stringify(desk));
  } finally { db.close(); }
  const page = await browser.newPage();
  try {
    await page.goto(url + "/#tree");
    const tree = page.getByRole("region", { name: "本轮原生文件变更" });
    await tree.getByText("已更改 4 个文件").waitFor();
    await tree.locator("header").getByText("+4", { exact: true }).waitFor();
    await tree.getByRole("button", { name: "core/src", exact: true }).click();
    assert.equal(await tree.getByText("test.ts", { exact: true }).count(), 0);
    assert.equal(await tree.getByText("index.ts", { exact: true }).count(), 1);
    await tree.getByText("README.md", { exact: true }).waitFor();
    await tree.getByText("index.ts", { exact: true }).click();
    await page.getByRole("dialog").locator('[data-slot="code-diff"]').getByText("ui/src/index.ts", { exact: true }).waitFor();
  } finally { await page.close(); }
});

test("实时日志展开和上翻时面板位置稳定，分段输出沿用同一行", async () => {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  const id = "personal-assistant";
  const command = { id: "current", kind: "tool", command: "npm run build", label: "终端", status: "running", hasOutput: true, outputVersion: "1" };
  const activity = Array.from({ length: 30 }, (_, i) => ({ id: "step-" + i, kind: "tool", label: "读取文件", status: "complete" }));
  const reply = { id: "reply", role: "assistant", text: "", startedAt: Date.now(), activity: [...activity, command] };
  const question = { id: "question", role: "user", text: "查看构建进度\n".repeat(40) };
  const desk = { ...review, sessions: [{ ...review.sessions[0], id, messages: [question, reply] }] };
  let output = "正在构建";
  try {
    await page.addInitScript(() => {
      window.EventSource = class {
        constructor() { window.logStream = this; }
        close() {}
      };
    });
    await page.route("**/api/desk?*", route => route.fulfill({ json: desk }));
    await page.route("**/messages/reply", route => route.fulfill({ json: { ...reply, activity: [{ ...command, output }] } }));
    await page.goto(url + "/#" + id);
    const panel = page.getByRole("region", { name: "执行日志", exact: true });
    const viewport = panel.getByRole("region", { name: "执行日志明细" });
    const selected = panel.getByRole("button", { name: "构建项目" });
    await selected.click();
    const line = await panel.getByText(output, { exact: true }).locator("..").elementHandle();
    assert.ok(await selected.evaluate(el => {
      const rect = el.getBoundingClientRect(), bounds = el.closest(".logViewport").getBoundingClientRect();
      return rect.top >= bounds.top - 1 && rect.bottom <= bounds.bottom + 1;
    }), "从简报展开的命令仍在日志视口内");

    const follow = panel.getByRole("button", { name: "跟随最新" });
    await viewport.evaluate(el => { el.scrollTop = el.scrollHeight; });
    await follow.waitFor({ state: "hidden" });
    const geometry = () => panel.evaluate(el => [el.offsetHeight, el.getBoundingClientRect().top, el.closest(".messages").scrollTop]);
    const before = await geometry();
    await viewport.evaluate(el => el.scrollBy(0, -160));
    await follow.waitFor();
    assert.deepEqual(await geometry(), before, "跟随按钮出现时不会推移聊天");
    const reading = await viewport.evaluate(el => el.scrollTop);

    output += " 50%";
    command.outputVersion = "2";
    reply.activity.push({ id: "next", kind: "tool", label: "检查结果", status: "complete" });
    await page.evaluate(snapshot => window.logStream.onmessage({ data: JSON.stringify(snapshot) }), desk);
    await panel.getByText(output, { exact: true }).waitFor({ state: "attached" });
    assert.ok(await line.evaluate(el => el.isConnected), "流式追加保留输出行及其动画状态");
    assert.equal(await viewport.evaluate(el => el.scrollTop), reading);
    assert.deepEqual(await geometry(), before);

    await follow.click();
    await follow.waitFor({ state: "hidden" });
    assert.ok(await viewport.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop <= 1));
    assert.deepEqual(await geometry(), before);
  } finally { await page.close(); }
});

for (const agent of ["codex", "pi"]) test(`${agent} 活动动画、过程说明与最终回答分离，日志按需加载且刷新恢复`, async () => {
  const ctx = await browser.newContext();
  try {
    const page = await ctx.newPage();
    const errors = []; page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(agent => localStorage.setItem("agent-selection", JSON.stringify({ agent, model: "" })), agent);
    await page.goto(url);
    await page.getByRole("button", { name: "创建项目", exact: true }).click();
    await page.getByRole("textbox", { name: "项目名称" }).fill("活动验证");
    await page.getByRole("textbox", { name: "服务器目录" }).fill(join(root, "activity-" + agent));
    await page.getByRole("dialog").getByRole("button", { name: "创建项目", exact: true }).click();
    await page.getByRole("textbox", { name: "消息" }).fill("活动记录测试");
    await page.getByRole("button", { name: "发送消息", exact: true }).click();
    const activity = page.locator('[data-slot="run-activity"]');
    const summary = activity.locator(':scope > div > button[aria-controls]');
    await activity.locator(':scope > [aria-busy="true"]').waitFor();
    const preview = page.locator('[data-slot="live-commentary"]');
    await preview.getByText("我会先检查项目，再运行构建。", { exact: true }).waitFor();
    assert.equal(await summary.getAttribute("aria-expanded"), "false");
    if (agent === "pi") await page.getByRole("button", { name: /^本轮平均输出速度 [0-9]/ }).waitFor();
    const steps = activity.locator('[data-slot="activity-preview"]');
    await steps.locator('[data-status="complete"]').filter({ hasText: "读取 SKILL.md" }).waitFor();
    await steps.locator('[data-status="active"]').filter({ hasText: "构建项目" }).waitFor();
    assert.equal(await steps.getByRole("listitem").count(), 5);
    assert.doesNotMatch(await steps.innerText(), /\/bin\/bash|\/demo\/|项目说明|README/);
    assert.equal(await activity.locator(".beui-text-shimmer").evaluate(element => [getComputedStyle(element).animationName, getComputedStyle(element, "::before").animationName].some(name => name !== "none")), true);
    await page.emulateMedia({ reducedMotion: "reduce" });
    assert.equal(await activity.locator(".beui-text-shimmer").evaluate(element => getComputedStyle(element).animationName), "none");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    assert.equal(await page.locator("[data-slot=terminal-block]").count(), 0);
    await page.getByRole("region", { name: "本轮原生文件变更" }).waitFor();
    assert.equal(await page.locator('[data-slot="code-diff"]').count(), 0);
    await page.locator(".assistantMessage .markdown").filter({ hasText: /测试回复/ }).waitFor();
    assert.equal(await preview.count(), 0);
    assert.equal(await steps.count(), 0);
    const sid = new URL(page.url()).hash.slice(1);
    const response = await ctx.request.get(url + "/api/desk?view=workspace&session=" + sid);
    const message = (await response.json()).sessions.find(session => session.id === sid).messages.at(-1);
    if (agent === "pi") assert.equal(message.reportedOutputTokens, 50);
    assert.ok(message.startedAt && message.finishedAt >= message.startedAt);
    assert.equal(message.runStatus, "complete");
    assert.ok(message.activity.some(entry => entry.kind === "commentary" && entry.text.includes("先检查项目")));
    assert.ok(message.activity.some(entry => entry.kind === "tool" && entry.status === "complete" && entry.output === undefined && entry.hasOutput));
    assert.ok(!message.text.includes("先检查项目"));
    const changes = page.getByRole("region", { name: "本轮原生文件变更" });
    await changes.waitFor();
    const path = agent === "codex" ? "/demo/example.ts" : "/demo/pi-example.ts";
    const folder = changes.getByRole("button", { name: "/demo", exact: true });
    const file = changes.getByRole("button", { name: "查看变更 " + path, exact: true });
    await changes.getByText("已更改 1 个文件", { exact: true }).waitFor();
    const count = agent === "pi" ? 2 : 1;
    const totals = changes.locator("header");
    await totals.getByText("+" + count, { exact: true }).waitFor();
    await totals.getByText("−" + count, { exact: true }).waitFor();
    await folder.click();
    assert.equal(await file.count(), 0);
    assert.equal(await folder.getAttribute("aria-expanded"), "false");
    await folder.click();
    assert.ok(!(await changes.innerText()).includes("no-patch.ts"));
    assert.equal(await page.locator('[data-slot="code-diff"]').count(), 0);
    await changes.getByRole("button", { name: new RegExp(path) }).click();
    const turnDialog = page.getByRole("dialog", { name: "本轮文件变更 " + path, exact: true });
    await turnDialog.locator('[data-slot="code-diff"]').first().waitFor();
    await turnDialog.evaluate(el => Promise.all(el.getAnimations().map(animation => animation.finished)));
    const box = await turnDialog.boundingBox();
    const viewport = page.viewportSize();
    assert.ok(box.x > 0 && Math.abs(box.x + box.width - viewport.width) < 2 && box.height === viewport.height);
    await page.setViewportSize({ width: 390, height: 844 });
    const mobileBox = await turnDialog.boundingBox();
    assert.ok(Math.abs(mobileBox.x) < 1 && mobileBox.width === 390);
    await page.setViewportSize(viewport);
    assert.equal(await turnDialog.locator('[data-slot="code-diff"]').count(), agent === "pi" ? 2 : 1);
    if (agent === "pi") {
      await turnDialog.getByText("const value = 1;", { exact: true }).first().waitFor();
      await turnDialog.getByText("const value = 2;", { exact: true }).waitFor();
    }
    await turnDialog.getByRole("button", { name: "关闭", exact: true }).click();
    await summary.click();
    assert.equal(await summary.getAttribute("aria-expanded"), "true");
    await activity.getByText("我会先检查项目，再运行构建。", { exact: true }).waitFor();
    if (agent === "codex") {
      await activity.getByRole("button", { name: "执行计划", exact: true }).click();
      await activity.getByText("已完成 2/2 步", { exact: true }).waitFor({ state: "attached" });
      assert.match(await summary.innerText(), /8 步.*1 个文件变更/);
      const diff = activity.getByRole("button", { name: "修改 example.ts" }); await diff.click();
      await page.getByRole("dialog").locator('[data-slot="code-diff"]').getByText("const ready = true;", { exact: true }).waitFor();
      await page.keyboard.press("Escape");
      await page.waitForFunction(el => document.activeElement === el, await diff.elementHandle());
    }
    await activity.getByRole("button", { name: "构建项目", exact: true }).click();
    await activity.locator("[data-slot=terminal-block]").getByText(/build output/).waitFor();
    await activity.locator('[data-slot="terminal-block"]').getByText("退出码 0", { exact: true }).waitFor();
    await page.evaluate(() => Promise.all(document.getAnimations().filter(animation => Number.isFinite(animation.effect?.getComputedTiming().iterations)).map(animation => animation.finished.catch(() => {}))));
    await activity.locator("[data-slot=terminal-block]").getByText("npm run build", { exact: true }).waitFor();
    assert.ok(await activity.locator(".logViewport").evaluate(element => element.scrollWidth <= element.clientWidth + 1));
    await summary.click();
    await page.locator(".commandRecord").waitFor({ state: "hidden" });
    await page.locator(".assistantMessage .markdown").filter({ hasText: /测试回复/ }).waitFor();
    await page.reload();
    await summary.waitFor();
    assert.equal(await summary.getAttribute("aria-expanded"), "false");
    await changes.waitFor();
    await file.waitFor();
    assert.equal(await folder.getAttribute("aria-expanded"), "true");
    assert.equal(await page.locator('[data-slot="code-diff"]').count(), 0);
    assert.equal(await page.locator("[data-slot=terminal-block]").count(), 0);
    await page.emulateMedia({ reducedMotion: "reduce" });
    await summary.click();
    assert.doesNotMatch(await activity.locator(".logViewport").innerText(), /\/bin\/bash|npm run build/);
    await activity.getByRole("searchbox").fill("构建项目");
    assert.equal(await activity.getByRole("listitem").count(), 1);
    await activity.getByText("构建项目", { exact: true }).waitFor();
    await activity.getByRole("button", { name: /^失败 0$/ }).click();
    await activity.getByText("没有匹配的执行记录").waitFor();
    assert.ok(message.activity.filter(entry => entry.kind === "tool").every(entry => entry.observedAt >= message.startedAt));
    if (agent === "codex") assert.equal(message.activity.find(entry => entry.id === "read-SKILL.md").commandActions[0].type, "read");
    assert.deepEqual(errors, []);
  } finally { await ctx.close(); }
});

test("服务恢复将未完成活动标为中断，保留并暂停追加问题", async () => {
  const directory = await mkdtemp(join(tmpdir(), "yoyodesk-recovery-"));
  let child;
  const start = async () => {
    child = spawn(process.execPath, ["server/index.ts"], { env: { ...process.env, PORT: "0", HOST: "127.0.0.1", YOYODESK_DATA: directory, YOYODESK_CODEX: resolve("tests/fixtures/codex.mjs"), YOYODESK_PI: resolve("tests/fixtures/pi.mjs") }, stdio: ["ignore", "pipe", "inherit"] });
    const [data] = await once(child.stdout, "data"); return String(data).trim();
  };
  const stop = async () => { if (child?.exitCode === null) { const exited = once(child, "exit"); child.kill(); await exited; } };
  try {
    const address = await start(); await (await fetch(address + "/api/desk")).json(); await stop();
    const db = new DatabaseSync(join(directory, "workspace.sqlite"));
    try {
      const desk = JSON.parse(JSON.stringify(readStoredDesk(db)));
      desk.sessions = [{ id: "recovery", workspace: directory, title: "中断恢复", running: true, messages: [{ id: "u", role: "user", text: "检查项目" }, { id: "a", role: "assistant", text: "", startedAt: 1000, activity: [{ id: "tool", kind: "tool", label: "构建", status: "running", output: "执行日志" }] }], queue: [{ id: "q", text: "继续检查", attachments: [], agent: "codex", model: "", mode: "标准模式", permission: "仅可查看", createdAt: 1001 }] }];
      db.prepare("UPDATE desks SET body=? WHERE id='personal'").run(JSON.stringify(desk));
    } finally { db.close(); }
    const restored = (await (await fetch(await start() + "/api/desk")).json()).sessions[0];
    assert.equal(restored.running, false); assert.equal(restored.queuePaused, true); assert.equal(restored.queue[0].id, "q");
    assert.equal(restored.messages.length, 2); assert.equal(restored.messages[1].runStatus, "cancelled");
    assert.equal(restored.messages[1].activity[0].status, "error"); assert.ok(restored.messages[1].finishedAt > 1000);
    assert.match(restored.messages[1].text, /上轮回答已中断/);
  } finally { await stop(); await rm(directory, { recursive: true, force: true }); }
});

test("错误卡重试与停止后继续接入 CLI，保留原始回答和输入草稿", async () => {
  const page = await browser.newPage();
  try {
    await page.goto(url);
    await page.getByRole("button", { name: "创建项目", exact: true }).click();
    await page.getByRole("textbox", { name: "项目名称" }).fill("恢复测试");
    await page.getByRole("textbox", { name: "服务器目录" }).fill(join(root, "recover-actions"));
    await page.getByRole("dialog").getByRole("button", { name: "创建项目", exact: true }).click();
    const input = page.getByRole("textbox", { name: "消息" });
    await input.fill("执行失败测试");
    await page.locator('input[type="file"]').setInputFiles({ name: "恢复附件.txt", mimeType: "text/plain", buffer: Buffer.from("需要重新传入CLI的文件") });
    await input.press("Enter");
    const error = page.locator('[data-slot="error-state"]');
    await error.getByText("构建命令失败", { exact: true }).waitFor();
    await page.locator(".markdown").getByText("先保留这一段回答。", { exact: true }).waitFor();
    await input.fill("保留这个草稿");
    await error.getByRole("button", { name: "重试", exact: true }).click();
    await page.locator(".markdown").getByText("测试回复 · effort:low", { exact: true }).waitFor();
    assert.equal(await input.inputValue(), "保留这个草稿");
    assert.equal(await page.getByRole("link", { name: "下载 恢复附件.txt", exact: true }).count(), 2);
    assert.equal(await page.locator(".bubble").filter({ hasText: "执行失败测试" }).count(), 2);
    assert.equal(await error.getByRole("button", { name: "重试", exact: true }).count(), 0);
    await input.fill("等待停止测试"); await input.press("Enter");
    await page.getByRole("button", { name: "停止生成", exact: true }).click();
    await page.locator('[data-slot="stopped-run"]').getByRole("button", { name: "继续回答", exact: true }).click();
    await page.locator(".bubble").getByText("请继续刚才未完成的工作。", { exact: true }).waitFor();
    await page.locator(".messages [data-slot=message]").last().getByText("测试回复 · effort:low", { exact: true }).waitFor();
    const desk = await (await page.request.get(url + "/api/desk")).json();
    const session = desk.sessions.find(session => session.id === new URL(page.url()).hash.slice(1));
    assert.equal(session.messages[1].runStatus, "error");
    assert.equal(session.messages.at(-1).runStatus, "complete");
  } finally { await page.close(); }
});

for (const agent of ["codex", "pi"]) test(`${agent} 工具执行期间增量显示终端输出，不虚构退出码或计划`, async () => {
  const ctx = await browser.newContext();
  try {
    await ctx.addInitScript(agent => localStorage.setItem("agent-selection", JSON.stringify({ agent, model: "" })), agent);
    const page = await ctx.newPage();
    await page.goto(url);
    await page.getByRole("button", { name: "创建项目", exact: true }).click();
    await page.getByRole("textbox", { name: "项目名称" }).fill("流式执行");
    await page.getByRole("textbox", { name: "服务器目录" }).fill(join(root, "stream-tool-" + agent));
    await page.getByRole("dialog").getByRole("button", { name: "创建项目", exact: true }).click();
    await page.getByRole("textbox", { name: "消息" }).fill("活动记录测试");
    await page.getByRole("button", { name: "发送消息", exact: true }).click();
    const activity = page.locator('[data-slot="run-activity"]');
    await activity.locator(':scope > div > button[aria-controls]').click();
    assert.equal(await activity.locator('[data-slot="activity-preview"]').count(), 0);
    await activity.getByRole("button", { name: "构建项目", exact: true }).click();
    const terminal = activity.locator('[data-slot="terminal-block"]');
    await terminal.getByText("正在检查依赖…", { exact: true }).waitFor();
    assert.equal(await terminal.getByText(/^退出码 /).count(), 0);
    if (agent === "pi") assert.equal(await activity.locator('[data-slot="agent-plan"]').count(), 0);
    await terminal.getByText("退出码 0", { exact: true }).waitFor();
    await page.locator(".markdown").filter({ hasText: /测试回复/ }).waitFor();
  } finally { await ctx.close(); }
});

test("新聊天同列居中，选择已有项目和项目内新聊天都不生成空白历史", async () => {
  const ctx = await browser.newContext({ viewport: { width: 3430, height: 1926 } });
  try {
    const page = await ctx.newPage(); await page.goto(url);
    const original = await (await ctx.request.get(url + "/api/desk")).json();
    await page.getByRole("button", { name: "选择项目", exact: true }).first().click();
    const chooser = page.getByRole("menu");
    assert.equal(await chooser.getByRole("textbox").count(), 0);
    await chooser.getByRole("menuitem", { name: "示例 · YoyoDesk", exact: true }).click();
    await page.getByRole("textbox", { name: "消息", exact: true }).waitFor();
    for (const width of [3430, 1912, 1024, 390]) {
      await page.setViewportSize({ width, height: 922 });
      const card = await page.locator("[data-composer]").boundingBox();
      const recent = await page.locator(".recentSessions").boundingBox();
      assert.ok(Math.abs(card.x - recent.x) < 1 && Math.abs(card.width - recent.width) < 1, JSON.stringify({ width, card, recent }));
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    await page.setViewportSize({ width: 1912, height: 922 });
    await page.locator(".projectList").getByRole("treeitem", { name: "示例 · YoyoDesk", exact: true }).hover();
    await page.getByRole("button", { name: "示例 · YoyoDesk 的项目菜单" }).click();
    await page.getByRole("dialog").getByRole("button", { name: "新建会话", exact: true }).click();
    await page.reload(); await page.locator(".recentSessions").waitFor();
    const after = await (await ctx.request.get(url + "/api/desk")).json();
    assert.equal(after.sessions.length, original.sessions.length);
    assert.equal(after.sessions.filter(session => !session.messages.length).length, 0);
  } finally { await ctx.close(); }
});

test("项目和最近分别收起，刷新保留，展开后仍可打开会话", async () => {
  const ctx = await browser.newContext();
  try {
    const page = await ctx.newPage(); await page.goto(url);
    const projects = page.getByRole("button", { name: "项目", exact: true });
    const recent = page.getByRole("button", { name: "最近", exact: true });

    await projects.click(); await recent.click();
    assert.equal(await page.locator(".projectList").count(), 0);
    assert.equal(await page.locator(".recentList [role=treeitem]").count(), 0);
    await page.reload(); await projects.waitFor();
    assert.equal(await projects.getAttribute("aria-expanded"), "false");
    assert.equal(await recent.getAttribute("aria-expanded"), "false");
    await recent.click();
    await page.locator(".recentList [role=treeitem]").first().click();
    await page.locator(".bubble").waitFor();
    assert.equal(await projects.getAttribute("aria-expanded"), "false");
    await projects.click(); await page.locator(".projectList").waitFor();
  } finally { await ctx.close(); }
});

test("已选模型按 Agent 和供应商添加，搜索全选、取消和移除后刷新保留", async () => {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  try {
    await page.route(/\/api\/models(?:\?|$)/, async route => {
      const response = await route.fetch();
      const groups = await response.json();
      groups.find(g => g.id === "pi").models.push({ id: "another/pi-fast", name: "pi-fast", provider: "another" });
      await route.fulfill({ json: groups });
    });
    await page.goto(url);
    await openWorkbench(page, "模型");
    const settings = page.getByRole("dialog", { name: "设置", exact: true });
    const pi = settings.getByRole("region", { name: "Pi 已选模型" });
    await pi.getByText("pi-default", { exact: true }).waitFor();
    assert.equal(await pi.getByRole("button", { name: /^移除 / }).count(), 1);
    const add = settings.getByRole("button", { name: "添加模型", exact: true });
    const dialog = page.getByRole("dialog", { name: "添加模型", exact: true });
    await settings.getByRole("region", { name: "Codex 已选模型" }).getByText("OpenAI", { exact: true }).waitFor();
    await add.click();
    assert.equal(await dialog.getByLabel("供应商", { exact: true }).locator("option:checked").innerText(), "OpenAI");
    await dialog.getByLabel("Agent", { exact: true }).selectOption("pi");
    await dialog.getByLabel("供应商", { exact: true }).selectOption("test");
    await dialog.getByRole("checkbox", { name: "test/pi-fast", exact: true }).click();
    await dialog.getByRole("button", { name: "取消" }).click();
    assert.equal(await pi.getByRole("button", { name: /^移除 / }).count(), 1);
    await add.click();
    await dialog.getByLabel("Agent", { exact: true }).selectOption("pi");
    const provider = dialog.getByLabel("供应商", { exact: true });
    await provider.selectOption("test");
    await dialog.getByRole("textbox", { name: "搜索模型" }).fill("fast");
    await dialog.getByRole("checkbox", { name: "全选搜索结果" }).click();
    await provider.selectOption("another");
    await dialog.getByRole("checkbox", { name: "全选", exact: true }).click();
    const response = page.waitForResponse(r => r.url().endsWith("/api/models?refresh=1"));
    await dialog.getByRole("button", { name: "重新获取模型" }).click();
    assert.equal((await response).status(), 200);
    await dialog.getByRole("button", { name: "添加到已选模型（2）" }).click();
    assert.equal(await pi.getByRole("button", { name: /^移除 / }).count(), 3);
    await settings.getByRole("button", { name: "关闭", exact: true }).click();
    await page.reload();
    await page.getByRole("button", { name: /^选择运行器和模型/ }).click();
    await page.getByRole("menuitem", { name: "Pi", exact: true }).click();
    const choices = page.locator(".modelChoices");
    for (const id of ["test/pi-default", "test/pi-fast", "another/pi-fast"])
      await choices.getByRole("menuitem", { name: id, exact: true }).waitFor();
    assert.equal(await choices.getByRole("menuitem").count(), 3);
    await page.keyboard.press("Escape");
    await openWorkbench(page, "模型");
    await pi.getByRole("button", { name: "移除 pi-default" }).click();
    await page.reload();
    await openWorkbench(page, "模型");
    await pi.getByText("another", { exact: true }).waitFor();
    assert.equal(await pi.getByRole("button", { name: /^移除 / }).count(), 2);
  } finally { await page.close(); }
});

test("Go 目录刷新后隐藏旧收藏和向量模型，供应商出错仍保留原生目录", async () => {
  const page = await browser.newPage();
  const goId = "opencode-go/kimi-k3";
  const catalogFile = join(root, "go-models.json");
  try {
    await writeFile(catalogFile, JSON.stringify([...goCatalog, { id: "kimi-k3", type: "chat" }]));
    await page.request.get(url + "/api/models?refresh=1");
    await page.addInitScript(ids => localStorage.setItem("preferences", JSON.stringify({
      "聊天模型": JSON.stringify({ codex: ids, pi: ids }),
    })), [goId, "opencode-go/deepseek-v4.1-flash"]);
    await page.goto(url);
    await openWorkbench(page, "模型");
    const settings = page.getByRole("dialog", { name: "设置", exact: true });
    await settings.getByText("kimi-k3", { exact: true }).first().waitFor();
    await writeFile(catalogFile, JSON.stringify(goCatalog));
    await settings.getByRole("button", { name: "添加模型", exact: true }).click();
    const add = page.getByRole("dialog", { name: "添加模型", exact: true });
    await add.getByRole("button", { name: "重新获取模型" }).click();
    for (const agent of ["codex", "pi"]) {
      await add.getByLabel("Agent", { exact: true }).selectOption(agent);
      await add.getByLabel("供应商", { exact: true }).selectOption("opencode-go");
      await add.getByText("1 个模型").waitFor();
      await add.getByRole("checkbox", { name: "opencode-go/deepseek-v4.1-flash" }).waitFor();
    }
    await add.getByRole("button", { name: "取消" }).click();
    assert.equal(await settings.getByText("kimi-k3", { exact: true }).count(), 0);
    await settings.getByRole("button", { name: "关闭", exact: true }).click();
    await page.getByRole("button", { name: /^选择运行器和模型/ }).click();
    for (const name of ["Codex", "Pi"]) {
      await page.getByRole("menuitem", { name, exact: true }).click();
      await page.getByRole("menuitem", { name: "opencode-go/deepseek-v4.1-flash" }).waitFor();
      assert.equal(await page.getByRole("menuitem", { name: goId }).count(), 0);
    }
    await rm(catalogFile);
    const groups = await (await page.request.get(url + "/api/models?refresh=1")).json();
    for (const group of groups) {
      assert.match(group.error, /OpenCode Go/);
      assert.ok(group.models.some(m => m.id && m.provider !== "opencode-go"));
      assert.ok(!group.models.some(m => m.provider === "opencode-go"));
    }
  } finally {
    await writeFile(catalogFile, JSON.stringify(goCatalog));
    await page.request.get(url + "/api/models?refresh=1");
    await page.close();
  }
});

test("Codex 添加 OpenCode Go 后可以发送、刷新续聊并切回原供应商", async () => {
  const page = await browser.newPage();
  const model = "opencode-go/deepseek-v4.1-flash";
  try {
    await page.route("**/api/opencode-go/quota", route => route.fulfill({ json: { windows: [
      { period: "weekly", remainingPercent: 74, durationMinutes: 10080 },
      { period: "monthly", remainingPercent: 59, durationMinutes: null },
    ] } }));
    await page.goto(url);
    await openWorkbench(page, "模型");
    const settings = page.getByRole("dialog", { name: "设置", exact: true });
    await settings.getByRole("button", { name: "添加模型", exact: true }).click();
    const add = page.getByRole("dialog", { name: "添加模型" });
    await add.getByLabel("Agent", { exact: true }).selectOption("codex");
    await add.getByLabel("供应商", { exact: true }).selectOption("opencode-go");
    await add.getByRole("checkbox", { name: model, exact: true }).click();
    await add.getByRole("button", { name: "添加到已选模型（1）" }).click();
    await settings.getByRole("region", { name: "Codex 已选模型" }).getByText("OpenCode Go").waitFor();
    await settings.getByRole("button", { name: "关闭", exact: true }).click();
    await page.getByRole("button", { name: "创建项目", exact: true }).click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "项目名称" }).fill("供应商切换");
    await dialog.getByRole("textbox", { name: "服务器目录" }).fill(join(root, "codex-go"));
    await dialog.getByRole("button", { name: "创建项目", exact: true }).click();
    const picker = page.getByRole("button", { name: /^选择运行器和模型/ });
    async function choose(id) {
      await picker.click();
      await page.getByRole("menuitem", { name: "Codex", exact: true }).click();
      await page.getByRole("menuitem", { name: id, exact: true }).click();
    }
    async function send(expected) {
      const replies = page.locator(".markdown").getByText(expected, { exact: true });
      const previous = await replies.count();
      await page.getByRole("textbox", { name: "消息" }).fill("核对供应商");
      await page.getByRole("button", { name: "发送消息", exact: true }).click();
      await replies.nth(previous).waitFor();
      const id = new URL(page.url()).hash.slice(1);
      return (await page.request.get(url + "/api/sessions/" + id + "?view=full")).json();
    }
    await choose(model);
    await page.getByRole("button", { name: "OpenCode Go 周额度剩余 74%" }).click();
    await page.getByText("月额度剩余 59%", { exact: true }).waitFor();
    await page.keyboard.press("Escape");
    const first = await send("新建 · opencode-go · deepseek-v4.1-flash");
    assert.equal(first.model, model);
    assert.ok(first.codexThread);
    await page.reload();
    await picker.filter({ hasText: "Codex · deepseek-v4.1-flash" }).waitFor();
    assert.equal((await send("续聊 · opencode-go · deepseek-v4.1-flash")).codexThread, first.codexThread);
    await choose("test-default");
    const native = await send("带入历史 · openai · test-default");
    assert.equal(native.model, "test-default");
    assert.notEqual(native.codexThread, first.codexThread);
    await choose(model);
    const back = await send("带入历史 · opencode-go · deepseek-v4.1-flash");
    assert.equal(back.model, model);
    assert.notEqual(back.codexThread, native.codexThread);
  } finally { await page.close(); }
});

test("输入框闪电按轮传给 Codex，刷新保留选择，不支持的模型隐藏开关", async () => {
  const ctx = await browser.newContext();
  try {
    await ctx.addInitScript(() => localStorage.setItem("preferences", JSON.stringify({ "聊天模型": "{}" })));
    const page = await ctx.newPage();
    await page.goto(url);
    await page.getByRole("button", { name: "创建项目", exact: true }).first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("textbox", { name: "项目名称" }).fill("速度测试");
    await dialog.getByRole("textbox", { name: "服务器目录" }).fill(join(root, "fast-mode"));
    await dialog.getByRole("button", { name: "创建项目", exact: true }).click();
    const bolt = page.getByRole("button", { name: "快速模式", exact: true });
    const input = page.getByRole("textbox", { name: "消息" });
    for (const tier of ["priority", "default"]) {
      if (tier === "default") {
        await page.reload();
        await page.getByRole("button", { name: "快速模式", pressed: true }).waitFor();
      }
      assert.equal(await bolt.getAttribute("aria-pressed"), String(tier === "default"));
      await bolt.click();
      assert.equal(await input.inputValue(), "");
      await input.fill("核对速度档");
      await input.press("Enter");
      await page.getByText("本轮速度 " + tier, { exact: true }).waitFor();
    }
    await page.getByRole("button", { name: /^选择运行器和模型/ }).click();
    await page.getByRole("menuitem", { name: "test-deep", exact: true }).click();
    assert.equal(await bolt.count(), 0);
  } finally { await ctx.close(); }
});

test("已有会话恢复实际模型，新会话沿用上次模型，菜单只有列表滚动", async () => {
  const ctx = await browser.newContext();
  try {
    await ctx.addInitScript(() => {
      if (!localStorage.getItem("preferences")) localStorage.setItem("preferences", JSON.stringify({ "聊天模型": "{}" }));
    });
    const page = await ctx.newPage(); await page.goto(url);
    const choose = page.getByRole("button", { name: /^选择运行器和模型/ });
    await choose.filter({ hasText: "Test Default" }).waitFor();
    await page.getByRole("button", { name: "创建项目", exact: true }).click();
    await page.getByRole("textbox", { name: "项目名称" }).fill("模型记忆");
    await page.getByRole("textbox", { name: "服务器目录" }).fill(join(root, "remember-model"));
    await page.getByRole("dialog").getByRole("button", { name: "创建项目", exact: true }).click();
    await choose.click(); await page.getByRole("menuitem", { name: "Codex", exact: true }).click();
    const menu = page.locator(".modelPicker");
    const scroll = await menu.evaluate(element => ({ outer: getComputedStyle(element).overflowY, inner: getComputedStyle(element.querySelector(".modelChoices")).overflowY }));
    assert.equal(scroll.outer, "hidden"); assert.equal(scroll.inner, "auto");
    await page.getByRole("menuitem", { name: "test-deep", exact: true }).click();
    await page.getByRole("textbox", { name: "消息" }).fill("保留模型");
    await page.getByRole("button", { name: "发送消息", exact: true }).click();
    await page.locator(".markdown").getByText("测试回复 · test-deep", { exact: true }).waitFor();
    const savedUrl = page.url();
    const other = await browser.newContext();
    try {
      const fresh = await other.newPage();
      await fresh.goto(url);
      await fresh.getByRole("button", { name: /^选择运行器和模型/ }).filter({ hasText: "Test Deep" }).waitFor();
      await fresh.getByRole("button", { name: "配置思考强度" }).click();
      await fresh.getByRole("menuitemradio", { name: "高", exact: true, checked: true }).waitFor();
    } finally { await other.close(); }
    await page.getByRole("button", { name: "新建会话", exact: true }).click();
    await choose.filter({ hasText: "Test Deep" }).waitFor();
    await page.reload(); await choose.filter({ hasText: "Test Deep" }).waitFor();
    await choose.click(); await page.getByRole("menuitem", { name: "Codex", exact: true }).click();
    await page.getByRole("menuitem", { name: "test-fast", exact: true }).click();
    await page.goto(savedUrl); await page.locator(".bubble").waitFor();
    await choose.filter({ hasText: "Test Deep" }).waitFor();
    await page.getByRole("button", { name: "新建会话", exact: true }).click();
    // An unsent picker change does not replace the last model used for a run.
    await choose.filter({ hasText: "Test Deep" }).waitFor();
  } finally { await ctx.close(); }
});

test("删除会话跨标签同步，副本独立，附件在最后一个引用删除后清理", async () => {
  const ctx = await browser.newContext();
  try {
    const page = await ctx.newPage(); await page.goto(url);
    await page.getByRole("button", { name: "创建项目", exact: true }).click();
    await page.getByRole("textbox", { name: "项目名称" }).fill("删除测试");
    await page.getByRole("textbox", { name: "服务器目录" }).fill(join(root, "delete-session"));
    await page.getByRole("dialog").getByRole("button", { name: "创建项目", exact: true }).click();
    await page.getByRole("textbox", { name: "消息" }).fill("可删除的聊天");
    await page.locator('input[type="file"]').setInputFiles({ name: "引用.txt", mimeType: "text/plain", buffer: Buffer.from("共享附件") });
    await page.getByRole("button", { name: "发送消息", exact: true }).click();
    await page.locator(".markdown").getByText("测试回复", { exact: true }).waitFor();
    const sid = new URL(page.url()).hash.slice(1);
    const file = await page.getByRole("link", { name: "下载 引用.txt", exact: true }).getAttribute("href");
    const second = await ctx.newPage(); await second.goto(page.url()); await second.locator(".bubble").waitFor();
    await page.getByRole("button", { name: "可删除的聊天 的菜单", exact: true }).first().click();
    await page.getByRole("dialog").getByRole("button", { name: "复制为新会话", exact: true }).click();
    await page.locator("[data-slot=chat-title]").filter({ hasText: "可删除的聊天 · 副本" }).waitFor();
    const copyId = new URL(page.url()).hash.slice(1);
    await page.getByRole("button", { name: "可删除的聊天 的菜单", exact: true }).first().click();
    await page.getByRole("dialog").getByRole("button", { name: "删除会话", exact: true }).click();
    await second.waitForFunction(() => !location.hash);
    assert.equal((await ctx.request.get(url + file)).status(), 200);
    assert.ok(!(await (await ctx.request.get(url + "/api/desk")).json()).sessions.some(session => session.id === sid));
    await page.getByRole("button", { name: "可删除的聊天 · 副本 的菜单", exact: true }).first().click();
    await page.getByRole("dialog").getByRole("button", { name: "删除会话", exact: true }).click();
    await page.waitForFunction(() => !location.hash);
    assert.equal((await ctx.request.get(url + file)).status(), 404);
    await page.reload();
    const desk = await (await ctx.request.get(url + "/api/desk")).json();
    assert.ok(!desk.sessions.some(session => [sid, copyId].includes(session.id)));
  } finally { await ctx.close(); }
});

async function sidebarAction(page, row, label) {
  await row.hover();
  await row.getByRole("button", { name: /的(项目)?菜单$/ }).click();
  const menu = page.getByRole("dialog");
  await menu.getByRole("button", { name: label, exact: true }).click();
  await menu.waitFor({ state: "hidden" });
}

test("项目和会话排序独立保存，拖动不改变会话归属、正文和最近列表", async () => {
  const ctx = await browser.newContext({ locale: "zh-CN", reducedMotion: "reduce" });
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(5500);
    const read = async () => (await ctx.request.get(url + "/api/desk")).json();
    const before = await read();
    const [a, b] = before.workspaces;
    const project = path => page.locator(`.projectList [data-resource-id="${path}"]`);
    const folders = page.locator(".projectList [data-kind=folder]");
    const rows = page.locator(".projectList [data-kind=file]:has([data-channel])");
    const recent = page.locator(".recentList [role=treeitem]");
    const ids = locator => locator.evaluateAll(list => list.map(el => el.dataset.resourceId));
    const waitFirst = (kind, id) => page.waitForFunction(([kind, id]) =>
      document.querySelector(".projectList [data-kind=" + kind + "]")?.dataset.resourceId === id, [kind, id]);
    await page.goto(url);
    await rows.first().waitFor();
    const [one, two, three] = await ids(rows);
    const oldRecent = await ids(recent);
    await sidebarAction(page, rows.nth(2), "置顶");
    await waitFirst("file", three);
    await sidebarAction(page, rows.first(), "下移");
    await waitFirst("file", one);
    assert.deepEqual((await ids(rows)).slice(0, 3), [one, three, two]);
    await rows.nth(1).dragTo(rows.first());
    await waitFirst("file", three);
    await sidebarAction(page, project(a), "置底");
    await waitFirst("folder", b);
    assert.deepEqual(await ids(recent), oldRecent);
    await page.reload();
    await waitFirst("folder", b);
    await waitFirst("file", three);
    await project(b).dragTo(project(a));
    await waitFirst("folder", a);
    assert.deepEqual(await ids(folders), [a, b]);
    await project(b).click();
    const other = before.sessions.find(s => s.workspace === b).id;
    await rows.first().dragTo(project(other));
    const bad = await ctx.request.post(url + "/api/desk", {
      headers: { origin: url },
      data: { action: "reorder-session", path: a, session: three, target: other, move: "after" },
    });
    assert.equal(bad.status(), 400);
    const next = await read();
    assert.deepEqual(Object.keys(next.workspaceSessionOrder), [a]);
    assert.deepEqual(next.workspaceSessionOrder[a].slice(0, 3), [three, one, two]);
    assert.deepEqual(next.sessions, before.sessions);
    await sidebarAction(page, project(a), "恢复按时间排序");
    await waitFirst("file", one);
    assert.deepEqual(await ids(recent), oldRecent);
  } finally { await ctx.close(); }
});

test("项目归档开关隐藏项目、最近和当前会话，重开恢复原位置和聊天记录", async () => {
  const ctx = await browser.newContext({ locale: "zh-CN", reducedMotion: "reduce" });
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(5500);
    const read = async () => (await ctx.request.get(url + "/api/desk")).json();
    const before = await read();
    const path = before.workspaces[0];
    const session = before.sessions.find(s => s.workspace === path && !s.archived);
    await page.goto(url);
    const project = page.locator(`.projectList [data-resource-id="${path}"]`);
    const row = page.locator(`[data-resource-id="${session.id}"]`);
    const recent = page.locator(".recentList [role=treeitem]");
    const recentIds = () => recent.evaluateAll(rows => rows.map(el => el.dataset.resourceId));
    await sidebarAction(page, recent.nth(1), "置顶");
    const oldOrder = await recentIds();
    await row.first().click();
    await page.waitForFunction(id => location.hash === "#" + id, session.id);
    await sidebarAction(page, project, "归档项目");
    await project.waitFor({ state: "detached" });
    await page.waitForFunction(() => !location.hash && !sessionStorage.getItem("workspace"));
    assert.equal(await row.count(), 0);
    await page.reload();
    await page.locator(".projectList [data-kind=folder]").first().waitFor();
    assert.equal(await project.count(), 0);
    assert.equal(await row.count(), 0);
    const [first, second] = await recentIds();
    await sidebarAction(page, recent.nth(1), "上移");
    await openWorkbench(page, "项目管理");
    const section = page.locator(".projectSettings");
    const switches = section.getByRole("switch");
    await switches.first().waitFor();
    assert.equal(await switches.count(), before.workspaces.length);
    await section.getByRole("searchbox").fill(path);
    assert.equal(await switches.count(), 1);
    assert.equal(await switches.isChecked(), false);
    await switches.click();
    await section.locator('[role=switch][aria-checked=true]').waitFor();
    await switches.click();
    await section.locator('[role=switch][aria-checked=false]').waitFor();
    await switches.click();
    await section.locator('[role=switch][aria-checked=true]').waitFor();
    await page.keyboard.press("Escape");
    await project.waitFor();
    await page.locator(`.recentList [data-resource-id="${session.id}"]`).waitFor();
    assert.deepEqual(await recentIds(), oldOrder.map(id => id === first ? second : id === second ? first : id));
    const after = await read();
    assert.deepEqual(after.workspaces, before.workspaces);
    assert.deepEqual(after.sessions, before.sessions);
    assert.deepEqual(after.jobs, before.jobs);
    assert.deepEqual(after.archivedWorkspaces, []);
  } finally { await ctx.close(); }
});

test("项目菜单可新建与删除，删除项目保留已有聊天", async () => {
  const ctx = await browser.newContext();
  try {
    const page = await ctx.newPage(); await page.goto(url);
    const before = await (await ctx.request.get(url + "/api/desk")).json();
    const path = before.workspaces[0];
    const group = page.locator(".projectList [data-kind=folder]").first();
    await group.hover();
    assert.equal((await group.boundingBox()).height, 36);
    await group.getByRole("button", { name: /的项目菜单$/ }).click();
    const menu = page.getByRole("dialog");
    await menu.getByRole("button", { name: "新建会话" }).waitFor();
    assert.equal(await menu.evaluate(el => getComputedStyle(el).width), "160px");
    assert.deepEqual(await menu.getByRole("button").allTextContents(), ["置顶", "上移", "下移", "置底", "新建会话", "归档项目", "删除"]);
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "hidden" });
    await group.getByRole("button", { name: /的项目菜单$/ }).click();
    await page.getByRole("dialog").getByRole("button", { name: "删除", exact: true }).click();
    await page.waitForFunction((removed) => !Array.from(document.querySelectorAll(".projectList [data-kind=folder]")).some(button => button.title === removed), path);
    const after = await (await ctx.request.get(url + "/api/desk")).json();
    assert.equal(after.workspaces.includes(path), false);
    assert.deepEqual(after.sessions.map(s => s.id), before.sessions.map(s => s.id));
  } finally { await ctx.close(); }
});

test("刷新和重新打开长会话定位末尾，手动上翻不被内容变化拉回", async () => {
  const db = new DatabaseSync(join(root, "workspace.sqlite"));
  const state = JSON.parse(JSON.stringify(readStoredDesk(db)));
  const session = state.sessions[0];
  const messages = session.messages;
  session.workspace = root;
  state.workspaces.push(root);
  session.messages = Array.from({ length: 50 }, (_, index) => ({
    ...messages[index % messages.length], id: "scroll-" + index,
    text: ("这是用于验证长会话定位的正文。\n\n").repeat(8),
  }));
  db.prepare("UPDATE desks SET body=? WHERE id='personal'").run(JSON.stringify(state)); db.close();
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  try {
    await page.goto(url + "/#" + session.id);
    const atBottom = () => page.waitForFunction(() => {
      const el = document.querySelector(".messages");
      return el && el.scrollHeight > el.clientHeight && el.scrollHeight - el.clientHeight - el.scrollTop < 3;
    });
    await atBottom(); await page.reload(); await atBottom();
    await page.locator(".messages").evaluate(el => { el.scrollTop = 0; });
    await page.waitForFunction(() => document.querySelector(".messages")?.scrollTop === 0);
    await page.locator(".messages [data-slot=message]").last().evaluate(el => { el.style.paddingBottom = "180px"; });
    await page.waitForTimeout(100);
    assert.equal(await page.locator(".messages").evaluate(el => el.scrollTop), 0);
    await page.getByRole("button", { name: "新建会话", exact: true }).click();
    await page.getByRole("treeitem", { name: session.title, exact: true }).first().click();
    await atBottom();
    for (const index of [30, 10]) {
      await page.locator(".messages").evaluate(el => { el.scrollTop = 0; });
      const anchor = page.locator(`[data-message-id="scroll-${index}"]`);
      const top = (await anchor.boundingBox()).y;
      await page.getByRole("button", { name: "加载更早消息", exact: true }).click();
      await page.locator(`[data-message-id="scroll-${Math.max(0, index - 20)}"]`).waitFor();
      await page.waitForFunction(({ index, top }) => {
        const row = document.querySelector(`[data-message-id="scroll-${index}"]`);
        return row && Math.abs(row.getBoundingClientRect().top - top) <= 1;
      }, { index, top }, { timeout: 3000 });
    }
    const input = page.getByRole("textbox", { name: "消息", exact: true });
    await input.fill("从历史位置发送新消息");
    await input.press("Enter");
    await page.locator(".bubble").getByText("从历史位置发送新消息", { exact: true }).waitFor();
    await atBottom();
    await page.locator(".assistantMessage").last().getByText(/^测试回复/).first().waitFor();
    await atBottom();
  } finally { await page.close(); }
});

for (const mobile of [false, true]) test(`个人助手从历史位置${mobile ? "触屏点击" : "按 Enter "}发送时立即回到底部，回复期间继续跟随`, async () => {
  const id = "personal-assistant";
  const messages = Array.from({ length: 34 }, (_, i) => ({
    id: `personal-history-${i}`,
    role: i % 2 ? "assistant" : "user",
    origin: i % 4 < 2 ? "Telegram" : "web",
    createdAt: 1700000000000 + i * 60000,
    text: i % 2 ? `第 ${i} 条回复\n\n` + "这是一段较长的历史回复。\n\n".repeat(8) : `第 ${i} 条提问`,
  }));
  const db = new DatabaseSync(join(root, "workspace.sqlite"));
  try {
    const session = { id, title: "个人助手", workspace: join(root, id), messages };
    db.prepare("UPDATE desks SET body=? WHERE id='personal'").run(JSON.stringify({ ...review, sessions: [session] }));
  } finally { db.close(); }
  const page = await browser.newPage({
    viewport: mobile ? { width: 390, height: 844 } : { width: 1280, height: 720 },
    hasTouch: mobile,
    isMobile: mobile,
  });
  try {
    await page.goto(url);
    if (mobile) await page.getByRole("button", { name: "打开侧边栏", exact: true }).last().tap();
    await page.getByRole("button", { name: "个人助手", exact: true }).click();
    const viewport = page.getByRole("region", { name: "对话记录" });
    const atBottom = () => page.waitForFunction(() => {
      const el = document.querySelector(".messages");
      return el && el.scrollHeight > el.clientHeight && el.scrollHeight - el.clientHeight - el.scrollTop <= 2;
    }, undefined, { timeout: 3000 });
    await atBottom();
    const historyLength = await page.evaluate(() => history.length);
    for (const [role, name] of [["user", "用户"], ["assistant", "助手"]]) {
      const row = viewport.locator(`[data-from="${role}"]`).last();
      await row.locator("[data-slot=message-avatar]").waitFor();
      await row.locator("[data-slot=message-header]").getByText(name, { exact: true }).waitFor();
      assert.ok(await row.locator("[data-slot=message-header] time").getAttribute("datetime"));
    }
    await viewport.evaluate(el => { el.scrollTop = 300; });
    await page.getByRole("button", { name: "回到最新消息" }).waitFor();
    const input = page.getByRole("textbox", { name: "消息", exact: true });
    await input.fill("活动记录测试");
    const allowSend = Promise.withResolvers();
    const allowReceipt = Promise.withResolvers();
    await page.route(/\/api\/desk\?/, async route => {
      if (route.request().method() !== "POST" || route.request().postDataJSON().action !== "message")
        return route.continue();
      await allowSend.promise;
      const response = await route.fetch();
      await allowReceipt.promise;
      await route.fulfill({ response });
    });
    const sendButton = page.getByRole("button", { name: "发送消息", exact: true });
    if (mobile) await sendButton.tap();
    else await input.press("Enter");
    await atBottom();
    await viewport.locator(".userMessage").getByText("活动记录测试", { exact: true }).waitFor();
    assert.equal(await input.inputValue(), "");
    allowSend.resolve();
    await page.locator(".bubble").getByText("活动记录测试", { exact: true }).waitFor();
    await page.getByText("我会先检查项目，再运行构建。", { exact: true }).first().waitFor();
    await atBottom();
    await page.locator(".assistantMessage").last().getByText(/^测试回复/).first().waitFor();
    await atBottom();
    // A scroll queued at the old bottom may arrive before the resize observer sees new content.
    await viewport.evaluate(el => {
      el.querySelector('[role="log"]').lastElementChild.style.paddingBottom = "120px";
      el.dispatchEvent(new Event("scroll"));
    });
    await atBottom();
    await viewport.evaluate(el => el.querySelector('[role="log"]').lastElementChild.style.removeProperty("padding-bottom"));
    await atBottom();
    const previousHeight = await viewport.evaluate(el => el.clientHeight);
    await input.fill("第一行\n第二行\n第三行\n第四行");
    await page.waitForFunction(previous => document.querySelector(".messages").clientHeight < previous, previousHeight);
    await atBottom();
    await viewport.evaluate(el => { el.scrollTop = 300; });
    await page.getByRole("button", { name: "回到最新消息" }).waitFor();
    allowReceipt.resolve();
    await sendButton.click({ trial: true });
    assert.equal(await viewport.evaluate(el => el.scrollTop), 300, "迟到的发送回执保留手动上翻的位置");
    assert.equal(await page.evaluate(() => history.length), historyLength, "同一次发送只更新当前会话");
  } finally { await page.close(); }
});

test("标题栏统计打开完整洞察，按模型计价、筛选与返回保留草稿", async () => {
  const db = new DatabaseSync(join(root, "workspace.sqlite"));
  const state = JSON.parse(JSON.stringify(readStoredDesk(db)));
  const session = state.sessions[0];
  session.model = "test-default";
  session.tokenUsage = {
    total: { inputTokens: 12000, outputTokens: 3000, cachedInputTokens: 6000, reasoningOutputTokens: 500, totalTokens: 15000 },
    last: { inputTokens: 1200, outputTokens: 300, cachedInputTokens: 600, reasoningOutputTokens: 50, totalTokens: 1500 },
    modelContextWindow: 10000,
  };
  session.messages[1].tokenUsage = session.tokenUsage.last;
  session.messages[1].finishedAt = Date.now();
  session.messages[1].startedAt = session.messages[1].finishedAt - 10000;
  session.messages[1].activity = [{ id: "command", kind: "tool", label: "exec_command", command: "npm run build", status: "complete", durationMs: 2000 }];
  db.prepare("UPDATE desks SET body=? WHERE id='personal'").run(JSON.stringify(state)); db.close();
  const page = await browser.newPage({ viewport: { width: 1912, height: 1100 } });
  try {
    await page.goto(url + "/#" + session.id);
    const input = page.getByRole("textbox", { name: "消息", exact: true });
    await input.fill("保留未发出的草稿");
    await page.locator('input[type="file"]').setInputFiles({ name: "草稿附件.txt", mimeType: "text/plain", buffer: Buffer.from("保留附件") });
    await page.getByRole("button", { name: "移除 草稿附件.txt", exact: true }).waitFor();
    const requests = [];
    page.on("request", request => { if (request.url().includes("/api/sessions/")) requests.push(request.url()); });
    await page.getByRole("button", { name: "查看上下文与用量", exact: true }).click();
    const insights = page.getByRole("article", { name: "上下文洞察", exact: true });
    await insights.getByText("Token 统计", { exact: true }).waitFor();
    const stats = await (await page.request.get(url + "/api/insights")).json();
    const actual = stats.sessions.find(item => item.id === session.id);
    assert.equal(actual.usage.totalTokens, 15000);
    assert.equal(actual.undatedTokens, 13500);
    assert.equal(actual.tools.exec_command, 1);
    assert.equal(actual.commands.npm, 1);
    assert.equal(actual.seconds, 10);
    assert.equal(actual.toolSeconds, 2);
    assert.equal(actual.days.find(day => day.tokens === 1500)?.tokens, 1500);
    assert.equal(actual.messages, undefined);
    assert.equal(requests.length, 0);
    await insights.getByRole("checkbox", { name: "包含示例数据" }).uncheck();
    await insights.getByRole("button", { name: "统计设置", exact: true }).click();
    const settings = page.getByRole("dialog", { name: "统计设置", exact: true });
    await settings.getByRole("spinbutton", { name: "codex:test-default 非缓存输入", exact: true }).fill("2");
    await settings.getByRole("spinbutton", { name: "codex:test-default 缓存输入", exact: true }).fill("1");
    await settings.getByRole("spinbutton", { name: "codex:test-default 输出", exact: true }).fill("4");
    await settings.getByRole("button", { name: "关闭", exact: true }).click();
    await insights.getByRole("button", { name: new RegExp(session.title) }).click();
    const detail = page.getByRole("dialog", { name: session.title, exact: true });
    assert.equal(await detail.getByRole("meter").getAttribute("aria-valuenow"), "15");
    await detail.getByText("$0.0300", { exact: true }).waitFor();
    await detail.getByRole("button", { name: "关闭", exact: true }).click();
    await insights.evaluate(el => { el.scrollTop = 0; });
    const visualDir = process.env.VISUAL_OUTPUT || join(homedir(), ".local/state/yoyodesk/visual");
    await page.screenshot({ path: join(visualDir, "完整上下文洞察-桌面.png"), fullPage: true });
    await page.setViewportSize({ width: 390, height: 844 });
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await insights.evaluate(el => { el.scrollTop = 0; });
    await page.screenshot({ path: join(visualDir, "完整上下文洞察-手机.png") });
    await insights.getByRole("button", { name: "返回会话", exact: true }).click();
    assert.equal(await input.inputValue(), "保留未发出的草稿");
    await page.getByRole("button", { name: "移除 草稿附件.txt", exact: true }).waitFor();
    const header = page.locator(".threadHead");
    const statsGroup = header.getByRole("group", { name: "会话统计" });
    const quota = statsGroup.getByRole("button", { name: "Codex 周额度剩余 61%" });
    const turns = statsGroup.locator("summary");
    const amount = statsGroup.getByRole("button", { name: "查看上下文与用量" });
    const gauge = statsGroup.getByRole("button", { name: "上下文已用 15%" });
    const speed = statsGroup.getByRole("button", { name: "本轮平均输出速度 30 tok/s", exact: true });
    for (const width of [1366, 320]) {
      await page.setViewportSize({ width, height: 844 });
      await speed.click();
      const formula = page.getByRole("dialog", { name: "本轮平均输出速度 30 tok/s" });
      await formula.getByText("300 个输出 token ÷ 10 秒", { exact: true }).waitFor();
      const speedBox = await speed.boundingBox();
      const formulaBox = await formula.boundingBox();
      assert.ok([speedBox, formulaBox].every(box => box.x >= 0 && box.x + box.width <= width));
      await page.keyboard.press("Escape");
      await formula.waitFor({ state: "hidden" });
      await quota.click();
      const limits = page.getByRole("dialog", { name: "Codex 周额度剩余 61%" });
      await limits.getByText("5 小时额度剩余 0%").waitFor();
      await limits.getByText("周额度剩余 61%").waitFor();
      assert.equal(await limits.getByText(/重置/).count(), 2);
      const limitsBox = await limits.boundingBox();
      assert.ok(limitsBox.x >= 0 && limitsBox.x + limitsBox.width <= width);
      await page.keyboard.press("Escape");
      await limits.waitFor({ state: "hidden" });
      const [turnsBox, amountBox, gaugeBox, viewBox, menuBox, titleBox] = await Promise.all([
        turns, amount, gauge, header.getByRole("button", { name: "会话视图" }),
        header.getByRole("button", { name: "会话操作" }), header.locator('[data-slot="chat-title"]'),
      ].map(locator => locator.boundingBox()));
      assert.ok(turnsBox.x + turnsBox.width <= amountBox.x && amountBox.x + amountBox.width <= gaugeBox.x, JSON.stringify({width, turnsBox, amountBox, gaugeBox, viewBox}));
      assert.ok(titleBox.width > 0 && viewBox.x + viewBox.width <= menuBox.x);
      if (width === 1366) {
        assert.ok(titleBox.x + titleBox.width <= turnsBox.x && gaugeBox.x + gaugeBox.width <= viewBox.x);
      } else {
        assert.ok(turnsBox.y >= viewBox.y + viewBox.height && gaugeBox.x + gaugeBox.width <= width);
      }
      await turns.click();
      const popup = await statsGroup.locator("details p").boundingBox();
      assert.ok(popup.y >= turnsBox.y + turnsBox.height && popup.x >= 0 && popup.x + popup.width <= width);
      await turns.click();
    }
    await gauge.click();
    await insights.getByText("Token 统计", { exact: true }).waitFor();
  } finally { await page.close(); }
});

test("新聊天在额度接口不可用时显示未知值，恢复后展示满额", async () => {
  const page = await browser.newPage();
  try {
    await page.route("**/api/codex/quota", route => route.fulfill({ status: 503 }));
    await page.goto(url);
    const unknown = page.getByRole("button", { name: "Codex 额度暂不可用" });
    await unknown.waitFor();
    assert.equal(await unknown.innerText(), "—");
    await page.route("**/api/codex/quota", route => route.fulfill({
      json: { windows: [{ remainingPercent: 100, durationMinutes: 300, resetsAt: null }] },
    }));
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    const full = page.getByRole("button", { name: "Codex 5 小时额度剩余 100%" });
    await full.waitFor();
    assert.equal(await full.innerText(), "100%");
  } finally { await page.close(); }
});

for (const agent of ["codex", "pi"]) test(`${agent} 实际用量事件存入每轮记录并进入每日洞察`, async () => {
  const post = async (data) => {
    const response = await fetch(url + "/api/desk", { method: "POST", headers: { "Content-Type": "application/json", Origin: url }, body: JSON.stringify(data) });
    assert.equal(response.status, 200);
    return response.json();
  };
  const workspace = join(root, "daily-" + agent);
  await post({ action: "workspace", path: workspace, name: "每日统计" });
  const submitted = await post({ action: "message", workspace, text: "检查每日用量", attachments: [], agent, permission: "完全权限", model: "" });
  const id = submitted.sessions[0].id;
  let session;
  for (let attempt = 0; attempt < 100; attempt++) {
    session = (await (await fetch(url + "/api/desk")).json()).sessions.find(session => session.id === id);
    if (!session.running) break;
    await new Promise(resolve => setTimeout(resolve, 20));
  }
  assert.equal(session.running, false);
  assert.ok(session.messages.at(-1).tokenUsage.totalTokens > 0);
  const insight = (await (await fetch(url + "/api/insights")).json()).sessions.find(session => session.id === id);
  assert.equal(insight.undatedTokens, 0);
  assert.equal(insight.days.reduce((total, day) => total + day.tokens, 0), session.tokenUsage.total.totalTokens);
});


test("Codex JSONL 保留 Unicode 分隔符；正文不决定执行状态", async () => {
  const ctx = await browser.newContext();
  try {
    const desk = await (await ctx.request.get(url + "/api/desk")).json();
    for (const [prompt, expected] of [
      ["协议边界测试", "中文\u2028段落\u2029结束"],
      ["停止文本测试", "这是引用文本：已停止生成。"],
    ]) {
      const response = await ctx.request.post(url + "/api/desk", { headers: { Origin: url }, data: {
        action: "message", workspace: desk.workspaces[0], text: prompt,
        attachments: [], agent: "codex", permission: "完全权限", model: "",
      } });
      assert.equal(response.status(), 200);
      const created = (await response.json()).sessions.find(s => s.title === prompt);
      let reply;
      for (let i = 0; i < 100; i++) {
        const current = await (await ctx.request.get(url + "/api/desk")).json();
        const session = current.sessions.find(s => s.id === created.id);
        if (!session.running && session.messages.at(-1)?.runStatus) {
          reply = session.messages.at(-1); break;
        }
        await new Promise(resolve => setTimeout(resolve, 50));
      }
      assert.equal(reply?.text, expected);
      assert.equal(reply?.runStatus, "complete");
    }
  } finally { await ctx.close(); }
});


test("消息文件链接右侧抽屉阅读，文档相对导航、错误和手机关闭保留草稿", async () => {
  const fixture = structuredClone(review);
  fixture.sessions[0].running = false;
  fixture.sessions[0].messages[1] = {
    id: "document-links", role: "assistant", text:
      `[接手入口](${resolve("AGENTS.md")}) · [项目说明](${resolve("README.md")}) · [代码位置](${resolve("server/codex.ts")}:119) · [缺失文件](${join(root, "missing.md")}) · [官网](https://www.assistant-ui.com/)`,
  };
  const db = new DatabaseSync(join(root, "workspace.sqlite"));
  try { db.prepare("UPDATE desks SET body=? WHERE id='personal'").run(JSON.stringify(fixture)); }
  finally { db.close(); }
  const ctx = await browser.newContext({ viewport: { width: 1400, height: 900 } });
  try {
    const page = await ctx.newPage();
    await page.goto(url + "/#review");
    const input = page.getByRole("textbox", { name: "消息", exact: true });
    await input.fill("保留我的草稿");
    const originalUrl = page.url();
    await page.getByRole("link", { name: "接手入口", exact: true }).click();
    let drawer = page.getByRole("dialog");
    await drawer.getByRole("heading", { name: "YoyoDesk 项目开发守则", exact: false }).waitFor();
    await drawer.evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished)));
    let bounds = await drawer.boundingBox();
    assert.ok(bounds.x > 500 && Math.abs(bounds.x + bounds.width - 1400) < 2);
    await page.keyboard.press("Escape");
    await drawer.waitFor({ state: "hidden" });
    await page.getByRole("link", { name: "项目说明", exact: true }).click();
    await drawer.getByRole("link", { name: "架构与代码地图", exact: true }).click();
    await drawer.getByRole("heading", { name: "架构与代码地图", exact: true }).waitFor();
    assert.equal(await page.getByRole("dialog").count(), 1);
    await drawer.getByRole("button", { name: "返回上一份文档" }).click();
    await drawer.getByRole("heading", { name: "YoyoDesk", exact: true }).waitFor();
    await drawer.getByRole("button", { name: "关闭文件预览" }).click();
    await page.getByRole("link", { name: "代码位置", exact: true }).click();
    await drawer.getByText(/第 119 行/).waitFor();
    await drawer.locator(".chatCodeBlock").waitFor();
    await page.keyboard.press("Escape");
    await page.getByRole("link", { name: "缺失文件", exact: true }).click();
    await drawer.getByRole("alert").waitFor();
    await page.keyboard.press("Escape");
    assert.equal(page.url(), originalUrl);
    assert.equal(await input.inputValue(), "保留我的草稿");
    const site = "https://www.assistant-ui.com/";
    await ctx.route(site, route => route.fulfill({ contentType: "text/html", body: "<title>官网</title>" }));
    const [tab] = await Promise.all([
      page.waitForEvent("popup"),
      page.getByRole("link", { name: "官网", exact: true }).click(),
    ]);
    await tab.waitForURL(site);
    assert.equal(await tab.evaluate(() => window.opener === null), true);
    await tab.close();
    assert.equal(page.url(), originalUrl);
    assert.equal(await input.inputValue(), "保留我的草稿");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("link", { name: "接手入口", exact: true }).click();
    await drawer.getByRole("heading", { name: "YoyoDesk 项目开发守则", exact: false }).waitFor();
    await drawer.evaluate(element => Promise.all(element.getAnimations().map(animation => animation.finished)));
    bounds = await drawer.boundingBox();
    assert.ok(Math.abs(bounds.x) < 2 && bounds.width <= 390);
    await drawer.getByRole("button", { name: "关闭文件预览" }).click();
    assert.equal(await input.inputValue(), "保留我的草稿");
  } finally { await ctx.close(); }
});

test("历史选择题、原生提问和工作记录按时间落在各次补充之前，刷新后仍可核对输出", async () => {
  const db = new DatabaseSync(join(root, "workspace.sqlite"));
  const sid = "steer-timeline";
  try {
    const desk = readStoredDesk(db);
    const messages = [
      { id: "start", role: "user", text: "准备演示" },
      { id: "first", role: "user", steered: true, createdAt: 20, text: "使用样例甲" },
      { id: "second", role: "user", steered: true, createdAt: 40, text: "补充样例乙" },
      { id: "run", role: "assistant", createdAt: 40, startedAt: 1, finishedAt: 55,
        runStatus: "complete", text: "演示结束。",
        activity: [
          { id: "q", kind: "question", label: "选择样例", observedAt: 10, questions: [{ id: "choice", question: "使用哪个样例？" }] },
          { id: "check", label: "运行测试", kind: "tool", command: "npm test", status: "complete", observedAt: 25, output: "样例通过" },
        ],
        questionReplies: { q: { answers: { choice: "甲" } } },
        requests: [
          { id: "check-first", kind: "question", title: "演示确认", status: "answered", observedAt: 15, questions: [{ id: "ok", question: "确认采用该样例吗？" }], answers: { ok: "确认" } },
          { id: "native", kind: "question", title: "确认范围", status: "answered", observedAt: 30, questions: [{ id: "scope", question: "还要补充范围吗？" }], answers: { scope: "需要" } },
          { id: "later", kind: "question", title: "结束确认", status: "answered", observedAt: 48, questions: [{ id: "end", question: "可以结束吗？" }], answers: { end: "可以" } },
        ] },
    ];
    desk.sessions.unshift({ id: sid, workspace: desk.workspaces[0], title: "分段回放", messages });
    db.prepare("UPDATE desks SET body=? WHERE id='personal'").run(JSON.stringify(desk));
  } finally { db.close(); }
  const page = await browser.newPage();
  try {
    await page.goto(url + "/#" + sid);
    for (const reload of [false, true]) {
      if (reload) await page.reload();
      const transcript = page.getByRole("region", { name: "对话记录" });
      await transcript.getByText("演示结束。", { exact: true }).waitFor();
      const order = await transcript.locator(".agentRequest, .userMessage .bubble").allTextContents();
      assert.equal(order.length, 7);
      for (const [i, value] of ["准备演示", "使用哪个样例？", "确认采用该样例吗？", "使用样例甲", "还要补充范围吗？", "补充样例乙", "可以结束吗？"].entries())
        assert.ok(order[i].includes(value), value);
      const beforeSecond = transcript.getByLabel("补充前的工作记录").filter({ hasText: "还要补充范围吗？" });
      await beforeSecond.getByRole("button", { name: /补充前的工作步骤/ }).click();
      await beforeSecond.getByRole("button", { name: "运行测试", exact: true }).click();
      await beforeSecond.getByText("样例通过", { exact: true }).waitFor();
    }
  } finally { await page.close(); }
});

for (const live of [true, false]) test("Codex 异步选项在" + (live ? "运行中补充" : "结束后续聊") + "并保存回执", async () => {
  const ctx = await browser.newContext();
  try {
    const page = await ctx.newPage();
    const state = await (await ctx.request.get(url + "/api/desk")).json();
    const response = await ctx.request.post(url + "/api/desk", { headers: { Origin: url }, data: {
      action: "message", workspace: state.workspaces[0], text: live ? "异步提问进行中" : "异步提问已结束",
      attachments: [], agent: "codex", permission: "仅可查看", model: "",
    } });
    const session = (await response.json()).sessions[0];
    await page.goto(url + "/#" + session.id);
    const choice = page.getByRole("radio", { name: "先定规范", exact: true });
    await choice.waitFor();
    await page.reload();
    await choice.click();
    await page.getByRole("button", { name: "提交回答" }).click();
    await page.locator('.agentRequest [data-state="answered"]').getByText("已回答 · 先定规范", { exact: true }).waitFor();
    await page.locator(".assistantMessage .markdown").filter({ hasText: live ? "本轮补充" : "测试回复" }).waitFor();
    await page.reload();
    assert.equal(await choice.count(), 0);
    const saved = await (await ctx.request.get(url + "/api/sessions/" + session.id + "?view=full")).json();
    const reply = saved.messages.find(m => m.questionReplies);
    assert.equal(saved.messages.filter(m => m.role === "user" && m.text.includes("先定规范")).length, 1);
    assert.doesNotMatch(reply.text, /半截回答/);
    if (live) {
      await page.locator('[data-slot="saved-commentary"]').getByText("已有的规范已整理。", { exact: true }).waitFor();
      assert.ok(saved.messages.every(message => !message.text.includes("半截回答")));
      const cardBeforeInput = await page.locator(".agentRequest").evaluate(card => {
        const input = document.querySelector(".userMessage:has(.muted) .bubble");
        return input && !!(card.compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING);
      });
      assert.equal(cardBeforeInput, true);
    }
    assert.equal(await page.locator(".assistantMessage .markdown").filter({ hasText: "下一步怎么做？\n-" }).count(), 0);
    const duplicate = await ctx.request.post(url + "/api/desk", { headers: { Origin: url }, data: {
      session: session.id, action: "answer-question", message: reply.id, request: "async-question", answers: { 0: "迁移界面" },
    } });
    assert.equal(duplicate.status(), 409);
  } finally { await ctx.close(); }
});

for (const agent of ["codex", "pi"]) test(`${agent} 原生提问刷新可恢复，回答回传并继续，审批允许和拒绝有效`, async () => {
  const ctx = await browser.newContext();
  try {
    const page = await ctx.newPage();
    const state = await (await ctx.request.get(url + "/api/desk")).json();
    for (const approved of [null, true, false]) {
      const response = await ctx.request.post(url + "/api/desk", { headers: { Origin: url }, data: {
        action: "message", workspace: state.workspaces[0], text: approved === null ? "原生提问测试" : "原生审批测试",
        attachments: [], agent, permission: "仅可查看", model: "",
      } });
      assert.equal(response.status(), 200);
      const session = (await response.json()).sessions[0];
      await page.goto(url + "/#" + session.id);
      const request = page.locator(".agentRequest");
      await request.waitFor();
      await page.reload();
      await request.waitFor();
      if (approved === null) {
        if (agent === "codex") {
          const title = request.getByRole("heading").getByText(/^选择数据库/).filter({ visible: true });
          for (const width of [320, 1280]) {
            await page.setViewportSize({ width, height: 800 });
            const readable = await title.evaluate(label => {
              const range = document.createRange();
              range.selectNodeContents(label);
              const lines = [...range.getClientRects()].filter(rect => rect.width > 0);
              const box = label.closest("h3").getBoundingClientRect();
              return lines.length > 1 && lines.every(line =>
                line.left >= box.left - 1 && line.right <= box.right + 1 &&
                line.top >= box.top - 1 && line.bottom <= box.bottom + 1);
            });
            assert.ok(readable, width + "px 下应能读完长问题和连续英文");
          }
        }
        await request.getByRole("radio", { name: /SQLite/ }).click();
        if (agent === "codex") {
          await request.getByRole("textbox", { name: "输入项目名称" }).waitFor();
          await request.getByRole("button", { name: "上一题" }).click();
          await request.getByRole("button", { name: "下一题" }).click();
          await request.getByRole("textbox", { name: "输入项目名称" }).fill("YoyoDesk\n工作台");
        }
        await request.getByRole("button", { name: "提交回答" }).click();
      } else {
        if (agent === "codex") {
          const details = request.getByRole("button", { name: "查看详情" });
          assert.equal(await details.getAttribute("aria-expanded"), "true");
          await request.getByText("需要本次操作授权", { exact: true }).waitFor();
          await request.locator("dd pre").filter({hasText: "npm run build"}).waitFor();
          await request.locator("dd").filter({hasText: "/workspace/checkout"}).waitFor();
        }
        await request.getByRole("button", { name: approved ? "允许本次" : "拒绝", exact: true }).click();
      }
      await page.locator(".assistantMessage .markdown").filter({ hasText: agent === "codex" ? "收到原生回答" : "收到 Pi 回答" }).waitFor();
      const current = await (await ctx.request.get(url + "/api/sessions/" + session.id + "?view=full")).json();
      const reply = current.messages.at(-1);
      assert.equal(reply.runStatus, "complete");
      assert.equal(reply.requests[0].status, "answered");
      if (agent === "codex" && approved !== null) {
        await page.reload();
        await request.getByText(approved ? "已允许操作" : "已拒绝操作", { exact: true }).waitFor();
        const details = request.getByRole("button", { name: "查看详情" });
        await details.click();
        assert.equal(await details.getAttribute("aria-expanded"), "false");
        await details.click();
        await request.locator("dd pre").filter({hasText: "npm run build"}).waitFor();
      }
      if (approved === null) {
        assert.match(reply.text, /SQLite/);
        if (agent === "codex") assert.equal(reply.requests[0].answers.name, "YoyoDesk\n工作台");
      }
      else assert.ok(reply.text.includes(agent === "codex" ? (approved ? 'accept' : 'decline') : '"confirmed":' + approved));
      const stale = await ctx.request.post(url + "/api/desk", { headers: { Origin: url }, data: { action: "respond", session: session.id, message: reply.id, request: reply.requests[0].id, approved: true } });
      assert.equal(stale.status(), 409);
    }
  } finally { await ctx.close(); }
});

test("模型思考档位按原生能力切换，选择真正传给运行器，非法档位被拒绝", async () => {
  const ctx = await browser.newContext();
  try {
    const page = await ctx.newPage();
    await page.goto(url);
    await page.getByRole("button", { name: "配置思考强度" }).click();
    await page.getByRole("menu", { name: "配置思考强度" }).getByRole("menuitemradio", { name: "高", exact: true }).click();
    await page.keyboard.press("Escape");
    const desk = await (await ctx.request.get(url + "/api/desk")).json();
    for (const [agent, model, effort, label, levels] of [
      ["codex", "test-deep", "max", "最大", ["high", "max", "persistent"]],
      ["codex", "test-deep", "persistent", "持续", ["high", "max", "persistent"]],
      ["pi", "test/pi-fast", "low", "低", ["off", "low"]],
    ]) {
      const result = await (await ctx.request.get(url + "/api/model-capabilities?" + new URLSearchParams({ agent, model }))).json();
      assert.deepEqual(result.levels, levels);
      const response = await ctx.request.post(url + "/api/desk", { headers: { Origin: url }, data: {
        action: "message", workspace: desk.workspaces[0], text: "档位测试", attachments: [], agent, model, effort, permission: "完全权限",
      } });
      assert.equal(response.status(), 200);
      const session = (await response.json()).sessions[0];
      await page.goto(url + "/#" + session.id);
      await page.locator(".assistantMessage .markdown").filter({ hasText: "effort:" + effort }).waitFor();
      await page.reload();
      const effortButton = page.getByRole("button", { name: "配置思考强度" });
      await effortButton.getByText(label, { exact: true }).waitFor();
      if (effort === "persistent") {
        await effortButton.click();
        const option = page.getByRole("menuitemradio", { name: label, exact: true, checked: true });
        await option.waitFor();
        assert.match(await option.getAttribute("title"), /长任务|验证结果/);
        await page.keyboard.press("Escape");
      }
      const invalid = await ctx.request.post(url + "/api/desk", { headers: { Origin: url }, data: {
        action: "message", workspace: desk.workspaces[0], text: "非法档位", attachments: [], agent, model, effort: "invented", permission: "完全权限",
      } });
      assert.equal(invalid.status(), 400);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.getByRole("button", { name: "配置思考强度" }).click();
    const bounds = await page.getByRole("menu", { name: "配置思考强度" }).boundingBox();
    assert.ok(bounds.x >= 0 && bounds.x + bounds.width <= 391);
    await page.keyboard.press("Escape");
    const sendBounds = await page.getByRole("button", { name: "发送消息", exact: true }).boundingBox();
    assert.ok(sendBounds.x + sendBounds.width <= 390);
  } finally { await ctx.close(); }
});

for (const agent of ["codex", "pi"]) test(`${agent} Web 服务重启重新接管待回答任务，不重复运行且可停止`, async () => {
  const directory = await mkdtemp(join(tmpdir(), "yoyodesk-durable-"));
  const preload = join(directory, "hold-worker.mjs");
  const release = join(directory, "worker-ready");
  await writeFile(preload, `import { existsSync } from "node:fs";
    if (process.argv[1]?.endsWith("/turn-worker.ts")) {
      const until = Date.now() + 15000;
      while (!existsSync(${JSON.stringify(release)}) && Date.now() < until)
        await new Promise(resolve => setTimeout(resolve, 20));
    }`);
  let child, runId;
  async function start() {
    child = spawn(process.execPath, ["server/index.ts"], { env: { ...process.env, NODE_OPTIONS: "--import=" + preload, PORT: "0", HOST: "127.0.0.1", YOYODESK_RUN_LAUNCHER: "process", YOYODESK_DATA: directory, YOYODESK_CODEX: resolve("tests/fixtures/codex.mjs"), YOYODESK_PI: resolve("tests/fixtures/pi.mjs") }, stdio: ["ignore", "pipe", "inherit"] });
    const [data] = await once(child.stdout, "data"); return String(data).trim();
  }
  async function stop() { if (child?.exitCode === null) { const ended=once(child,"exit");child.kill();await ended; } }
  async function wait(address, predicate) {
    for(let i=0;i<150;i++) {
      const state=await(await fetch(address+'/api/desk')).json();
      const result=predicate(state);if(result)return result;
      await new Promise(r=>setTimeout(r,50));
    }
    throw Error('恢复状态等待超时');
  }
  try {
    let address=await start();
    const desk=await(await fetch(address+'/api/desk',{method:'POST',headers:{'Content-Type':'application/json',Origin:address},body:JSON.stringify({action:'workspace',path:directory,name:'恢复测试'})})).json();
    const response=await fetch(address+'/api/desk',{method:'POST',headers:{'Content-Type':'application/json',Origin:address},body:JSON.stringify({action:'message',workspace:desk.workspaces[0],text:'原生提问测试',attachments:[],agent,permission:'完全权限',model:''})});
    assert.equal(response.status,200);
    const session=(await response.json()).sessions[0];
    await stop();
    address = await start();
    await writeFile(release, "");
    const pending=await wait(address,s=>s.sessions.find(s=>s.id===session.id)?.messages.at(-1)?.requests?.find(r=>r.status==='pending'));
    const original=await(await fetch(address+'/api/sessions/'+session.id+'?view=full')).json();
    runId=original.messages.at(-1).runId;
    const {readRun}=await import('../../server/managed-run.ts');
    const pid=readRun(directory,runId).pid;
    await stop();address=await start();
    await wait(address,s=>s.sessions.find(s=>s.id===session.id)?.messages.at(-1)?.requests?.some(r=>r.id===pending.id&&r.status==='pending'));
    assert.equal(readRun(directory,runId).pid,pid);
    const answer = () => fetch(address+'/api/desk',{method:'POST',headers:{'Content-Type':'application/json',Origin:address},body:JSON.stringify({action:'respond',session:session.id,message:original.messages.at(-1).id,request:pending.id,answers:agent==='codex'?{database:'SQLite',name:'恢复测试'}:{value:'SQLite'}})});
    const receipts = await Promise.all([answer(), answer()]);
    assert.deepEqual(receipts.map(receipt => receipt.status).sort(), [200, 409]);
    const complete=await wait(address,s=>{const item=s.sessions.find(s=>s.id===session.id);return !item?.running&&item?.messages.at(-1)?.runStatus==='complete'&&item;});
    assert.equal(complete.messages.length,2);
    assert.match(complete.messages.at(-1).text,/SQLite/);
    const held = await fetch(address+'/api/desk',{method:'POST',headers:{'Content-Type':'application/json',Origin:address},body:JSON.stringify({action:'message',workspace:session.workspace,session:session.id,text:'等待停止测试',attachments:[],agent,permission:'完全权限',model:''})});
    assert.equal(held.status,200);
    await wait(address,s=>{const reply=s.sessions.find(s=>s.id===session.id)?.messages.at(-1);if(reply?.runId&&readRun(directory,reply.runId)?.pid){runId=reply.runId;return true;}});
    await stop();address=await start();
    const stopped=await fetch(address+'/api/desk',{method:'POST',headers:{'Content-Type':'application/json',Origin:address},body:JSON.stringify({action:'stop',session:session.id})});
    assert.equal(stopped.status,200);
    const cancelled=await wait(address,s=>{const item=s.sessions.find(s=>s.id===session.id);return item?.messages.at(-1)?.runStatus==='cancelled'&&item;});
    assert.equal(cancelled.messages.length,4);
  } finally {
    if(runId){const {controlRun}=await import('../../server/managed-run.ts');try{controlRun(directory,runId,{stop:true});}catch{}}
    await stop();await rm(directory,{recursive:true,force:true});
  }
});

test("插话后失败的轮次，重试发送原始任务", async () => {
  const db = new DatabaseSync(join(root, "workspace.sqlite"));
  let sessionId;
  try {
    const desk = readStoredDesk(db);
    const session = desk.sessions[0];
    sessionId = session.id;
    session.messages = [
      { id: "original", role: "user", text: "原始任务" },
      { id: "followup", role: "user", text: "补充说明", steered: true },
      { id: "failed", role: "assistant", text: "运行出错", runStatus: "error" },
    ];
    db.prepare("UPDATE desks SET body=? WHERE id='personal'").run(JSON.stringify(desk));
  } finally { db.close(); }
  const response = await fetch(url + "/api/desk", { method: "POST", headers: { Origin: url, "Content-Type": "application/json" },
    body: JSON.stringify({ action: "retry-turn", session: sessionId, message: "failed" }) });
  assert.equal(response.status, 200);
  for (let attempt = 0; attempt < 100; attempt++) {
    const session = await (await fetch(url + "/api/sessions/" + sessionId + "?view=full")).json();
    if (!session.running && session.messages.length === 5) {
      assert.equal(session.messages.at(-2).text, "原始任务");
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 50));
  }
  assert.fail("重试未完成");
});

for (const agent of ["codex", "pi"]) test(`${agent} 原生插话沿用同一轮；拒绝时保留下一轮队列`, async () => {
  const ctx=await browser.newContext();
  const state=()=>ctx.request.get(url+'/api/desk').then(r=>r.json());
  async function wait(predicate){for(let i=0;i<160;i++){const result=predicate(await state());if(result)return result;await new Promise(r=>setTimeout(r,50));}throw Error('等待插话超时');}
  const desk=await state();
  const post=data=>ctx.request.post(url+'/api/desk',{headers:{Origin:url},data:{workspace:desk.workspaces[0],attachments:[],agent,model:'',permission:'完全权限',...data}});
  try{
    for(const reject of [false,true]){
      const created=await post({action:'message',text:'等待停止测试'});assert.equal(created.status(),200);
      const id=(await created.json()).sessions[0].id;
      const original=await wait(s=>{const item=s.sessions.find(s=>s.id===id);return (item?.codexThread||item?.piSession)&&item;});
      const replyId=original.messages.at(-1).id,runId=original.messages.at(-1).runId;
      const response=await post({action:'message',session:id,immediate:true,text:reject?'不能插队':'先不要修改数据库'});
      assert.equal(response.status(),200);
      if(reject){
        const held=await wait(s=>{const item=s.sessions.find(s=>s.id===id);return item?.queue?.[0]?.steeringNote&&item;});
        assert.equal(held.running,true);assert.equal(held.messages.length,2);assert.equal(held.queue.length,1);
        await post({action:'stop',session:id});
        await wait(s=>s.sessions.find(s=>s.id===id)?.messages.at(-1)?.runStatus==='cancelled');
        await post({action:'queue-resume',session:id});
        const finished=await wait(s=>{const item=s.sessions.find(s=>s.id===id);return !item?.running&&!item?.queue?.length&&item?.messages.length===4&&item;});
        assert.equal(finished.messages.at(-1).runStatus,'complete');
      }else{
        const finished=await wait(s=>{const item=s.sessions.find(s=>s.id===id);return !item?.running&&item?.messages.some(m=>m.steered)&&item;});
        assert.equal(finished.messages.length,3);assert.equal(finished.messages.at(-1).id,replyId);
        assert.equal(finished.messages.at(-1).runId,runId);assert.equal(finished.messages.at(-1).runStatus,'complete');
        assert.match(finished.messages.at(-1).text,/本轮补充/);assert.equal(finished.queue.length,0);
        assert.ok(!finished.messages.some(m=>m.runStatus==='cancelled'));
      }
    }
  }finally{await ctx.close();}
});

for (const agent of ["codex", "pi"]) test(`${agent} 个人助手连续插队，分别保留每次提问前的临时回答`, async () => {
  const ctx = await browser.newContext();
  try {
    const post = data => ctx.request.post(url + "/api/desk", { headers: { Origin: url }, data });
    const desk = await (await post({ action: "open-personal" })).json();
    const session = desk.sessions.find(item => item.id === "personal-assistant");
    const first = "连续插队测试", second = "插队问题二", third = "插队问题三";
    const progress1 = "正在检查第一个问题。", progress2 = "正在检查第二个问题。", final = "三个问题的最终回答。";
    assert.ok((await post({ action: "message", session: session.id, workspace: session.workspace,
      text: first, attachments: [], agent, permission: "完全权限" })).ok());
    const page = await ctx.newPage();
    await page.goto(url + "/#" + session.id);
    const input = page.getByRole("textbox", { name: "消息", exact: true });
    const queue = page.getByRole("region", { name: "待发送的追加问题" });
    const transcript = page.getByRole("region", { name: "对话记录" });
    const rows = transcript.locator("[data-message-id]");
    const contents = () => rows.locator(".bubble, .markdown").allTextContents();
    await transcript.getByText(progress1, { exact: true }).first().waitFor();
    const run = await rows.last().getAttribute("data-message-id");

    await input.fill("不能插队");
    await input.press("Control+Shift+Enter");
    await queue.getByText(/CLI 当前无法接收/).waitFor();
    assert.deepEqual(await contents(), [first, progress1]);
    await queue.getByRole("button", { name: "取消这条追加问题" }).click();
    await input.fill(second);
    await input.press("Enter");
    await queue.getByText(second, { exact: true }).waitFor();
    assert.equal(await transcript.locator('[data-slot="saved-commentary"]').count(), 0);
    await queue.getByRole("listitem").filter({ hasText: second }).getByRole("button", { name: "补充到本轮" }).click();
    await queue.getByText("不能插队", { exact: true }).waitFor({ state: "detached" });
    for (const reload of [false, true]) {
      if (reload) await page.reload();
      await transcript.locator('[data-slot="live-commentary"]').getByText(progress2, { exact: true }).waitFor();
      assert.deepEqual(await contents(), [first, progress1, second, progress2]);
    }
    await input.fill(third);
    await input.press("Control+Shift+Enter");
    for (const reload of [false, true]) {
      if (reload) await page.reload();
      await transcript.locator(".markdown").getByText(final, { exact: true }).waitFor();
      assert.deepEqual(await contents(), [first, progress1, second, progress2, third, final]);
      assert.equal(await rows.last().getAttribute("data-message-id"), run);
      assert.equal(await transcript.locator('[data-slot="live-commentary"]').count(), 0);
    }
    const current = await (await ctx.request.get(url + "/api/sessions/" + session.id)).json();
    assert.equal(current.stepCount, 1);
    assert.equal(current.messages.at(-1).runId, run);
    assert.equal(current.messages.at(-1).runStatus, "complete");
    const times = current.messages.map(message => message.createdAt);
    assert.deepEqual(times, times.toSorted((a, b) => a - b));
    assert.ok(current.messages.at(-1).startedAt <= times[1]);
    const db = new DatabaseSync(join(root, "workspace.sqlite"), { readOnly: true });
    try {
      const saved = db.prepare("SELECT json_extract(body,'$.text') AS text FROM desk_messages WHERE session=? ORDER BY position").all(session.id);
      assert.deepEqual(saved.map(row => row.text), [first, progress1, second, progress2, third, final]);
    } finally { db.close(); }
  } finally { await ctx.close(); }
});

for (const agent of ["codex", "pi"]) test(`${agent} CLI 自动压缩显示开始与完成，刷新保留原生状态`, async () => {
  const ctx=await browser.newContext();
  try{
    const desk=await(await ctx.request.get(url+'/api/desk')).json();
    const response=await ctx.request.post(url+'/api/desk',{headers:{Origin:url},data:{action:'message',workspace:desk.workspaces[0],text:'自动压缩测试',attachments:[],agent,permission:'完全权限',model:''}});
    const id=(await response.json()).sessions[0].id;
    const page=await ctx.newPage();await page.goto(url+'/#'+id);
    await page.locator('.compactionStatus[data-status=running]').waitFor();
    await page.locator('.compactionStatus[data-status=complete]').waitFor();
    await page.locator('.assistantMessage .markdown').filter({hasText:'压缩后继续回答'}).waitFor();
    await page.reload();await page.locator('.compactionStatus[data-status=complete]').waitFor();
    assert.equal(await page.getByRole('button',{name:/手动压缩/}).count(),0);
  }finally{await ctx.close();}
});

for (const agent of ["codex", "pi"]) test(`${agent} 技能和 MCP 使用 CLI 原生清单与配置，开关增删刷新有效`, async () => {
  const ctx=await browser.newContext();
  try{
    const page=await ctx.newPage();await page.goto(url);
    await page.getByRole('button',{name:'设置',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'设置',exact:true});
    await dialog.getByRole('button',{name:'Agent 设置',exact:true}).click();
    const panel=dialog.getByRole('region',{name:'CLI 技能和 MCP 管理'});
    await panel.getByRole('button',{name:agent==='pi'?'Pi':'Codex',exact:true}).click();
    const name=agent==='pi'?'pi-test':'test-skill';
    const skill=panel.getByRole('switch',{name:'启用技能 '+name});
    await skill.waitFor();await skill.click();await page.waitForFunction(()=>!document.querySelector('.cliResources button[disabled]'));
    await panel.getByRole('button',{name:'重新读取 CLI'}).click();
    await skill.waitFor();assert.equal(await skill.getAttribute('aria-checked'),'false');
    await skill.click();await page.waitForFunction(()=>!document.querySelector('.cliResources button[disabled]'));
    await panel.getByRole('button',{name:'添加 MCP',exact:true}).click();
    await panel.getByLabel('名称',{exact:true}).fill('native-test');
    await panel.getByLabel('HTTP 地址',{exact:true}).fill('https://example.invalid/mcp');
    await panel.getByRole('button',{name:'保存到 CLI',exact:true}).click();
    const server=panel.getByRole('switch',{name:'启用 MCP native-test'});await server.waitFor();
    assert.equal(await server.getAttribute('aria-checked'),'true');await server.click();
    await page.waitForFunction(()=>!document.querySelector('.cliResources button[disabled]'));
    await panel.getByRole('button',{name:'重新读取 CLI'}).click();await server.waitFor();assert.equal(await server.getAttribute('aria-checked'),'false');
    await panel.getByRole('button',{name:'移除配置',exact:true}).click();await server.waitFor({state:'detached'});
    await page.reload();await page.getByRole('button',{name:'设置',exact:true}).click();
    await dialog.getByRole('button',{name:'Agent 设置',exact:true}).click();
    await panel.getByRole('button',{name:agent==='pi'?'Pi':'Codex',exact:true}).click();
    await skill.waitFor();assert.equal(await skill.getAttribute('aria-checked'),'true');
    assert.equal(await panel.getByRole('switch',{name:'启用 MCP native-test'}).count(),0);
  }finally{await ctx.close();}
});

test("个人助手扫码登录可重新生成、确认配对码并完成，TG 使用 Token", async () => {
  const page = await browser.newPage();
  let generation = 0, verified = false;
  const make = state => ({ id: String(generation), channel: "微信", state });
  try {
    await page.route("**/api/im", async route => {
      if (route.request().method() === "GET") return route.continue();
      const op = route.request().postDataJSON();
      if (op.action === "qr") {
        assert.equal(op.connect, true);
        generation++;
        await route.fulfill({json: make("waiting")});
      } else if (op.action === "verify-qr") {
        assert.equal(op.code, "0012");
        verified = true;
        await route.fulfill({json: make("scanned")});
      } else await route.fulfill({json: {}});
    });
    await page.route("**/api/im/qr/*", route => route.fulfill({json: make(
      generation === 1 ? "expired" : verified ? "success" : "verify"
    )}));
    await page.goto(url);
    await openWorkbench(page, "IM机器人");
    await page.getByRole("button", {name: "微信扫码登录"}).click();
    const qr = page.getByRole("dialog", {name: "微信扫码登录"});
    await qr.getByRole("button", {name: "重新生成二维码"}).click();
    await qr.getByLabel("微信配对码").fill("0012");
    await qr.getByRole("button", {name: "确认配对码"}).click();
    await qr.getByRole("button", {name: "完成"}).click();
    await page.getByRole("tab", {name: "QQ", exact: true}).click();
    await page.getByRole("button", {name: "QQ扫码登录"}).waitFor();
    await page.getByRole("tab", {name: "Telegram"}).click();
    await page.getByLabel("Telegram Bot Token").waitFor();
    assert.equal(await page.getByRole("button", {name: /扫码登录/}).count(), 0);
  } finally { await page.close(); }
});

test("Codex 聊天各自驻留，设置立即释放后以新进程续接原线程", async () => {
  const page = await browser.newPage();
  const api = page.request;
  const origin = { Origin: url };
  const desk = await (await api.get(url + "/api/desk")).json();
  const workspace = desk.workspaces[0];
  async function probe(session) {
    const response = await api.post(url + "/api/desk", { headers: origin, data: {
      action: "message", workspace, session, text: "核对驻留进程", agent: "codex", attachments: [],
    } });
    assert.equal(response.status(), 200);
    const submitted = await response.json();
    const id = session || submitted.sessions.find(s => s.title === "核对驻留进程").id;
    for (let i = 0; i < 120; i++) {
      const s = await (await api.get(url + "/api/sessions/" + id + "?view=full")).json();
      const reply = s.messages.at(-1);
      if (reply?.finishedAt && !s.running) {
        assert.equal(reply.runStatus, "complete");
        assert.match(reply.text, /^\d+$/);
        return { id, thread: s.codexThread, pid: Number(reply.text) };
      }
      await new Promise(resolve => setTimeout(resolve, 50));
    }
    throw Error("驻留测试等待回答超时");
  }
  try {
    assert.deepEqual(await (await api.get(url + "/api/codex/idle")).json(), { minutes: 10 });
    const first = await probe();
    const other = await probe();
    assert.notEqual(first.id, other.id);
    assert.notEqual(first.pid, other.pid);
    assert.deepEqual(await probe(first.id), first);
    await page.goto(url);
    await openWorkbench(page, "通用设置");
    await page.getByTitle("Codex 空闲驻留时间", { exact: true }).click();
    await page.getByRole("menuitem", { name: "立即释放", exact: true }).click();
    await page.getByRole("button", { name: "立即释放", exact: true }).waitFor();
    for (const pid of [first.pid, other.pid]) {
      for (let i = 0; i < 100; i++) {
        try { process.kill(pid, 0); } catch { break; }
        await new Promise(resolve => setTimeout(resolve, 30));
      }
      assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
    }
    const cold = await probe(first.id);
    assert.equal(cold.thread, first.thread);
    assert.notEqual(cold.pid, first.pid);
    await page.reload();
    await openWorkbench(page, "通用设置");
    await page.getByRole("button", { name: "立即释放", exact: true }).waitFor();
  } finally {
    await api.put(url + "/api/codex/idle?minutes=10", { headers: origin });
    await page.close();
  }
});

test("助手卡片切换隔离草稿和消息，支持筛选、编辑头像和手机切换", async () => {
  const ctx = await browser.newContext({ locale: "zh-CN", reducedMotion: "reduce", viewport: { width: 1440, height: 900 } });
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(6000);
    const button = name => page.getByRole("button", { name, exact: true });
    const dialog = page.getByRole("dialog");
    const name = dialog.getByRole("textbox", { name: "会话名称" });
    const cards = page.locator(".personalCard");
    const active = title => page.locator(".personalHeading").getByText(title, { exact: true }).waitFor();
    const input = page.getByRole("textbox", { name: "消息", exact: true });
    async function create(title, agent, avatar) {
      await button("新建助手会话").click();
      await name.fill(title);
      await dialog.getByRole("button", { name: agent, exact: true }).click();
      if (avatar) await button(avatar).click();
      await button("创建").click();
      await active(title);
      return new URL(page.url()).hash.slice(1);
    }
    await page.goto(url);
    await button("个人助手").click();
    await cards.filter({ hasText: "IM" }).waitFor();
    const pi = await create("旅行规划", "Pi", "蓝鲸 · 出行");
    await input.fill("查出行计划");
    await input.press("Enter");
    await page.locator(".assistantMessage").filter({ hasText: "Pi 测试回复" }).waitFor();
    await input.fill("下一条行程");
    const codex = await create("读书", "Codex");
    assert.notEqual(pi, codex);
    assert.equal(await input.inputValue(), "");
    assert.equal(await page.locator(".userMessage").count(), 0);
    await input.fill("待整理的书单");
    await page.locator(".personalFilters").getByText("Pi", { exact: true }).click();
    assert.equal(await cards.filter({ hasText: "读书" }).count(), 0);
    await button("打开会话 · 旅行规划").click();
    await active("旅行规划");
    await page.locator(".userMessage").filter({ hasText: "查出行计划" }).waitFor();
    assert.equal(await input.inputValue(), "下一条行程");
    await button("会话操作").click();
    await page.getByRole("menuitem", { name: "编辑助手会话" }).click();
    assert.equal(await button("蓝鲸 · 出行").getAttribute("aria-pressed"), "true");
    await name.fill("出行手记");
    await button("白龙 · 阅读").click();
    await dialog.getByRole("button", { name: "保存", exact: true }).click();
    await active("出行手记");
    await page.reload();
    await active("出行手记");
    const data = await (await ctx.request.get(url + "/api/desk")).json();
    const trip = data.sessions.find(s => s.id === pi);
    assert.equal(trip.personal.portrait, 2);
    assert.equal(trip.agent, "pi");
    assert.ok(trip.piSession);
    assert.equal(data.sessions.find(s => s.id === codex).messages.length, 0);
    assert.equal(data.sessions.find(s => s.id === "personal-assistant").messages.length, 0);
    await page.getByRole("searchbox", { name: "搜索助手会话" }).fill("出行");
    assert.equal(await cards.count(), 1);
    await page.setViewportSize({ width: 390, height: 844 });
    await button("切换助手会话").click();
    await dialog.getByRole("button", { name: "打开会话 · 读书" }).click();
    await active("读书");
    assert.equal(await input.inputValue(), "待整理的书单");
    assert.equal(await page.locator(".assistantMessage").count(), 0);
  } finally { await ctx.close(); }
});

test("项目会话移入个人助手再移回时保留工作目录、线程和历史", async () => {
  const ctx = await browser.newContext({ locale: "zh-CN", reducedMotion: "reduce" });
  try {
    const page = await ctx.newPage();
    page.setDefaultTimeout(6000);
    await page.goto(url);
    const row = page.locator(".projectList [data-kind=file]:has([data-channel])").first();
    const id = await row.getAttribute("data-resource-id");
    const read = async () => (await (await ctx.request.get(url + "/api/desk")).json()).sessions.find(s => s.id === id);
    const before = await read();
    await sidebarAction(page, row, "移入个人助手");
    await page.locator('.personalCard[aria-current=true]').waitFor();
    assert.equal(new URL(page.url()).hash, "#" + id);
    assert.equal(await page.locator(`.projectList [data-resource-id="${id}"], .recentList [data-resource-id="${id}"]`).count(), 0);
    assert.deepEqual(await read(), { ...before, personal: { fromProject: true } });
    await page.reload();
    await page.locator(".personalHeading").waitFor();
    await page.getByRole("button", { name: "会话操作" }).click();
    await page.getByRole("menuitem", { name: "移回项目" }).click();
    await page.locator(`.projectList [data-resource-id="${id}"]`).waitFor();
    assert.deepEqual(await read(), before);
    assert.equal(await page.locator(".personalList").count(), 0);
  } finally { await ctx.close(); }
});
