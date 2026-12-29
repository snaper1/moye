const {
  app,
  BrowserWindow,
  ipcMain,
  Menu,
  dialog,
  nativeTheme,
} = require("electron");
const path = require("node:path");
const fs = require("node:fs/promises");
const { createHash, randomUUID } = require("node:crypto");
if (process.env.MOYE_TEST_PROFILE)
  app.setPath("userData", process.env.MOYE_TEST_PROFILE);
const root = app.getPath("userData");
let win,
  active = null,
  baseline = null,
  folder = null,
  exit = false,
  dirty = false;
let config = { lang: "system", theme: "system", autosave: false };
const profile = (name) => path.join(root, name);
const md = /\.(md|markdown|mdown|txt)$/i;
const imageTypes = {
  ".png": "image/png",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
  ".avif": "image/avif",
};
const hash = (b) => createHash("sha256").update(b).digest("hex");
const ok = (file) => typeof file === "string" && md.test(file);
async function read(file) {
  try {
    return await fs.readFile(file);
  } catch (e) {
    if (e.code === "ENOENT") return null;
    throw e;
  }
}
async function atomic(file, bytes, expected) {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const temp = path.join(path.dirname(file), ".moye-" + randomUUID());
  try {
    const stat = await fs.stat(file).catch(() => null);
    await fs.writeFile(temp, bytes, {
      mode: stat ? stat.mode & 0o777 : 0o600,
      flag: "wx",
      flush: true,
    });
    if (expected !== undefined && (await digest(file)) !== expected)
      return false;
    await fs.rename(temp, file);
    return true;
  } finally {
    await fs.unlink(temp).catch(() => {});
  }
}
const digest = async (file) => {
  const b = await read(file);
  return b === null ? null : hash(b);
};
const zh = () =>
  config.lang === "zh" ||
  (config.lang === "system" && app.getLocale().startsWith("zh"));
