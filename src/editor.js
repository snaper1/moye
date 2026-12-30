import {
  EditorState,
  StateField,
  StateEffect,
  Compartment,
  EditorSelection,
  Transaction,
  Prec,
} from "@codemirror/state";
import {
  EditorView,
  Decoration,
  WidgetType,
  keymap,
  placeholder,
} from "@codemirror/view";
import {
  defaultKeymap,
  history,
  historyKeymap,
  invertedEffects,
} from "@codemirror/commands";
import {
  search,
  searchKeymap,
  openSearchPanel,
  closeSearchPanel,
  searchPanelOpen,
} from "@codemirror/search";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { GFM } from "@lezer/markdown";
import { languages } from "@codemirror/language-data";
import {
  syntaxTree,
  syntaxHighlighting,
  HighlightStyle,
  ensureSyntaxTree,
} from "@codemirror/language";
import { tags } from "@lezer/highlight";
import katex from "katex";
import "katex/dist/katex.min.css";

const eolEffect = StateEffect.define();
const eolPattern = /\r\n|\r|\n/g;
export const normalized = (text) => text.replace(eolPattern, "\n");
const terminators = (text) =>
  Array.from(text.matchAll(eolPattern), (m) => m[0]);
const encode = (doc, ends, bom) =>
  (bom ? "\ufeff" : "") +
  doc.toString().replace(/\n/g, () => ends.shift() ?? "\n");
