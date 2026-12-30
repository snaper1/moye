import { formatChange } from "./format.mjs";
import "./style.css";
import "./themes.css";
import { themes, themeId } from "./themes.mjs";
import { mountEditor } from "./editor.js";
import { syntaxTree } from "@codemirror/language";
import { undo, redo } from "@codemirror/commands";

const api = window.moye;
const $ = (id) => document.getElementById(id);
let config = { lang: "system", theme: "light", autosave: false },
  system = true,
  file = null,
  saved = "",
  folder = null;
let sidebar = true,
  panel = "files",
  raw = false,
  loading = false,
  ready = false,
  pending = false,
  closing = false,
  notice = "",
  recovered = false,
  timer;
const openDirs = new Set();
const t = (zh, en) =>
  config.lang === "zh" || (config.lang === "system" && system) ? zh : en;
const basename = (file) => file?.split("/").pop() ?? t("未命名", "Untitled");
const phrases = () =>
  t(
    {
      Find: "查找",
      Replace: "替换",
      next: "下一项",
      previous: "上一项",
      all: "全部",
      "match case": "区分大小写",
      regexp: "正则表达式",
      "by word": "全字匹配",
      replace: "替换",
      "replace all": "全部替换",
      close: "关闭",
      "Go to line": "跳到行",
      "Selection deleted": "已删除选区",
      "replaced match on line $": "已替换第 $ 行匹配项",
      "replaced $ matches": "已替换 $ 项",
    },
    {},
  );
const icons = {
  M: "M4 16V5l6 7 6-7v11",
  sidebar: "M2.5 4h15v12h-15zM7 4v12",
  file: "M5 2h7l4 4v12H5zM12 2v5h4",
  folder: "M2 6V4h6l2 2h8v10H2z",
  find: "M13 13l4 4M14 9a5 5 0 1 1-10 0 5 5 0 0 1 10 0",
  source: "M6 6l-4 4 4 4m8-8 4 4-4 4M12 4l-4 12",
  plus: "M10 4v12M4 10h12",
  more: "M3 10h1m5 0h1m5 0h1",
  check: "m4 10 4 4 8-8",
  chevron: "m7 5 5 5-5 5",
  open: "M2 7V4h6l2 2h8v2M2 8h17l-2 8H2z",
  list: "M5 5h12M5 10h12M5 15h12M2 5h.1M2 10h.1M2 15h.1",
};
function icon(name) {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  s.setAttribute("viewBox", "0 0 20 20");
  s.setAttribute("aria-hidden", "true");
  const p = document.createElementNS(s.namespaceURI, "path");
  p.setAttribute("d", icons[name]);
  s.append(p);
  return s;
}
function node(tag, cls, text) {
  const el = document.createElement(tag);
  el.className = cls;
  if (text != null) el.textContent = text;
  return el;
}
function button(label, fn, glyph, cls = "") {
  const b = node("button", cls);
  b.type = "button";
  if (glyph) b.append(icon(glyph));
  if (!glyph || cls.includes("with-text"))
    b.append(document.createTextNode(label));
  b.title = label;
  b.setAttribute("aria-label", label);
  b.onclick = () => Promise.resolve().then(fn).catch(showError);
  return b;
}
const text = () => editor.text();
const dirty = () => text() !== saved;
const effects = {
  t,
  phrases,
  file: () => file,
  image: (s) => api.image(s),
  position: () => queueUpdate(),
  change: () => {
    if (!loading) queueUpdate();
  },
  paste,
  action,
};
const editor = mountEditor($("editor"), effects);
const work = $("workspace"),
  side = $("side"),
  status = $("status");
let frame = 0;
function queueUpdate() {
  if (!ready || frame) return;
  frame = requestAnimationFrame(() => {
    frame = 0;
    renderStatus();
    if (panel === "outline" && sidebar) renderOutline();
  });
}
function toast(message) {
  $("toast").textContent = message;
  $("toast").classList.add("visible");
  clearTimeout(timer);
  timer = setTimeout(() => $("toast").classList.remove("visible"), 2400);
}
const showError = (e) =>
  toast(t("操作失败：", "Operation failed: ") + (e?.message ?? e));
