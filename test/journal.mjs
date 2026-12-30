import { copyFile } from "node:fs/promises";
import { themes } from "../src/themes.mjs";
import assert from "node:assert/strict";
import { _electron as electron } from "playwright-core";
import { mkdir, mkdtemp, writeFile, readFile } from "node:fs/promises";
import { resolve, join } from "node:path";

const out = resolve("test-output");
await mkdir(out, { recursive: true });
const temp = await mkdtemp(join(out, "fixture-"));
const profile = join(temp, "profile");
const folder = join(temp, "旅行笔记");
await mkdir(folder);
const file = join(folder, "海边手记.md");
const bytes = await readFile("examples/海边手记.md", "utf8");
await writeFile(file, bytes);
await mkdir(join(folder, "assets"));
await copyFile("examples/assets/moye.png", join(folder, "assets/moye.png"));
const executablePath =
  process.env.MOYE_ELECTRON_BINARY || (await import("electron")).default;
let app, page;
const errors = [];
async function action(name) {
  await app.evaluate(
    ({ BrowserWindow }, cmd) =>
      BrowserWindow.getAllWindows()[0].webContents.send("action", cmd),
    name,
  );
}
async function start() {
  app = await electron.launch({
    executablePath,
    args: [
      ...(process.env.MOYE_APP_BINARY ? [] : [resolve("dist")]),
      ...(process.platform === "linux" ? ["--no-sandbox"] : []),
    ],
    env: {
      ...process.env,
      MOYE_TEST_PROFILE: profile,
      MOYE_TEST_FILE: file,
      MOYE_TEST_FOLDER: folder,
      MOYE_TEST_CHOICES: "[0,0,2]",
    },
  });
  page = await app.firstWindow();
  page.setDefaultTimeout(5000);
  page.on("pageerror", (e) => {
    errors.push(String(e));
    console.error(e);
  });
  page.on("console", (m) => console.error(m.text()));
  await page.locator("#filename").waitFor();
}
const current = () => readFile(file, "utf8");
const hit = (key) => page.keyboard.press(key);

try {
  await start();
  await action("lang:zh");
  await action("folder");
  await page.locator(".tree-row.selected").waitFor();
  await page.getByRole("button", { name: "大纲", exact: true }).click();
  await page.locator(".cm-content").click();
  await page.locator(".cm-scroller").evaluate((e) => (e.scrollTop = 0));
  for (const { id } of themes) {
    await action("theme:" + id);
    await page.locator("html[data-theme=" + id + "]").waitFor();
    const scroller = page.locator(".cm-scroller");
    await scroller.evaluate((e) => (e.scrollTop = 0));
    await page
      .locator(".cm-line")
      .filter({ hasText: "九月的第一场雨" })
      .first()
      .click();
    await scroller.evaluate((e) => (e.scrollTop = 0));
    await page.waitForTimeout(110);
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: join(out, "journal-" + id + ".png") });
    const surface = await page.evaluate(() => {
      const style = getComputedStyle(document.querySelector(".cm-content"));
      return [style.borderTopWidth, style.boxShadow, style.backgroundColor];
    });
    assert.deepEqual(surface, ["0px", "none", "rgba(0, 0, 0, 0)"]);
    const checkNavigation = async () => {
      for (const selector of [
        "#side",
        ".tree-row.selected",
        ".tabs .active",
        "#bar",
        "#status",
      ]) {
        const colors = await page.locator(selector).evaluate((el) => {
          const css = getComputedStyle(el);
          return [css.color, css.backgroundColor];
        });
        for (const color of colors) {
          const rgb = color
            .match(/[0-9.]+/g)
            .slice(0, 3)
            .map(Number);
          const limit =
            id === "claudette"
              ? 12
              : ["github", "vue", "whitey"].includes(id)
                ? 0
                : 5;
          assert.ok(
            Math.max(...rgb) - Math.min(...rgb) <= limit,
            id + " " + selector + " " + color,
          );
        }
      }
    };
    await checkNavigation();
    await page.getByRole("button", { name: "文件", exact: true }).click();
    await page.locator(".tree-row.selected").waitFor();
    await checkNavigation();
    await page.screenshot({ path: join(out, "journal-" + id + "-files.png") });
    await page.getByRole("button", { name: "大纲", exact: true }).click();
    if (id === "claudette") {
      assert.equal(
        await page
          .locator("main")
          .evaluate((e) => getComputedStyle(e).backgroundColor),
        "rgb(255, 255, 255)",
      );
      await page.locator(".theme-trigger").click();
      await page.screenshot({ path: join(out, "journal-picker.png") });
      await hit("Escape");
    }
    for (const [part, selector] of [
      ["list", ".h4"],
      ["code", ".equation"],
      ["diagram", ".mermaid svg"],
    ]) {
      await page
        .getByRole("button", {
          name: { list: "随身清单", code: "潮汐与时间", diagram: "记录流程" }[
            part
          ],
          exact: true,
        })
        .click();
      await hit("ArrowDown");
      await page
        .locator(selector)
        .first()
        .evaluate((e) => e.scrollIntoView({ block: "center" }));
      await page.waitForTimeout(90);
      if (part === "diagram") await page.locator(".render.image img").waitFor();
      await page.screenshot({
        path: join(out, "journal-" + id + "-" + part + ".png"),
      });
    }
  }
  await action("save");
  assert.equal(await current(), bytes);
  await page.getByRole("button", { name: "海边手记", exact: true }).click();
  await app.evaluate(({ Menu }) => {
    const menu = Menu.getApplicationMenu().items.find(
      (item) => item.label === "格式",
    );
    menu.submenu.items
      .find((item) => item.label === "标题")
      .submenu.items[1].click();
  });
  await page.locator(".cm-line.h2").filter({ hasText: "海边手记" }).waitFor();
  await action("undo");
  await page.locator(".cm-line.h1").filter({ hasText: "海边手记" }).waitFor();
  await action("save");
  await page.getByText("已保存", { exact: true }).waitFor();
  assert.equal(await current(), bytes);
  assert.deepEqual(errors, []);
  console.log("Sample rendered in all nine themes");
} finally {
  if (app) await app.evaluate(({ app }) => app.exit(0)).catch(() => {});
}