const endings = StateField.define({
  create: () => [],
  update(old, tr) {
    const override = tr.effects.find((e) => e.is(eolEffect));
    if (override) return override.value;
    if (!tr.docChanged) return old;
    const result = [];
    const preferred = old[0] ?? "\n";
    let position = 0;
    tr.changes.iterChanges((from, to, _a, _b, inserted) => {
      const start = tr.startState.doc.lineAt(from).number - 1;
      result.push(...old.slice(position, start));
      for (let i = 1; i < inserted.lines; i++) result.push(preferred);
      position = tr.startState.doc.lineAt(to).number - 1;
    });
    return result.concat(old.slice(position));
  },
});
const restoreEndings = invertedEffects.of((tr) =>
  tr.docChanged ? [eolEffect.of(tr.startState.field(endings))] : [],
);
const visual = StateEffect.define();
let widgetID = 0;
let mermaidQueue = Promise.resolve();
const escapePipes = (text) => text.replace(/(?<!\\)\|/g, "\\|");
function cells(line) {
  const first = line.indexOf("|"),
    last = line.lastIndexOf("|");
  const parts = [];
  let start = first >= 0 && !line.slice(0, first).trim() ? first + 1 : 0;
  const end = last >= 0 && !line.slice(last + 1).trim() ? last : line.length;
  for (let i = start; i <= end; i++) {
    if (i === end || (line[i] === "|" && line[i - 1] !== "\\")) {
      const orig = line.slice(start, i),
        value = orig.trim();
      const blank = orig.length - value.length;
      const left = value ? orig.indexOf(value) : Math.ceil(blank / 2);
      parts.push({
        value,
        from: start + left,
        to: start + left + value.length,
      });
      start = i + 1;
    }
  }
  return parts;
}
function element(tag, cls, text) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = text;
  return node;
}
function stopButton(label, action) {
  const b = element("button", "", label);
  b.type = "button";
  b.onmousedown = (e) => e.preventDefault();
  b.onclick = action;
  return b;
}
function selectionTouches(state, from, to) {
  return state.selection.ranges.some((r) => r.from <= to && r.to >= from);
}
export function mountEditor(parent, hooks) {
  let bom = false,
    source = false,
    composing = false,
    tableTyping = false,
    tableSource = null,
    showLang = hooks.t;
  const phrases = new Compartment();
  const redraw = () => {
    if (!composing && !tableTyping) view.dispatch({ effects: visual.of(null) });
  };
  class Render extends WidgetType {
    constructor(kind, data) {
      super();
      this.kind = kind;
      this.data = data;
    }
    eq(other) {
      return (
        this.kind === other.kind &&
        JSON.stringify(this.data) === JSON.stringify(other.data)
      );
    }
    toDOM(view) {
      const { value, from, to } = this.data;
      const box = element(
        this.kind === "math" ? "span" : "div",
        "render " + this.kind,
      );
      if (this.kind === "table") return renderTable(view, this.data);
      if (this.kind === "task") {
        const input = document.createElement("input");
        input.type = "checkbox";
        input.checked = value.toLowerCase().includes("x");
        input.setAttribute("aria-label", showLang("完成任务", "Complete task"));
        input.onchange = () =>
          view.dispatch({
            changes: {
              from: from + 1,
              to: from + 2,
              insert: input.checked ? "x" : " ",
            },
            annotations: Transaction.userEvent.of("input"),
          });
        box.append(input);
      }
      if (this.kind === "math" || this.kind === "equation") {
        try {
          katex.render(value, box, {
            displayMode: this.kind === "equation",
            throwOnError: true,
            trust: false,
            maxExpand: 200,
            maxSize: 20,
          });
        } catch {
          box.textContent = value;
          box.classList.add("invalid");
        }
      }
      if (this.kind === "image") {
        const img = element("img");
        img.alt = this.data.alt;
        hooks
          .image(value)
          .then((url) => {
            if (url) img.src = url;
            else box.textContent = this.data.alt || value;
          })
          .catch(() => (box.textContent = value));
        box.append(img);
      }
      if (this.kind === "rule") box.append(element("hr"));
      if (this.kind === "mermaid") {
        const id = "moye-diagram-" + ++widgetID;
        box.textContent = showLang("正在绘制图表…", "Rendering diagram…");
        mermaidQueue = mermaidQueue
          .catch(() => {})
          .then(async () => {
            if (!box.isConnected) return;
            const { default: mermaid } = await import("mermaid");
            mermaid.initialize({
              startOnLoad: false,
              theme: "neutral",
              securityLevel: "strict",
              htmlLabels: false,
              flowchart: { htmlLabels: false },
              maxTextSize: 20000,
              suppressErrorRendering: true,
            });
            try {
              const { svg } = await mermaid.render(id, value);
              const parsed = new DOMParser().parseFromString(
                svg,
                "image/svg+xml",
              );
              parsed
                .querySelectorAll("script,foreignObject,iframe,image")
                .forEach((n) => n.remove());
              const svgNode = parsed.documentElement;
              for (const node of [svgNode, ...svgNode.querySelectorAll("*")])
                for (const a of [...node.attributes]) {
                  if (
                    a.name.startsWith("on") ||
                    (a.localName === "href" && !a.value.startsWith("#"))
                  )
                    node.removeAttributeNode(a);
                }
              box.replaceChildren(document.importNode(svgNode, true));
            } catch {
              box.textContent = value;
              box.classList.add("invalid");
            }
          })
          .catch(() => {
            box.textContent = value;
          });
      }
      if (["equation", "mermaid", "image", "rule"].includes(this.kind)) {
        box.ondblclick = () => {
          view.dispatch({ selection: { anchor: Math.min(from + 1, to) } });
          view.focus();
        };
      }
      return box;
    }
  }
  function renderTable(view, { from, to, value }) {
    const box = element("div", "render grid");
    const rows = value.split("\n");
    const offsets = [];
    let pos = from;
    for (const row of rows) {
      offsets.push(pos);
      pos += row.length + 1;
    }
    const data = rows.map(cells);
    const align = data[1].map((c) =>
      c.value.endsWith(":")
        ? c.value.startsWith(":")
          ? "center"
          : "right"
        : "left",
    );
    let row = 0,
      col = 0,
      focused = null;
    let originalTo = to;
    const actions = element("div", "grid-tools");
    function current() {
      return view.state.doc.sliceString(from, originalTo).split("\n");
    }
    function replace(next) {
      tableTyping = false;
      view.dispatch({
        changes: { from, to: originalTo, insert: next },
        selection: {
          anchor: Math.min(
            view.state.doc.length - originalTo + from + next.length,
            from,
          ),
        },
        annotations: Transaction.userEvent.of("input"),
      });
      view.focus();
    }
    function rebuild(operation) {
      const snapshot = current();
      const values = snapshot.map((line) => cells(line).map((c) => c.value));
      operation(values);
      replace(values.map((r) => "| " + r.join(" | ") + " |").join("\n"));
    }
    function editRow(add) {
      const snapshot = current(),
        r = Math.min(row, snapshot.length - 1);
      const offset =
        from + snapshot.slice(0, r).reduce((sum, s) => sum + s.length + 1, 0);
      if (add) {
        const after = Math.max(1, r);
        const point =
          from +
          snapshot
            .slice(0, after + 1)
            .reduce((sum, s) => sum + s.length + 1, 0) -
          1;
        tableTyping = false;
        view.dispatch({
          changes: {
            from: point,
            insert: "\n| " + Array(align.length).fill(" ").join(" | ") + " |",
          },
          annotations: Transaction.userEvent.of("input"),
        });
      } else if (r >= 2) {
        tableTyping = false;
        view.dispatch({
          changes: { from: offset - 1, to: offset + snapshot[r].length },
          annotations: Transaction.userEvent.of("delete"),
        });
      }
      view.focus();
    }
    const command = (a, b, fn) =>
      actions.append(stopButton(showLang(a, b), fn));
    command("加行", "+ Row", () => editRow(true));
    command("删行", "− Row", () => editRow(false));
    command("加列", "+ Column", () =>
      rebuild((matrix) =>
        matrix.forEach((r, i) => r.splice(col + 1, 0, i === 1 ? "---" : "")),
      ),
    );
    command("删列", "− Column", () => {
      if (align.length > 1)
        rebuild((matrix) => matrix.forEach((r) => r.splice(col, 1)));
    });
    const select = element("select");
    select.setAttribute("aria-label", showLang("列对齐", "Column alignment"));
    for (const [v, a, b] of [
      ["left", "左对齐", "Align left"],
      ["center", "居中", "Align center"],
      ["right", "右对齐", "Align right"],
    ]) {
      const o = element("option", "", showLang(a, b));
      o.value = v;
      select.append(o);
    }
    select.onchange = () =>
      rebuild((matrix) => {
        matrix[1][col] = { left: ":---", center: ":---:", right: "---:" }[
          select.value
        ];
      });
    actions.append(select);
    command("源码", "Source", () => {
      tableSource = from;
      tableTyping = false;
      view.dispatch({ selection: { anchor: from }, effects: visual.of(null) });
      view.focus();
    });
    select.value = align[0];
    box.append(actions);
    const table = element("table");
    const inputs = [];
    for (let r = 0; r < data.length; r++) {
      if (r === 1) continue;
      const tr = table.insertRow();
      for (let c = 0; c < align.length; c++) {
        const cell = r === 0 ? element("th") : element("td");
        tr.append(cell);
        const input = element("input");
        input.value = (data[r][c]?.value ?? "").replace(/\\\|/g, "|");
        input.style.textAlign = align[c];
        input.setAttribute(
          "aria-label",
          showLang("单元格", "Cell") +
            " " +
            (r === 0 ? 1 : r) +
            " / " +
            (c + 1),
        );
        input.onfocus = () => {
          focused = input;
          row = r;
          col = c;
          select.value = align[c];
          tableTyping = true;
          box.classList.add("editing");
        };
        const commit = () => {
          const snapshot = current(),
            line = snapshot[r],
            existing = line && cells(line)[c];
          if (!existing) return;
          const text = escapePipes(input.value);
          if (text === existing.value) return;
          const start =
            from +
            snapshot.slice(0, r).reduce((sum, s) => sum + s.length + 1, 0);
          const delta = text.length - (existing.to - existing.from);
          view.dispatch({
            changes: {
              from: start + existing.from,
              to: start + existing.to,
              insert: text,
            },
            annotations: Transaction.userEvent.of("input.type"),
          });
          originalTo += delta;
        };
        input.oninput = (e) => {
          if (!e.isComposing) commit();
        };
        input.addEventListener("compositionend", commit);
        input.onblur = () => {
          focused = null;
        };
        input.onkeydown = (e) => {
          if (e.isComposing) return;
          if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
            e.preventDefault();
            tableTyping = false;
            hooks.action(e.shiftKey ? "redo" : "undo");
            view.focus();
          }
          if (e.key === "Enter" || e.key === "Escape") {
            e.preventDefault();
            tableTyping = false;
            view.focus();
            redraw();
          }
          if (e.key === "Tab") {
            const target =
              inputs[inputs.indexOf(input) + (e.shiftKey ? -1 : 1)];
            if (target) {
              e.preventDefault();
              target.focus();
              target.select();
            } else if (!e.shiftKey) {
              e.preventDefault();
              editRow(true);
            }
          }
        };
        cell.append(input);
        inputs.push(input);
      }
    }
    box.onfocusout = () =>
      queueMicrotask(() => {
        if (!box.isConnected || box.contains(document.activeElement)) return;
        if (!focused) {
          tableTyping = false;
          redraw();
        }
      });
    box.append(table);
    return box;
  }
  function build(state) {
    if (source) return Decoration.none;
    const decorations = [],
      blocks = [];
    const push = (decor, from, to = from) =>
      decorations.push(decor.range(from, to));
    const mark = (cls, from, to) => {
      if (from < to) push(Decoration.mark({ class: cls }), from, to);
    };
    const hide = (from, to) => {
      if (from < to) push(Decoration.replace({}), from, to);
    };
    const replace = (kind, from, to, value, block = false, extra = {}) => {
      push(
        Decoration.replace({
          block,
          widget: new Render(kind, { from, to, value, ...extra }),
        }),
        from,
        to,
      );
      if (block) blocks.push([from, to]);
    };
    const doc = state.doc;
    const tree = ensureSyntaxTree(state, doc.length, 25) ?? syntaxTree(state);
    tree.iterate({
      enter(node) {
        const { name, from, to } = node;
        const line = doc.lineAt(from);
        const value = doc.sliceString(from, to);
        switch (name) {
          case "Table":
            if (tableSource === from && selectionTouches(state, from, to)) {
              mark("raw-table", from, to);
              return false;
            }
            if (tableSource === from) tableSource = null;
            replace("table", from, to, value, true, {
              locale: showLang("zh", "en"),
            });
            return false;
          case "FencedCode": {
            const lang = line.text
              .match(/^\s*(?:`{3,}|~{3,})\s*(\S+)/)?.[1]
              ?.toLowerCase();
            if (lang === "mermaid" && !selectionTouches(state, from, to)) {
              replace(
                "mermaid",
                from,
                to,
                value.split("\n").slice(1, -1).join("\n"),
                true,
              );
              return false;
            }
            const last = doc.lineAt(to).number;
            for (let n = line.number; n <= last; n++) {
              const start = n === line.number ? " code-start" : "";
              const end = n === last ? " code-end" : "";
              push(
                Decoration.line({ class: "code-line" + start + end }),
                doc.line(n).from,
              );
            }
            break;
          }
          case "CodeMark":
            if (!selectionTouches(state, from, to)) hide(from, to);
            break;
          case "TaskMarker":
            push(Decoration.line({ class: "task-line" }), line.from);
            replace("task", from, to, value, false, {
              locale: showLang("zh", "en"),
            });
            return false;
          case "HorizontalRule":
            if (!selectionTouches(state, from, to))
              replace("rule", from, to, value, true);
            return false;
          case "Image": {
            const match = value.match(
              /^!\[(.*?)\]\((?:<([^>]+)>|([^\s)]+))(?:\s+["'].*?["'])?\)$/,
            );
            if (
              match &&
              line.from === from &&
              line.to === to &&
              !selectionTouches(state, from, to)
            ) {
              replace("image", from, to, match[2] || match[3], true, {
                alt: match[1],
                file: hooks.file(),
              });
              return false;
            }
            break;
          }
          case "Blockquote":
            for (let n = line.number; n <= doc.lineAt(to).number; n++)
              push(Decoration.line({ class: "quote-line" }), doc.line(n).from);
            break;
          case "QuoteMark":
            if (!selectionTouches(state, line.from, line.to))
              hide(from, to + (doc.sliceString(to, to + 1) === " " ? 1 : 0));
            break;
          case "ListMark":
            if (
              value.length === 1 &&
              !selectionTouches(state, line.from, line.to)
            ) {
              const bullet = new (class extends WidgetType {
                toDOM() {
                  return element("span", "bullet", "•");
                }
              })();
              push(Decoration.replace({ widget: bullet }), from, to);
            }
            break;
          case "Emphasis":
          case "StrongEmphasis":
          case "Strikethrough":
          case "InlineCode":
          case "Link": {
            mark(
              {
                Emphasis: "emphasis",
                StrongEmphasis: "strong",
                Strikethrough: "strike",
                InlineCode: "inline-code",
                Link: "md-link",
              }[name],
              from,
              to,
            );
            if (!selectionTouches(state, from, to)) {
              if (name === "Link" && value.includes("](")) {
                hide(from, from + 1);
                hide(from + value.indexOf("]("), to);
              } else if (name !== "Link") {
                const delimiter =
                  name === "StrongEmphasis" || name === "Strikethrough"
                    ? 2
                    : name === "InlineCode"
                      ? value.match(/^`+/)[0].length
                      : 1;
                hide(from, from + delimiter);
                hide(to - delimiter, to);
              }
            }
            if (name === "InlineCode" || name === "Link") return false;
            break;
          }
          default:
            if (/^ATXHeading[1-6]$/.test(name)) {
              push(
                Decoration.line({ class: "heading h" + name.at(-1) }),
                line.from,
              );
              if (name === "ATXHeading2") mark("section-title", from, to);
              const prefix = value.match(/^\s*#{1,6}[ \t]+/);
              if (prefix && !selectionTouches(state, line.from, line.to))
                hide(from, from + prefix[0].length);
            }
        }
      },
    });
    for (let n = 1; n <= doc.lines; n++) {
      const line = doc.line(n);
      if (
        blocks.some(([a, b]) => line.from >= a && line.from < b) ||
        /Code/.test(
          tree.resolveInner(Math.min(line.from + 1, line.to), 1).type.name,
        ) ||
        tree.resolve(line.from, 1).name === "FencedCode"
      )
        continue;
      if (!line.length)
        push(Decoration.line({ class: "paragraph-gap" }), line.from);
      if (line.text.trim() === "$$") {
        let end = n + 1;
        while (end <= doc.lines && doc.line(end).text.trim() !== "$$") end++;
        if (end <= doc.lines) {
          const to = doc.line(end).to;
          if (!selectionTouches(state, line.from, to))
            replace(
              "equation",
              line.from,
              to,
              doc.sliceString(line.to + 1, doc.line(end).from - 1),
              true,
            );
          n = end;
          continue;
        }
      }
      for (const m of line.text.matchAll(
        /(?<![\\$`])\$([^$\s](?:[^$]*?[^$\s])?)\$(?!\$)/g,
      )) {
        const from = line.from + m.index,
          to = from + m[0].length;
        if (
          !selectionTouches(state, from, to) &&
          !["InlineCode", "CodeText", "URL"].includes(
            tree.resolveInner(from + 1, 1).name,
          )
        )
          replace("math", from, to, m[1]);
      }
    }
    return Decoration.set(decorations, true);
  }
  const field = StateField.define({
    create: build,
    update(value, tr) {
      if (composing || tableTyping) return value.map(tr.changes);
      if (tr.docChanged || tr.selection || tr.effects.some((e) => e.is(visual)))
        return build(tr.state);
      return value;
    },
    provide: (f) => EditorView.decorations.from(f),
  });
  const style = HighlightStyle.define([
    { tag: tags.keyword, class: "token-keyword" },
    { tag: [tags.string, tags.regexp], class: "token-string" },
    { tag: [tags.number, tags.bool], class: "token-number" },
    { tag: tags.comment, class: "token-comment" },
    {
      tag: [tags.function(tags.variableName), tags.function(tags.propertyName)],
      class: "token-function",
    },
  ]);
  function options(doc) {
    return {
      doc,
      extensions: [
        endings,
        restoreEndings,
        history(),
        markdown({
          base: markdownLanguage,
          extensions: [GFM],
          codeLanguages: languages,
        }),
        syntaxHighlighting(style),
        field,
        search({ top: true }),
        phrases.of(EditorState.phrases.of(hooks.phrases())),
        EditorView.lineWrapping,
        EditorView.contentAttributes.of({
          "aria-label": "Markdown",
          spellcheck: "false",
        }),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) hooks.change();
          if (u.docChanged || u.selectionSet) hooks.position(u.state);
        }),
        EditorView.domEventHandlers({
          compositionstart() {
            composing = true;
          },
          compositionend() {
            composing = false;
            setTimeout(redraw, 0);
          },
          keydown(e, v) {
            if (e.key === "Backspace" && !source && !e.isComposing) {
              const r = v.state.selection.main,
                line = v.state.doc.lineAt(r.from);
              if (
                r.empty &&
                r.from === line.from &&
                line.number > 1 &&
                ancestors(
                  syntaxTree(v.state).resolve(
                    v.state.doc.line(line.number - 1).to,
                    -1,
                  ),
                ).includes("Table")
              )
                return true;
            }
          },
          paste(e) {
            const file = [...(e.clipboardData?.items ?? [])]
              .find((i) => i.kind === "file" && i.type.startsWith("image/"))
              ?.getAsFile();
            if (file) {
              e.preventDefault();
              hooks.paste(file);
              return true;
            }
          },
        }),
        Prec.high(
          keymap.of([...searchKeymap, ...historyKeymap, ...defaultKeymap]),
        ),
      ],
    };
  }
  const ancestors = (node) => {
    const names = [];
    while (node) {
      names.push(node.name);
      node = node.parent;
    }
    return names;
  };
  const view = new EditorView({
    parent,
    state: EditorState.create(options("")),
  });
  return {
    view,
    redraw,
    load(text) {
      bom = text.startsWith("\ufeff");
      const raw = bom ? text.slice(1) : text;
      composing = tableTyping = false;
      tableSource = null;
      view.setState(EditorState.create(options(normalized(raw))));
      view.dispatch({
        effects: eolEffect.of(terminators(raw)),
        annotations: Transaction.addToHistory.of(false),
      });
    },
    text: () => encode(view.state.doc, [...view.state.field(endings)], bom),
    translate() {
      const searching = searchPanelOpen(view.state);
      if (searching) closeSearchPanel(view);
      view.dispatch({
        effects: [
          phrases.reconfigure(EditorState.phrases.of(hooks.phrases())),
          visual.of(null),
        ],
        annotations: Transaction.addToHistory.of(false),
      });
      if (searching) openSearchPanel(view);
    },
    toggle() {
      source = !source;
      tableTyping = false;
      tableSource = null;
      redraw();
      view.focus();
      return source;
    },
    find: () => openSearchPanel(view),
    jump(pos) {
      view.dispatch({
        selection: { anchor: pos },
        effects: EditorView.scrollIntoView(pos, { y: "start", yMargin: 35 }),
      });
      view.focus();
    },
    insert(value, left = "", right = "") {
      const r = view.state.selection.main,
        middle = view.state.sliceDoc(r.from, r.to) || value;
      view.dispatch({
        changes: { from: r.from, to: r.to, insert: left + middle + right },
        selection: {
          anchor: r.from + left.length,
          head: r.from + left.length + middle.length,
        },
        annotations: Transaction.userEvent.of("input"),
      });
      view.focus();
    },
  };
}
