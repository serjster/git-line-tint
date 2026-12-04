# Git Line Tint

See what is staged and what is not, line by line, without leaving the editor.

![Git Line Tint in a dark theme: staged lines blue with a solid bar, unstaged lines orange with a dotted bar](images/screenshot-dark.png)

![Git Line Tint in a light theme](images/screenshot-light.png)

Tints whole editor lines by their git state:

| Line state | How it looks | Setting | Theme colour ids |
|---|---|---|---|
| Staged (in the index, not yet committed) | blue tint, solid bar at the left | `gitLineTint.stagedColor` | `gitLineTint.stagedBackground`, `gitLineTint.stagedBorder` |
| Changed in the working tree, not staged | orange tint, dotted bar at the left | `gitLineTint.unstagedColor` | `gitLineTint.unstagedBackground`, `gitLineTint.unstagedBorder` |
| Lines deleted here | thin rule where they were (above the next line, or below the last line): solid if staged, dotted if not | `gitLineTint.showDeletions` | the two border colours above |

A staged line that you edit again turns orange: the tint always describes the
line as it is in the editor right now, including unsaved edits. Untracked files
and files outside a repository are left alone.

## Colour-blind friendly

Staged and unstaged never differ by hue alone. They differ in colour (blue and
orange, a pair that stays apart under protanopia, deuteranopia and tritanopia),
in brightness, and in line style: staged is always **solid**, unstaged is
always **dotted**, both for the bar at the left of a line and for the deletion
rule.

## Themes

Dark, light and both high-contrast theme kinds each get their own default
colours, chosen to stay readable behind syntax highlighting.

## Semantic Map (experimental)

Off by default. The quickest way in is the command
**Git Line Tint: Show Semantic Map**, which turns it on and opens it. Setting
`"gitLineTint.semanticMap": true` yourself adds a **Semantic Map** tab to the
secondary side bar, next to Chat; when that bar is narrow the tab is under its
"Additional Views" (`...`) button.

![The Semantic Map in a dark theme: an outline of the file beside the editor](images/screenshot-map-dark.png)

![The Semantic Map in a light theme](images/screenshot-map-light.png)

The map sits in the secondary side bar (on the right) and draws the active file
as an outline instead of a miniature of its text:

- **Names** of the declarations: types, functions, methods and top-level
  values, in white with a black outline. Nested declarations are indented into
  columns, so with classes and methods the methods start at half width.
  Loops, branches and callbacks are not named.
- **Colour by kind**, for each top-level declaration: classes and structs
  yellow, interfaces and enums green, functions pink, everything else grey.
- **Darker with depth**: everything nested inside a declaration keeps its
  colour and gets darker with each level, so deep nesting stands out.
- **Git state**: staged and unstaged lines get a checkerboard tint in the same
  blue and orange as the editor, and a mark at the right edge that is solid for
  staged and dotted for unstaged.
- **Navigation**: a frame shows what the editor is displaying; click or drag to
  scroll there. Hovering shows the path of the block under the pointer.

The colours come from the Okabe-Ito colour-blind-safe set, without its blues and
oranges, which are left to git. Under simulated protanopia, deuteranopia and
tritanopia any two kinds stay clearly apart at the same depth.

Structure comes from the language's own symbols when a language extension is
installed, and from braces or indentation when not, so it works either way. It
is checked on TypeScript, Rust, C, C++ and Python.

Limits:

- VS Code does not let an extension replace or draw on the built-in minimap, so
  this is a separate view. Turn the built-in one off with
  `"editor.minimap.enabled": false` if you want only this one.
- It follows the active editor; there is one map, not one per editor.
- Without a language extension, a name that comes after the closing brace (C's
  `typedef enum { ... } name;`) is not shown, and braces inside multi-line
  strings can confuse the block matching.
- Files over 50,000 lines are not drawn.
- It only does work while the view is visible: one symbol request per edit,
  250 ms after you stop typing.

## Settings

In `settings.json` (or the Settings UI, which shows a colour picker):

```json
{
  "gitLineTint.enabled": true,
  "gitLineTint.showDeletions": true,
  "gitLineTint.stagedColor": "#4d9fff",
  "gitLineTint.unstagedColor": "#ff9e3d",
  "gitLineTint.semanticMap": false
}
```

- `gitLineTint.enabled` (default `true`), also the command **Git Line Tint: Toggle**.
- `gitLineTint.showDeletions` (default `true`): the rule where lines were deleted.
- `gitLineTint.stagedColor`, `gitLineTint.unstagedColor` (default empty = theme
  colour): `#RRGGBB` or `#RRGGBBAA`. With `#RRGGBB` the line background uses the
  colour at about 19% opacity and the bar uses it at full strength; with
  `#RRGGBBAA` your alpha is used for the background. Changes apply immediately.