const t = (a, b) => (zh() ? a : b);
const act = (name) => win?.webContents.send("action", name);
const filters = [
  { name: "Markdown", extensions: ["md", "markdown", "mdown", "txt"] },
];
function menus() {
  const item = (label, command, accelerator) => ({
    label,
    accelerator,
    click: () => act(command),
  });
  Menu.setApplicationMenu(
    Menu.buildFromTemplate([
      ...(process.platform === "darwin"
        ? [{ role: "appMenu", label: "Moye" }]
        : []),
      {
        label: t("文件", "File"),
        submenu: [
          item(t("新建", "New"), "new", "CmdOrCtrl+N"),
          item(t("打开…", "Open…"), "open", "CmdOrCtrl+O"),
          item(t("打开文件夹…", "Open Folder…"), "folder", "CmdOrCtrl+Shift+O"),
          item(t("保存", "Save"), "save", "CmdOrCtrl+S"),
          item(t("另存为…", "Save As…"), "saveAs", "CmdOrCtrl+Shift+S"),
          item(t("重命名…", "Rename…"), "rename"),
          { type: "separator" },
          {
            label: t("自动保存", "Autosave"),
            type: "checkbox",
            checked: config.autosave,
            click: () => act("autosave"),
          },
          item(t("关闭窗口", "Close Window"), "close", "CmdOrCtrl+W"),
        ],
      },
      {
        label: t("编辑", "Edit"),
        submenu: [
          item(t("撤销", "Undo"), "undo", "CmdOrCtrl+Z"),
          item(t("重做", "Redo"), "redo", "CmdOrCtrl+Shift+Z"),
          { type: "separator" },
          { role: "cut", label: t("剪切", "Cut") },
          { role: "copy", label: t("复制", "Copy") },
          { role: "paste", label: t("粘贴", "Paste") },
          item(t("查找与替换", "Find and Replace"), "find", "CmdOrCtrl+F"),
        ],
      },
      {
        label: t("格式", "Format"),
        submenu: [
          item(t("加粗", "Bold"), "bold", "CmdOrCtrl+B"),
          item(t("斜体", "Italic"), "italic", "CmdOrCtrl+I"),
          item(t("链接", "Link"), "link", "CmdOrCtrl+K"),
          item(t("插入表格", "Insert Table"), "table"),
        ],
      },
      {
        label: t("显示", "View"),
        submenu: [
          item(t("侧边栏", "Sidebar"), "sidebar", "CmdOrCtrl+Shift+L"),
          item(t("全文源码", "Source Mode"), "source", "CmdOrCtrl+/"),
          {
            label: t("主题", "Theme"),
            submenu: [
              ["system", t("跟随系统", "System")],
              ["light", t("浅色", "Light")],
              ["dark", t("深色", "Dark")],
            ].map(([k, label]) => item(label, "theme:" + k)),
          },
          {
            label: t("语言", "Language"),
            submenu: [
              item(t("跟随系统", "System"), "lang:system"),
              item("简体中文", "lang:zh"),
              item("English", "lang:en"),
            ],
          },
        ],
      },
    ]),
  );
}
let draftWrites = Promise.resolve();
const draftFile = profile("draft.json");
const writeDraft = (data) => {
  dirty = Boolean(data);
  const payload = data
    ? JSON.stringify({ ...data, active, baseline, folder })
    : null;
  draftWrites = draftWrites
    .catch(() => {})
    .then(async () => {
      if (data) await atomic(draftFile, payload);
      else
        await fs.unlink(draftFile).catch((e) => {
          if (e.code !== "ENOENT") throw e;
        });
    });
  return draftWrites;
};
let testIndex = 0;
async function ask(spec) {
  if (process.env.MOYE_TEST_CHOICES) {
    const choices = JSON.parse(process.env.MOYE_TEST_CHOICES);
    if (testIndex < choices.length) return choices[testIndex++];
  }
  return (await dialog.showMessageBox(win, spec)).response;
}
const handlers = {
  async start() {
    let draft = null;
    try {
      draft = JSON.parse(await fs.readFile(draftFile, "utf8"));
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
    }
    if (draft) {
      ({ active, baseline, folder } = draft);
      dirty = true;
    }
    if (!draft && process.env.MOYE_TEST_FILE)
      return {
        config,
        system: zh(),
        file: await handlers.open(process.env.MOYE_TEST_FILE),
        folder,
      };
    return { config, system: app.getLocale().startsWith("zh"), draft, folder };
  },
  async open(request) {
    if (request === null) {
      active = null;
      baseline = null;
      return { file: null, text: "" };
    }
    const file =
      request ??
      (await dialog.showOpenDialog(win, { properties: ["openFile"], filters }))
        .filePaths[0];
    if (!file) return null;
    if (
      !ok(file) ||
      (request &&
        file !== process.env.MOYE_TEST_FILE &&
        (!folder || !path.resolve(file).startsWith(folder + path.sep)))
    )
      throw Error("Unsupported file path");
    const bytes = await read(file);
    if (!bytes) throw Error("File does not exist");
    if (bytes.length > 24 * 1024 * 1024) throw Error("File is too large");
    const text = new TextDecoder("utf-8", {
      fatal: true,
      ignoreBOM: true,
    }).decode(bytes);
    active = file;
    baseline = hash(bytes);
    return { file, text };
  },
  async folder() {
    const picked =
      process.env.MOYE_TEST_FOLDER ??
      (await dialog.showOpenDialog(win, { properties: ["openDirectory"] }))
        .filePaths[0];
    if (picked) folder = path.resolve(picked);
    return picked ? folder : null;
  },
  async tree(dir) {
    if (
      !folder ||
      typeof dir !== "string" ||
      !(dir === folder || path.resolve(dir).startsWith(folder + path.sep))
    )
      return [];
    const info = await fs.readdir(dir, { withFileTypes: true });
    return info
      .filter(
        (x) =>
          !x.name.startsWith(".") &&
          (x.isDirectory() || (x.isFile() && ok(x.name))),
      )
      .map((x) => ({
        name: x.name,
        file: path.join(dir, x.name),
        dir: x.isDirectory(),
      }))
      .sort(
        (a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name),
      );
  },
  async save(text, as, auto) {
    let file = active;
    if (!file || as) {
      if (auto) return null;
      file = (
        await dialog.showSaveDialog(win, {
          defaultPath: active ?? "Untitled.md",
          filters,
        })
      ).filePath;
      if (!file) return null;
      if (!path.extname(file)) file += ".md";
    }
    let expected = await digest(file);
    if (file === active && expected !== baseline) {
      if (auto) return { conflict: true };
      const choice = await ask({
        type: "warning",
        message: t("磁盘上的文件已被修改", "The file changed on disk"),
        detail: t(
          "可保留磁盘版本并另存副本，或用当前编辑内容覆盖。",
          "Save a separate copy to keep both versions, or overwrite with your edits.",
        ),
        buttons: [
          t("取消", "Cancel"),
          t("另存为", "Save As"),
          t("覆盖", "Overwrite"),
        ],
        cancelId: 0,
        defaultId: 0,
      });
      if (choice === 0) return null;
      if (choice === 1) return handlers.save(text, true, false);
    }
    const bytes = Buffer.from(text, "utf8");
    if (!(await atomic(file, bytes, expected))) return { conflict: true };
    active = file;
    baseline = hash(bytes);
    return { file };
  },
  async rename(name) {
    if (
      !active ||
      typeof name !== "string" ||
      !name.trim() ||
      /[\\/:\x00-\x1f]/.test(name) ||
      name === "." ||
      name === ".."
    )
      throw Error("Invalid file name");
    const file = path.join(
      path.dirname(active),
      ok(name) ? name : name + ".md",
    );
    if (file === active) return { file };
    await fs.link(active, file);
    try {
      await fs.unlink(active);
    } catch (e) {
      await fs.unlink(file);
      throw e;
    }
    active = file;
    return { file };
  },
  draft: writeDraft,
  async paste(mime, bytes) {
    if (!active) return null;
    const ext = Object.keys(imageTypes).find((k) => imageTypes[k] === mime);
    if (!ext || bytes.byteLength > 24 * 1024 * 1024) return null;
    const asset = path.join(path.dirname(active), "assets");
    await fs.mkdir(asset, { recursive: true });
    if (!(await fs.lstat(asset)).isDirectory())
      throw Error("assets must be a local directory");
    const name = "image-" + randomUUID().slice(0, 12) + ext;
    await fs.writeFile(path.join(asset, name), Buffer.from(bytes), {
      flag: "wx",
    });
    return "assets/" + name;
  },
  async image(source) {
    if (!active || typeof source !== "string" || /^[a-z]+:|^\/\//i.test(source))
      return null;
    const file = path.resolve(path.dirname(active), decodeURIComponent(source));
    const type = imageTypes[path.extname(file).toLowerCase()];
    if (!type) return null;
    const stat = await fs.stat(file).catch(() => null);
    if (!stat?.isFile() || stat.size > 16 * 1024 * 1024) return null;
    return (
      "data:" + type + ";base64," + (await fs.readFile(file)).toString("base64")
    );
  },
  settings(next) {
    config = {
      lang: ["system", "zh", "en"].includes(next.lang) ? next.lang : "system",
      theme: ["system", "light", "dark"].includes(next.theme)
        ? next.theme
        : "system",
      autosave: Boolean(next.autosave),
    };
    nativeTheme.themeSource = config.theme;
    menus();
    return atomic(profile("settings.json"), JSON.stringify(config));
  },
  ask,
  async exit() {
    await draftWrites;
    exit = true;
    win.close();
  },
};
for (const [name, handler] of Object.entries(handlers))
  ipcMain.handle(name, (e, ...args) => {
    if (
      e.sender !== win?.webContents ||
      e.senderFrame !== win.webContents.mainFrame
    )
      throw Error("Unknown sender");
    return handler(...args);
  });
app.whenReady().then(async () => {
  try {
    config = {
      ...config,
      ...JSON.parse(await fs.readFile(profile("settings.json"), "utf8")),
    };
  } catch {}
  nativeTheme.themeSource = config.theme;
  win = new BrowserWindow({
    width: 1220,
    height: 870,
    minWidth: 675,
    minHeight: 480,
    backgroundColor: nativeTheme.shouldUseDarkColors ? "#191917" : "#faf9f6",
    title: "Moye",
    titleBarStyle: process.platform === "darwin" ? "hiddenInset" : "default",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  menus();
  win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
  win.webContents.on("will-navigate", (e) => e.preventDefault());
  win.webContents.session.setPermissionRequestHandler((_wc, _permission, cb) =>
    cb(false),
  );
  win.on("close", (e) => {
    if (!exit) {
      e.preventDefault();
      act("close");
    }
  });
  app.on("before-quit", (e) => {
    if (!exit && win && !win.isDestroyed()) {
      e.preventDefault();
      act("close");
    }
  });
  await win.loadFile(path.join(__dirname, "index.html"));
});
app.on("window-all-closed", () => app.quit());
