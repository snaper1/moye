import assert from "node:assert/strict";
import { EditorState } from "@codemirror/state";
import { history, undo } from "@codemirror/commands";
import { formatMenu, formatChange } from "../src/format.mjs";
const en = (_, label) => label;
const commands = formatMenu(en, (label, key) => key.split(":")[1])
  .flatMap((row) => row.submenu ?? row)
  .filter((key) => typeof key === "string");
const examples = {
  paragraph: ["## note", "note"],
  bold: ["note", "**note**"],
  italic: ["note", "*note*"],
  strike: ["note", "~~note~~"],
  code: ["note", "`note`"],
  math: ["x", "$x$"],
  link: ["note", "[note](https://example.com)"],
  image: ["note", "![note](assets/image.png)"],
  bullet: ["one\ntwo", "- one\n- two"],
  number: ["one\ntwo", "1. one\n2. two"],
  task: ["one\n- [x] two", "- [ ] one\n- [x] two"],
  quote: ["one\ntwo", "> one\n> two"],
  fence: ["note", "```\nnote\n```"],
  equation: ["x", "$$\nx\n$$"],
  mermaid: ["flowchart LR", "\u0060\u0060\u0060mermaid\nflowchart LR\n```"],
  table: ["note", "note\n\n| A | B |\n| --- | --- |\n|   |   |\n\n"],
  rule: ["note", "note\n\n---\n\n"],
};
for (let n = 1; n <= 6; n++)
  examples["h" + n] = ["note", "#".repeat(n) + " note"];
assert.deepEqual(commands.sort(), Object.keys(examples).sort());
for (const key of commands) {
  const [doc, expected] = examples[key];
  let state = EditorState.create({
    doc,
    selection: { anchor: 0, head: doc.length },
    extensions: [history()],
  });
  state = state.update(formatChange(state, key, en)).state;
  assert.equal(state.doc.toString(), expected, key);
  undo({
    state,
    dispatch: (tr) => {
      state = tr.state;
    },
  });
  assert.equal(state.doc.toString(), doc);
  const blank = EditorState.create();
  blank.update(formatChange(blank, key, en));
}
console.log("23 format commands passed with selections, undo and empty lines");
