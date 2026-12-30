# Moye

Moye is a local Markdown editor for Apple Silicon Macs. It uses Electron, CodeMirror 6, Lezer Markdown, KaTeX and Mermaid. The editor, fonts, syntax parsers and diagram code ship with the app. Writing, saving and rendering work offline.

## Install and open

Download the arm64 ZIP, extract it with Archive Utility and move `Moye.app` to Applications. Use File → Open to select a Markdown document, or File → Open Folder to browse a folder in the sidebar. Use the File menu to switch documents.

The development package uses an ad hoc signature. Apple notarization requires a Developer ID certificate and notarization credentials. A downloaded development package may be blocked by Gatekeeper. Building locally with the commands below produces an app you can sign on your own Mac.

## Writing

Moye keeps one editable source document. Formatting appears in the same editor and expands near the caret. The bottom bar toggles full source mode. Switch the sidebar between Files and Outline, then click a heading to jump to it. Use View → Theme or the in-window Themes picker to select a preset. Light is the default. View → Language defaults to the system language.

Click a table cell to edit it. Tab moves forward and Shift+Tab moves backward. The toolbar adds or removes rows or columns, changes column alignment, or shows that table's source. Column and alignment changes can reformat that table. Cell and row changes preserve the rest of the document.

Paste a supported bitmap to create a file in an `assets` folder beside the current Markdown document. The inserted reference uses a relative path. Save an untitled document first to give the image a destination.

## Themes

Moye includes nine offline light presets: Light, Cursor Style, Claudette, Esther Paper, GitHub, Newsprint, Whitey, Vue, and Lapis. The presets are implemented for Moye and take inspiration from the [Typora Theme Gallery](https://theme.typora.io/). Click the small split circle in the upper right to compare miniature documents. Click a card to apply its layout. Escape or a click outside the panel dismisses it. The previews use the same heading, quotation and inline styles as the editor. Theme changes apply immediately, retain the open document and its undo history, and persist across restarts. Older dark and system theme settings map to Light.

Light is Moye’s default design. The other layouts adapt these gallery references to CodeMirror.

| Reference | Document design |
| --- | --- |
| [Cursor Style](https://theme.typora.io/theme/cursor-style/) | Wide Inter column, light headings, Garamond quotations and fine code borders |
| [Claudette](https://theme.typora.io/theme/claudette/) | Warm ivory sidebar, white writing area, Source Serif 4 headings, terracotta accents and fine rules |
| [Esther Paper](https://theme.typora.io/theme/Esther-Inspired/) | Spaced headings, two-color markers, quotation cards and window-style code blocks |
| [GitHub](https://theme.typora.io/theme/Github/) | System sans with Open Sans fallback, ruled headings, striped tables and neutral quotes |
| [Newsprint](https://theme.typora.io/theme/Newsprint/) | Narrow PT Serif column, inset quotations and horizontal table rules |
| [Whitey](https://theme.typora.io/theme/Whitey/) | Centered Vollkorn headings, short section rules and italic subheadings |
| [Vue](https://theme.typora.io/theme/Vue/) | Neutral gray sidebar, white canvas and green accents on links and quote rules |
| [Lapis](https://theme.typora.io/theme/Lapis/) | Centered blue titles, filled section labels and Cantarell body text |

Additional references include the [default theme sources](https://github.com/typora/typora-default-themes) and [Claudette screenshots](https://github.com/CookPiu/typora-theme-claudette). Latin font subsets ship locally via Fontsource with licenses in the build’s `licenses` directory. Chinese type uses system fonts, so exact glyphs and line breaks vary by machine.

## Sample document and formatting

Open [海边手记.md](examples/海边手记.md) with its adjacent `assets` folder to compare all nine themes on the same bilingual field journal. It includes all six heading levels, inline styles, quotes, ordered and unordered lists, tasks, a table with three alignments, a rule, math, JavaScript, Mermaid and a local image. The editor, header and status bar share one continuous background. The narrow strip on each preview shows the sidebar color.

The native **Format** menu works on the current selection or line. Select several lines to convert a list or apply headings in one undo step. Paragraph removes a leading block marker. Link and Image insert Markdown templates with editable destinations. Paste a bitmap to create a local image file automatically. Tables and horizontal rules are inserted after the current line. Hover over a table or focus a cell to reveal its tools.

## Shortcuts

| Shortcut | Action |
| --- | --- |
| ⌘N / ⌘O | New / Open |
| ⇧⌘O | Open Folder |
| ⌘S / ⇧⌘S | Save / Save As |
| ⌘F | Find and Replace |
| ⌘Z / ⇧⌘Z | Undo / Redo |
| ⌘B / ⌘I / ⌘K | Bold / Italic / Insert Link |
| ⌘0 / ⌘1–6 | Paragraph / Headings 1–6 |
| ⇧⌘X / ⌘E / ⇧⌘M | Strikethrough / Inline Code / Inline Math |
| ⇧⌘I | Image template |
| ⇧⌘7 / ⇧⌘8 / ⇧⌘9 | Numbered / Bulleted / Task List |
| ⇧⌘. | Block Quote |
| ⌥⌘C / ⌥⌘M / ⌥⌘T | Code Block / Math Block / Table |
| ⌘/ | Toggle Source Mode |
| ⇧⌘L | Toggle Sidebar |
| ⌘W | Close Window |

## Files and recovery

Moye reads UTF-8 files and retains a UTF-8 BOM when present. It tracks line endings per line, including mixed LF, CRLF and CR. New line breaks use the document's first newline convention. Changes are written through a sibling temporary file. A content hash detects disk edits and the save dialog offers cancellation, a separate copy, or an explicit overwrite. Optional autosave applies to existing files and pauses on conflict.

Dirty content is checkpointed around every 500 ms in the app's user data directory. On restart, the last checkpoint is recovered along with its original disk hash. Closing with changes prompts to save, discard or cancel.

## Build and test

Use Node.js 24 and npm on an Apple Silicon Mac.

```sh
npm ci
npm run build
npm start
npm test
npm run package
codesign --force --deep --sign - release/Moye-darwin-arm64/Moye.app
codesign --verify --deep --strict release/Moye-darwin-arm64/Moye.app
```

The app is at `release/Moye-darwin-arm64/Moye.app`. The packaging script accepts `MOYE_ELECTRON_ZIPS` as a directory containing the official Electron distribution archives for offline packaging. The app itself needs no network access.

To run the same tests against the packaged app:

```sh
MOYE_APP_BINARY=1 \
MOYE_ELECTRON_BINARY="$PWD/release/Moye-darwin-arm64/Moye.app/Contents/MacOS/Moye" \
node test/e2e.mjs
```

The tests create their own notes and profiles under `test-output/`. They capture all nine light presets, the theme picker, and the Chinese interface. The GitHub Actions workflow builds and tests both forms on an arm64 macOS runner. A Linux run requires an X display and can use `MOYE_ELECTRON_BINARY` to select an installed Electron runtime.

## Known limitations

- A single document is open at a time. The folder tree supports switching between documents.
- The editor supports Markdown and GFM, common Lezer-highlighted code languages, dollar-delimited KaTeX, and Mermaid fenced blocks. Markdown HTML is shown as text. Links are styled and edited within the document. Standalone local raster images render in place. Remote images are kept as source references for offline use.
- A table's cells use single-line controls. Use the table's Source action for complex cell content. Very wide tables may require narrowing or switching to source.
- Browser composition events exercise the editor's IME handling. Native macOS input methods and Gatekeeper require an Apple Silicon Mac to validate.
