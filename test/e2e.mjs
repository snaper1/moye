import { themes } from "../src/themes.mjs";
import assert from "node:assert/strict";
import { _electron as electron } from "playwright-core";
import { mkdir, mkdtemp, writeFile, readFile } from "node:fs/promises";
import { resolve, join } from "node:path";

const out = resolve("test-output");
await mkdir(out, { recursive: true });
const temp = await mkdtemp(join(out, "fixture-"));
const profile = join(temp, "profile");
const file = join(temp, "Field notes.md");
const fixture = [
  "| Material | Notes |",
  "| :--- | ---: |",
  "| Linen | Soft |",
  "",
  "# Field notes",
  "",
  "A working notebook for **small observations**, *unfinished ideas*, and things worth returning to.",
  "",
  "## At the worktable",
  "",
  "> Start with the detail you can describe clearly.",
  "",
  "- [x] Gather references",
  "- [ ] Write a first pass",
  "- [ ] Read it aloud",
  "",
  "## In the margins",
  "",
  "Use `const` for a fixed value, ~~outdated~~ for a revision, or [a reference](https://example.org).",
  "",
  "```js",
  'const light = "warm"',
  "console.log(light)",
  "```",
  "",
  "A square root lives here: $\\sqrt{x^2 + 1}$.",
  "",
  "$$",
  "\\int_0^1 x^2 \\,dx = \\frac{1}{3}",
  "$$",
  "",
  "```mermaid",
  "flowchart LR",
  "  A[Draft] --> B[Revise] --> C[Save]",
  "```",
  "",
  "Final line: findme.",
]
  .map((s, i) => s + (i % 4 === 0 ? "\r" : "\r\n"))
  .join("");
const bytes = "\ufeff" + fixture;
await writeFile(file, bytes);
const executablePath =
  process.env.MOYE_ELECTRON_BINARY || (await import("electron")).default;