function renderStatus() {
  const doc = editor.view.state.doc.toString();
  const count = (
    doc.match(/\p{Script=Han}|[\p{Script=Latin}\p{Number}]+/gv) ?? []
  ).length;
  const left = node(
    "span",
    "status-save",
    dirty() ? t("未保存", "Unsaved") : t("已保存", "Saved"),
  );
  left.prepend(node("i", dirty() ? "dot unsaved" : "dot"));
  const position = editor.view.state;
  const line = position.doc.lineAt(position.selection.main.head);
  status.replaceChildren(
    left,
    node(
      "span",
      "coordinates",
      t("行 ", "Ln ") +
        line.number +
        "  :  " +
        (position.selection.main.head - line.from + 1),
    ),
    node("span", "grow"),
    node("span", "", count + t(" 字", " words")),
    node("span", "boundary"),
    button(
      raw ? t("源码", "Source") : t("实时排版", "Live preview"),
      () => action("source"),
      "source",
      "with-text",
    ),
  );
  $("filename").textContent = basename(file);
  document.title = basename(file) + " — Moye";
  if (dirty()) $("filename").classList.add("edited");
  else $("filename").classList.remove("edited");
}
function renderChrome() {
  document.documentElement.lang = t("zh-CN", "en");
  document.documentElement.dataset.theme = themeId(config.theme);
  document.body.classList.toggle("sidebar-off", !sidebar);
  const bar = $("bar");
  const mark = node("span", "app-mark");
  mark.append(icon("M"));
  const title = node("span", "file-title");
  title.append(icon("file"), node("span", "", basename(file)));
  title.lastChild.id = "filename";
  bar.replaceChildren(
    node("div", "brand"),
    node("span", "boundary"),
    button(
      t("显示或隐藏侧栏", "Toggle sidebar"),
      () => action("sidebar"),
      "sidebar",
    ),
    title,
    node("span", "grow"),
    button(t("查找与替换", "Find and replace"), () => action("find"), "find"),
    themeButton(),
    button(t("文档操作", "Document actions"), showMenu, "more"),
  );
  bar.firstChild.append(mark, node("span", "", "Moye"));
  renderSide();
  renderStatus();
}
function showMenu() {
  const old = $("popover");
  if (old) {
    old.remove();
    return;
  }
  const menu = node("div", "popover");
  menu.id = "popover";
  for (const [label, command] of [
    [t("新建文档", "New document"), "new"],
    [t("打开文件…", "Open file…"), "open"],
    [t("保存", "Save"), "save"],
    [t("重命名…", "Rename…"), "rename"],
    ["简体中文", "lang:zh"],
    ["English", "lang:en"],
    [t("跟随系统语言", "System language"), "lang:system"],
  ]) {
    menu.append(
      button(label, () => {
        menu.remove();
        return action(command);
      }),
    );
  }
  document.body.append(menu);
  setTimeout(
    () =>
      document.addEventListener(
        "pointerdown",
        (e) => {
          if (!menu.contains(e.target)) menu.remove();
        },
        { once: true },
      ),
    0,
  );
}
function renderSide() {
  const tabs = node("div", "tabs");
  for (const [name, label] of [
    ["files", t("文件", "Files")],
    ["outline", t("大纲", "Outline")],
  ]) {
    const b = button(label, () => {
      panel = name;
      renderSide();
    });
    b.classList.toggle("active", panel === name);
    tabs.append(b);
  }
  const tools = node("div", "side-tools");
  tools.append(
    button(t("新建文档", "New document"), () => action("new"), "plus"),
    button(t("打开文件夹", "Open folder"), () => action("folder"), "folder"),
  );
  tabs.append(tools);
  side.replaceChildren(tabs, node("div", "side-body"));
  if (panel === "outline") renderOutline();
  else if (folder) renderTree();
  else {
    const blank = node("div", "side-empty");
    blank.append(
      node("span", "", t("在本地文件夹中写作", "Write in a local folder")),
      button(
        t("打开文件夹", "Open Folder"),
        () => action("folder"),
        "open",
        "with-text folder-button",
      ),
    );
    side.lastChild.append(blank);
  }
}
function renderOutline() {
  const body = side.querySelector(".side-body");
  if (!body) return;
  const state = editor.view.state,
    headings = [];
  syntaxTree(state).iterate({
    enter(n) {
      if (/^(?:ATX|Setext)Heading[1-6]$/.test(n.name))
        headings.push({
          level: +n.name.at(-1),
          pos: n.from,
          label: state
            .sliceDoc(n.from, n.to)
            .split("\n")[0]
            .replace(/^\s*#+\s+|\s+#+$/g, ""),
        });
    },
  });
  const index = headings.findLastIndex(
    (h) => h.pos <= state.selection.main.head,
  );
  const list = headings.map((h, i) => {
    const b = button(
      h.label,
      () => editor.jump(h.pos),
      null,
      "tree-row" + (index === i ? " selected" : ""),
    );
    b.style.paddingLeft = 10 + 12 * (h.level - 1) + "px";
    return b;
  });
  body.replaceChildren(
    ...(list.length
      ? list
      : [
          node(
            "div",
            "side-empty",
            t("标题将显示在这里", "Headings will appear here"),
          ),
        ]),
  );
}
let treeVersion = 0;
async function renderTree() {
  const ticket = ++treeVersion;
  const body = side.querySelector(".side-body");
  if (!body) return;
  const root = node("div", "root-label", basename(folder));
  body.replaceChildren(root);
  async function branch(dir, depth, into) {
    for (const entry of await api.tree(dir)) {
      if (ticket !== treeVersion || panel !== "files") return;
      const selected = entry.file === file;
      const b = button(
        entry.name,
        () =>
          entry.dir
            ? (openDirs.has(entry.file)
                ? openDirs.delete(entry.file)
                : openDirs.add(entry.file),
              renderTree())
            : switchFile(entry.file),
        entry.dir ? "folder" : "file",
        "tree-row with-text" + (selected ? " selected" : ""),
      );
      b.style.paddingLeft = 10 + depth * 13 + "px";
      into.append(b);
      if (entry.dir && openDirs.has(entry.file))
        await branch(entry.file, depth + 1, into);
    }
  }
  await branch(folder, 0, body);
}
async function persist(force = false) {
  if (!ready || loading) return;
  const snapshot = text();
  if (dirty()) {
    if (force || snapshot !== notice) {
      notice = snapshot;
      await api.draft({ text: snapshot, saved });
    }
  } else if (notice !== "" || force) {
    notice = "";
    await api.draft(null);
  }
}
async function save(as = false, auto = false) {
  if (pending) return false;
  pending = true;
  const snapshot = text();
  try {
    const result = await api.save(snapshot, as, auto);
    if (result?.conflict) {
      if (!auto)
        toast(
          t("文件再次变动，请重新保存。", "File changed again. Please retry."),
        );
      return false;
    }
    if (!result) return false;
    const different = file !== result.file;
    file = result.file;
    saved = snapshot;
    if (different) editor.redraw();
    await persist(true);
    queueUpdate();
    if (sidebar && panel === "files" && folder) renderTree();
    return true;
  } finally {
    pending = false;
  }
}
async function canLeave() {
  if (!dirty()) return true;
  const response = await api.ask({
    type: "warning",
    message: t(
      "保存对 " + basename(file) + " 的修改？",
      "Save changes to " + basename(file) + "?",
    ),
    buttons: [t("取消", "Cancel"), t("保存", "Save"), t("不保存", "Discard")],
    defaultId: 1,
    cancelId: 0,
  });
  if (response === 1) return (await save()) && !dirty();
  return response === 2;
}
async function switchFile(target) {
  if (closing || pending) return;
  closing = true;
  try {
    if (!(await canLeave())) return;
    const result = await api.open(target);
    if (!result) return;
    loading = true;
    file = result.file;
    saved = result.text;
    editor.load(result.text);
    loading = false;
    recovered = false;
    await persist(true);
    renderChrome();
    editor.view.focus();
  } finally {
    closing = false;
  }
}
async function paste(image) {
  if (!file && !(await save())) {
    toast(
      t(
        "请先保存文档，以便存放图片。",
        "Save the document before pasting an image.",
      ),
    );
    return;
  }
  const relative = await api.paste(image.type, await image.arrayBuffer());
  if (!relative) {
    toast(
      t(
        "图片格式不支持或文件过大。",
        "Unsupported image type or file too large.",
      ),
    );
    return;
  }
  editor.insert("", "\n![](" + relative + ")\n");
}
async function rename() {
  if (!file) return;
  const d = $("dialog"),
    form = node("form"),
    label = node("label", "", t("重命名文件", "Rename file")),
    input = node("input");
  input.value = basename(file);
  label.append(input);
  const actions = node("div", "dialog-actions");
  actions.append(button(t("取消", "Cancel"), () => d.close()));
  const confirm = node("button", "primary", t("重命名", "Rename"));
  confirm.type = "submit";
  actions.append(confirm);
  form.append(label, actions);
  form.onsubmit = async (e) => {
    e.preventDefault();
    try {
      file = (await api.rename(input.value.trim())).file;
      await persist(true);
      renderChrome();
      d.close();
    } catch (e) {
      showError(e);
    }
  };
  d.replaceChildren(form);
  d.showModal();
  input.select();
}
function themeButton() {
  $("theme-panel")?.remove();
  const label = t("主题", "Themes");
  const panel = node("div", "theme-picker");
  panel.id = "theme-panel";
  panel.popover = "auto";
  panel.setAttribute("role", "dialog");
  panel.setAttribute("aria-label", label);
  const trigger = node("button", "theme-trigger");
  trigger.title = label;
  trigger.setAttribute("aria-label", label);
  trigger.setAttribute("aria-haspopup", "dialog");
  trigger.popoverTargetElement = panel;
  const buttons = node("div", "theme-grid");
  for (const { id, name } of themes) {
    const tile = button(
      name,
      () => {
        panel.hidePopover();
        editor.view.focus();
        return action("theme:" + id);
      },
      null,
      "theme-option",
    );
    tile.dataset.id = id;
    const preview = node("span", "theme-preview");
    preview.dataset.theme = id;
    preview.setAttribute("aria-hidden", "true");
    const section = node("span", "cm-line heading h2");
    section.append(node("span", "section-title", t("第一章", "Chapter one")));
    const copy = node("span", "cm-line", t("沿着海岸，翻开", "Explore the "));
    copy.append(
      node("span", "md-link", t("地图", "map")),
      " · ",
      node("span", "inline-code", "md"),
    );
    preview.append(
      node("span", "cm-line heading h1", t("海边手记", "Field notes")),
      section,
      copy,
      node(
        "span",
        "cm-line quote-line",
        t("听见潮声。", "Listen to the tide."),
      ),
    );
    tile.prepend(preview);
    buttons.append(tile);
  }
  panel.append(node("h2", "", label));
  panel.onbeforetoggle = ({ newState }) => {
    if (newState === "closed") return buttons.remove();
    panel.append(buttons);
    for (const tile of buttons.children) {
      const active = tile.dataset.id === themeId(config.theme);
      tile.setAttribute("aria-pressed", String(active));
      tile.autofocus = active;
    }
  };
  document.body.append(panel);
  return trigger;
}
async function action(command) {
  if (command.includes(":")) {
    const [key, value] = command.split(":");
    if (key === "format") {
      const view = editor.view;
      if (
        view.composing ||
        document.activeElement.closest(".grid, .cm-search, dialog")
      ) {
        toast(
          t("请先将光标放在正文中", "Place the cursor in the document first"),
        );
        return;
      }
      const spec = formatChange(view.state, value, t);
      if (spec)
        view.dispatch({
          ...spec,
          scrollIntoView: true,
          userEvent: "input.format",
        });
      view.focus();
      return;
    }
    if (key === "theme") {
      $("theme-panel")?.hidePopover();
      config.theme = themeId(value);
      document.documentElement.dataset.theme = config.theme;
      editor.view.requestMeasure();
    } else if (key === "lang") {
      config.lang = value;
      renderChrome();
      editor.translate();
    } else return;
    await api.settings(config);
    return;
  }
  switch (command) {
    case "new":
      return switchFile(null);
    case "open":
      return switchFile(undefined);
    case "folder": {
      const picked = await api.folder();
      if (picked) {
        folder = picked;
        panel = "files";
        sidebar = true;
        openDirs.clear();
        renderChrome();
      }
      return;
    }
    case "save":
      return save();
    case "saveAs":
      return save(true);
    case "rename":
      return rename();
    case "close":
      if (closing || pending) return;
      closing = true;
      try {
        if (await canLeave()) {
          await api.draft(null);
          await api.exit();
        }
      } finally {
        closing = false;
      }
      return;
    case "sidebar":
      sidebar = !sidebar;
      renderChrome();
      return;
    case "source":
      raw = editor.toggle();
      renderStatus();
      return;
    case "find":
      editor.find();
      return;
    case "undo":
      undo(editor.view);
      editor.view.focus();
      return;
    case "redo":
      redo(editor.view);
      editor.view.focus();
      return;
    case "autosave":
      config.autosave = !config.autosave;
      await api.settings(config);
      toast(
        config.autosave
          ? t("自动保存已开启", "Autosave enabled")
          : t("自动保存已关闭", "Autosave disabled"),
      );
      return;
  }
}
api.onAction((command) => action(command).catch(showError));
let lastAutosave = 0;
setInterval(async () => {
  if (!ready || closing || pending) return;
  try {
    await persist();
    if (
      config.autosave &&
      dirty() &&
      file &&
      Date.now() - lastAutosave > 1450
    ) {
      lastAutosave = Date.now();
      await save(false, true);
    }
  } catch (e) {
    showError(e);
  }
}, 500);
const start = await api.start();
config = start.config;
system = start.system ?? true;
folder = start.folder ?? null;
if (start.draft) {
  file = start.draft.active;
  saved = start.draft.saved;
  editor.load(start.draft.text);
  recovered = true;
} else if (start.file) {
  file = start.file.file;
  saved = start.file.text;
  editor.load(start.file.text);
}
ready = true;
renderChrome();
if (recovered) toast(t("已恢复上次未保存的草稿", "Recovered unsaved changes"));
editor.view.focus();