- `gitLineTint.semanticMap` (default `false`): show the experimental
  [Semantic Map](#semantic-map-experimental), also the command
  **Git Line Tint: Show Semantic Map**. The map uses `gitLineTint.stagedColor`
  and `gitLineTint.unstagedColor` for its git marks.

Theme authors, and anyone who wants different colours per theme, can set the
four theme colours instead under `workbench.colorCustomizations`:
`gitLineTint.stagedBackground`, `gitLineTint.stagedBorder`,
`gitLineTint.unstagedBackground`, `gitLineTint.unstagedBorder`.

## Install

```sh
npm install
npm run package
code --install-extension git-line-tint-0.2.0.vsix
```

If `code` is not on your PATH, either run
"Shell Command: Install 'code' command in PATH" from the VS Code command
palette, or on macOS call it by its full path:

```sh
"/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code" --install-extension git-line-tint-0.2.0.vsix
```

Or open this folder in VS Code and press F5 to try it in a development host.

## How it works

For each visible file it reads the HEAD and index versions with
`git cat-file --filters` (so LFS, `ident` and line-ending attributes are applied
the way a checkout would apply them), then diffs index against the editor buffer (unstaged lines)
and HEAD against index (staged lines) with a built-in line diff (unique-line anchors, then linear-space Myers). It
refreshes on edits, when the built-in Git extension reports a repository
change, and when the window regains focus. No runtime dependencies, no build step.

## Performance and limits

Measured with `npm run bench` (Node 22, Apple M3 Max; medians of 21 runs). "Changed"
means that many lines staged and as many again unstaged.

| File | Changed lines | Reading git (on open / git change) | Refresh after typing | Memory held while open |
|---:|---|---:|---:|---:|
| 1,000 lines | 10 to 100 | 10 ms | 0.3 ms | 0.1 to 0.2 MB |
| 10,000 lines | 10 to 1,000 | 11 ms | 3 ms | 1.3 to 1.8 MB |
| 10,000 lines | every line | 11 ms | 8 ms | 1.4 MB |
| 50,000 lines (2.8 MB) | 10 to 5,000 | 15 ms | 18 to 20 ms | 6.8 to 9.0 MB |
| 50,000 lines | every line | 15 ms | 17 ms | 7.1 MB |

Inside a real VS Code, a 49,000-line file with 980 changed lines was tinted
139 ms after opening and each later refresh took 12 ms (`npm run test:vscode`).

What that means in practice:

- All work runs in the extension host, off the UI thread, and only for files
  that are visible in an editor. Edits are debounced by 150 ms.
- Git is run twice (two short `git cat-file` processes) when a file becomes
  visible, when the repository state changes, and when the window regains
  focus. Typing never runs git.
- While a file is open, its HEAD and index versions are kept in memory: about
  2.5 to 3 times the file's size. It is released when the file is closed.
- Cost grows linearly with file size, so limits are explicit:
  - files over 50,000 lines are not tinted at all;
  - files over 64 MB are not read from git;
  - a block of more than about 1,000 consecutive changed lines that share no
    unique line with the old version is tinted as wholly changed instead of
    being diffed line by line;
  - in files over about 250 lines the diff may, in rare cases with moved or
    repeated lines, tint a few more lines than a minimal diff would. It never
    leaves a changed line untinted.
- Changes made outside VS Code (for example `git add` in a separate terminal)
  show up when the VS Code window next has focus, not while it is in the
  background.
- Not supported: untrusted workspaces (git may run repository-configured
  filters) and virtual workspaces (no local checkout).

## Development

Requires Node 22 or later and git.

```sh
npm install
npm run check        # lint + type check + headless tests
npm test             # headless tests only: diff, git reading, a property test against `git diff`, extension glue, map structure per language
npm run test:vscode  # HUMAN-ONLY locally: opens a real, isolated VS Code window on your screen
npm run bench        # the performance table above
npm run package      # build the .vsix
```

CI (`.github/workflows/ci.yml`) runs all of these on Linux and macOS for every push and pull request.

`npm run test:vscode` refuses to run (exit 2) when `AGENT_RUN=1` is set.

## API for other extensions and tests

VS Code cannot read decorations back, so the extension exports what it last
applied. Treat the returned object as read-only.

```js
const api = vscode.extensions.getExtension('SergioSoldado.git-line-tint').exports;
await api.refreshAll();
api.getLines(document.uri); // { unstaged, staged, unstagedDeleted, ... } as 0-based line numbers, or null
```