let app, page;
const errors = [];
const eventually = async (fn, description) => {
  let error;
  for (let i = 0; i < 65; i++) {
    try {
      if (await fn()) return;
    } catch (e) {
      error = e;
    }
    await new Promise((r) => setTimeout(r, 120));
  }
  throw Error(description, { cause: error });
};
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
      MOYE_TEST_FOLDER: temp,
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
const cmd = process.platform === "darwin" ? "Meta" : "Control";
try {
  await start();
  await action("lang:en");
  await action("theme:light");
  await action("folder");
  await page
    .locator(".tree-row")
    .filter({ hasText: "Field notes.md" })
    .waitFor();
  await page.locator(".cm-line.h1").waitFor();
  await page.locator(".grid table").waitFor();
  await page.locator(".strong").waitFor();
  await page.locator(".emphasis").waitFor();
  await page.locator(".strike").waitFor();
  await page.locator(".inline-code").first().waitFor();
  await page.locator(".quote-line").waitFor();
  await page.locator(".code-line .token-keyword").first().waitFor();
  await page.locator(".katex .sqrt").waitFor();
  await page.locator(".equation .katex").waitFor();
  await page.locator(".mermaid > svg").waitFor({ timeout: 15000 });
  const fp = await page
    .locator(".katex .sqrt svg")
    .first()
    .evaluate((el) => getComputedStyle(el).fill);
  assert.notEqual(fp, "none");
  await action("save");
  await eventually(
    async () => (await current()) === bytes,
    "Unchanged file differs byte-for-byte",
  );
  await page.locator(".cm-line.h1").click();
  await hit("Home");
  await hit("ArrowUp");
  await hit("Home");
  await hit("Backspace");
  await action("save");
  await eventually(
    async () => (await current()) === bytes,
    "Backspace merged content across a table",
  );
  console.log("Markdown renderers and byte-exact save passed");
  const backgrounds = new Map();
  const trigger = page.getByRole("button", { name: "Themes", exact: true });
  const openThemes = () => trigger.click();
  await openThemes();
  assert.equal(await page.locator(".theme-preview .quote-line").count(), 9);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(out, "theme-picker.png") });
  await hit("Escape");
  await page.locator(".theme-picker").waitFor({ state: "hidden" });
  const layouts = new Set();
  for (const { id, name } of themes) {
    await openThemes();
    const tile = page
      .locator(".theme-grid")
      .getByRole("button", { name, exact: true });
    const layout = (el) => {
      const h = getComputedStyle(el.querySelector(".h1"));
      const q = getComputedStyle(el.querySelector(".quote-line"));
      return [
        h.fontFamily,
        h.fontSize,
        h.fontWeight,
        h.textAlign === "center",
        q.fontStyle,
        q.borderLeftStyle,
        q.paddingTop,
      ].join("|");
    };
    const expected = await tile.evaluate(layout);
    await tile.click();
    await page.locator(".theme-picker").waitFor({ state: "hidden" });
    const actual = await page.locator("#editor").evaluate(layout);
    assert.equal(actual, expected, id + " preview mismatch");
    layouts.add(actual);
    await page.evaluate(() => document.fonts.ready);
    await eventually(
      async () =>
        (await page.locator("html").getAttribute("data-theme")) === id,
      "Theme did not apply: " + id,
    );
    const palette = await page.locator("main").evaluate((el) => {
      const style = getComputedStyle(el);
      return { color: style.backgroundColor, scheme: style.colorScheme };
    });
    backgrounds.set(id, palette.color);
    assert.equal(palette.scheme, "light");
    const rgb = palette.color.match(/\d+/g).slice(0, 3).map(Number);
    assert.ok(
      rgb.every((channel) => channel >= 225),
      id + " has a dark paper",
    );
    await page.screenshot({ path: join(out, "theme-" + id + ".png") });
  }
  assert.equal(backgrounds.get("light") === backgrounds.get("lapis"), false);
  assert.equal(layouts.size, themes.length);
  await action("lang:zh");
  await page.getByRole("button", { name: "主题", exact: true }).click();
  assert.equal(
    await page
      .locator(".theme-option[aria-pressed=true]")
      .getAttribute("data-id"),
    "lapis",
  );
  await page.screenshot({ path: join(out, "theme-picker-zh.png") });
  await page.locator("#filename").click();
  await page.locator(".theme-picker").waitFor({ state: "hidden" });
  await page.getByRole("button", { name: "大纲", exact: true }).click();
  await page
    .getByRole("button", { name: "In the margins", exact: true })
    .click();
  await page.screenshot({ path: join(out, "chinese-light.png") });
  await action("lang:en");
  await page.getByRole("button", { name: "Outline", exact: true }).waitFor();
  await page.locator(".cm-scroller").evaluate((el) => (el.scrollTop = 0));
  await page.locator(".grid").waitFor();
  const input = page.getByRole("textbox", { name: "Cell 2 / 2" });
  await input.click();
  await input.evaluate((el) => {
    el.dispatchEvent(
      new CompositionEvent("compositionstart", { bubbles: true, data: "中" }),
    );
    el.value = "中文";
    el.dispatchEvent(
      new InputEvent("input", { bubbles: true, data: "中", isComposing: true }),
    );
  });
  assert.equal(
    await input.evaluate((el) => document.activeElement === el),
    true,
  );
  await input.evaluate((el) =>
    el.dispatchEvent(
      new CompositionEvent("compositionend", { bubbles: true, data: "中文" }),
    ),
  );
  assert.equal(await input.inputValue(), "中文");
  await hit("Enter");
  await action("theme:newsprint");
  await eventually(
    async () =>
      (await page.locator("html").getAttribute("data-theme")) === "newsprint",
    "Theme failed to change after editing",
  );
  await action("save");
  await eventually(
    async () => (await current()) === bytes.replace("Soft", "中文"),
    "Cell editing modified other bytes",
  );
  await action("lang:zh");
  await page.getByRole("button", { name: "大纲", exact: true }).waitFor();
  await action("lang:en");
  await page.getByRole("button", { name: "Outline", exact: true }).waitFor();
  await action("undo");
  await action("save");
  await eventually(
    async () => (await current()) === bytes,
    "Undo did not restore table",
  );
  await action("redo");
  await action("save");
  await eventually(
    async () => (await current()) === bytes.replace("Soft", "中文"),
    "Redo did not restore table edit",
  );
  await page.locator(".cm-scroller").evaluate((el) => (el.scrollTop = 0));
  await page.getByRole("button", { name: "Source", exact: true }).click();
  await page.locator(".raw-table").first().waitFor();
  await page.locator(".cm-line.h1").click();
  await page.locator(".cm-scroller").evaluate((el) => (el.scrollTop = 0));
  await page.locator(".grid").waitFor();
  await page.getByRole("button", { name: "+ Row", exact: true }).click();
  await eventually(
    async () => (await page.locator(".grid tr").count()) === 3,
    "Insert row failed",
  );
  await action("undo");
  await eventually(
    async () => (await page.locator(".grid tr").count()) === 2,
    "Undo insert row failed",
  );
  await page.getByRole("button", { name: "+ Column", exact: true }).click();
  await eventually(
    async () => (await page.locator(".grid th").count()) === 3,
    "Insert column failed",
  );
  await action("undo");
  await eventually(
    async () => (await page.locator(".grid th").count()) === 2,
    "Undo insert column failed",
  );
  await action("find");
  const find = page.locator(".cm-search input[name=search]");
  await find.fill("findme");
  await page.locator(".cm-search input[name=replace]").fill("found");
  await page.locator(".cm-search button[name=replaceAll]").click();
  await page.locator(".cm-search button[name=close]").click();
  await action("save");
  const edited = bytes.replace("Soft", "中文").replace("findme", "found");
  await eventually(
    async () => (await current()) === edited,
    "Search and replace changed unrelated content",
  );
  await page.locator(".cm-line.h1").click();
  await hit("End");
  await page.locator(".cm-content").evaluate((el) => {
    const data = new DataTransfer();
    const binary = atob(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aCZ0AAAAASUVORK5CYII=",
    );
    data.items.add(
      new File(
        [Uint8Array.from(binary, (c) => c.charCodeAt(0))],
        "clipboard.png",
        { type: "image/png" },
      ),
    );
    el.dispatchEvent(
      new ClipboardEvent("paste", {
        clipboardData: data,
        bubbles: true,
        cancelable: true,
      }),
    );
  });
  await eventually(
    async () =>
      (await (await import("node:fs/promises")).readdir(join(temp, "assets")))
        .length === 1,
    "Clipboard image was not persisted",
  );
  await eventually(async () => {
    const draft = JSON.parse(
      await readFile(join(profile, "draft.json"), "utf8"),
    );
    return draft.text.includes("![](assets/image-");
  }, "The image reference did not reach the editor");
  await action("save");
  await eventually(
    async () => /!\[\]\(assets\/image-[-a-f0-9]+\.png\)/.test(await current()),
    "Image reference is missing",
  );
  await action("source");
  await page.locator(".cm-content").click();
  await hit(cmd + "+End");
  await page.keyboard.insertText("recovered draft");
  await eventually(
    async () =>
      JSON.parse(
        await readFile(join(profile, "draft.json"), "utf8"),
      ).text.includes("recovered draft"),
    "Draft was not flushed",
  );
  const pid = app.process().pid;
  process.kill(pid, "SIGKILL");
  await new Promise((r) => setTimeout(r, 350));
  await start();
  await page.getByText("Recovered unsaved changes", { exact: true }).waitFor();
  assert.equal(
    await page.locator("html").getAttribute("data-theme"),
    "newsprint",
  );
  await writeFile(file, "External editor\r\n");
  await action("save");
  await page.waitForTimeout(400);
  assert.equal(await current(), "External editor\r\n");
  await action("close");
  await page.waitForTimeout(150);
  assert.equal(page.isClosed(), false);
  await action("close");
  await eventually(() => page.isClosed(), "Discard was not handled");
  assert.deepEqual(errors, []);
  console.log(
    "Table editing and IME, row/column changes, undo/redo, search, themes, language, pasted image, crash recovery, conflict and close prompts passed",
  );
} finally {
  if (app && !page?.isClosed()) {
    try {
      process.kill(app.process().pid, "SIGKILL");
    } catch {}
  }
}
