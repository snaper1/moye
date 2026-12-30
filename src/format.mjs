// The native menu and the editor use the same command identifiers.
export function formatMenu(t, item) {
  const entry = (key, zh, en, shortcut) =>
    item(t(zh, en), "format:" + key, shortcut && "CmdOrCtrl+" + shortcut);
  const separator = { type: "separator" };
  return [
    entry("paragraph", "正文", "Paragraph", "0"),
    {
      label: t("标题", "Headings"),
      submenu: Array.from({ length: 6 }, (_, i) =>
        entry(
          "h" + (i + 1),
          i + 1 + " 级标题",
          "Heading " + (i + 1),
          String(i + 1),
        ),
      ),
    },
    separator,
    entry("bold", "加粗", "Bold", "B"),
    entry("italic", "斜体", "Italic", "I"),
    entry("strike", "删除线", "Strikethrough", "Shift+X"),
    entry("code", "行内代码", "Inline Code", "E"),
    entry("math", "行内公式", "Inline Math", "Shift+M"),
    entry("link", "链接", "Link", "K"),
    entry("image", "图片", "Image", "Shift+I"),
    separator,
    entry("bullet", "无序列表", "Bulleted List", "Shift+8"),
    entry("number", "有序列表", "Numbered List", "Shift+7"),
    entry("task", "任务列表", "Task List", "Shift+9"),
    entry("quote", "引用", "Block Quote", "Shift+."),
    separator,
    entry("fence", "代码块", "Code Block", "Alt+C"),
    entry("equation", "公式块", "Math Block", "Alt+M"),
    entry("mermaid", "Mermaid 图表", "Mermaid Diagram"),
    entry("table", "插入表格", "Insert Table", "Alt+T"),
    entry("rule", "分割线", "Horizontal Rule"),
  ];
}

export function formatChange(state, key, t) {
  const {
    doc,
    selection: { main: r },
  } = state;
  const { from, to } = r;
  const first = doc.lineAt(from),
    last = doc.lineAt(Math.max(from, to - 1));
  const selected = state.sliceDoc(from, to);
  const marker = {
    bold: "**",
    italic: "*",
    strike: "~~",
    code: "`",
    math: "$",
  }[key];
  if (marker) {
    const matches =
      from >= marker.length &&
      state.sliceDoc(from - marker.length, from) === marker &&
      state.sliceDoc(to, to + marker.length) === marker;
    if (
      matches &&
      !(
        key === "italic" && state.sliceDoc(Math.max(0, from - 2), from) === "**"
      )
    ) {
      return {
        changes: [
          { from: from - marker.length, to: from },
          { from: to, to: to + marker.length },
        ],
      };
    }
  }
  const wrap = (left, right, placeholder) => {
    const anchor = from + left.length;
    const changes = r.empty
      ? { from, insert: left + placeholder + right }
      : [
          { from, insert: left },
          { from: to, insert: right },
        ];
    return {
      changes,
      selection: { anchor, head: anchor + (selected || placeholder).length },
    };
  };
  if (marker)
    return wrap(
      marker,
      marker,
      key === "math" ? "x^2" : key === "code" ? "code" : t("文字", "text"),
    );
  if (key === "link")
    return wrap("[", "](https://example.com)", t("链接", "link"));
  if (key === "image")
    return wrap("![", "](assets/image.png)", t("图片说明", "image"));
  if (["fence", "equation", "mermaid"].includes(key)) {
    const fence = key === "equation" ? "$$" : "```";
    const language = key === "mermaid" ? "mermaid" : "";
    return wrap(
      (from === first.from ? "" : "\n") + fence + language + "\n",
      "\n" + fence + (to === doc.lineAt(to).to ? "" : "\n"),
      {
        fence: "code",
        equation: "x^2 + y^2 = r^2",
        mermaid: "flowchart LR\n  A --> B",
      }[key],
    );
  }
  if (key === "table" || key === "rule") {
    const block =
      key === "table" ? "| A | B |\n| --- | --- |\n|   |   |" : "---";
    const at = last.to,
      insert = (last.length ? "\n\n" : "") + block + "\n\n";
    return {
      changes: { from: at, insert },
      selection: { anchor: at + insert.length },
    };
  }
  const heading = /^h[1-6]$/.test(key);
  const prefixes = {
    paragraph: "",
    quote: "> ",
    task: "- [ ] ",
    bullet: "- ",
    number: "1. ",
  };
  if (!heading && !Object.hasOwn(prefixes, key)) return;
  const changes = [];
  let index = 1;
  for (let n = first.number; n <= last.number; n++) {
    const line = doc.line(n);
    if (!line.text.trim() && first.number !== last.number) continue;
    const old = line.text.match(
      /^(\s*)(#{1,6}\s+|> ?|[-*+]\s+(?:\[[ xX]\]\s+)?|\d+[.)]\s+)?/,
    );
    const pos = line.from + old[1].length;
    const prefix = old[2] || "";
    let insert = heading
      ? "#".repeat(+key[1]) + " "
      : key === "number"
        ? index++ + ". "
        : prefixes[key];
    if (key === "task" && /\[[xX]\]/.test(prefix)) insert = "- [x] ";
    changes.push({ from: pos, to: pos + prefix.length, insert });
  }
  return {
    changes,
    selection: r.empty
      ? {
          anchor:
            Math.max(from, changes[0].to) +
            changes[0].insert.length -
            (changes[0].to - changes[0].from),
        }
      : undefined,
  };
}
