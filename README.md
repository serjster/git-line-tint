# Git Line Tint

Tints whole editor lines by their git state:

| Line state | Default tint | Colour id |
|---|---|---|
| Changed in the working tree, not staged | amber | `gitLineTint.unstagedBackground` |
| Staged (in the index, not yet committed) | green | `gitLineTint.stagedBackground` |
| Lines deleted here, unstaged / staged | thin amber / green rule where they were (above the next line, or below the last line) | `gitLineTint.unstagedDeletedBorder`, `gitLineTint.stagedDeletedBorder` |

A staged line that you edit again turns amber: the tint always describes the
line as it is in the editor right now, including unsaved edits. Untracked files
and files outside a repository are left alone.

## Settings

- `gitLineTint.enabled` (default `true`), also the command **Git Line Tint: Toggle**
- `gitLineTint.showDeletions` (default `true`)

Change the colours in `settings.json`:

```json
"workbench.colorCustomizations": {
  "gitLineTint.unstagedBackground": "#ff990030",
  "gitLineTint.stagedBackground": "#00cc6630"
}
```

## Install

```sh
npm run package
code --install-extension git-line-tint-0.1.0.vsix
```

`npm run package` needs network access the first time (it fetches a pinned
`@vscode/vsce` through `npx`). If `code` is not on your PATH, either run
"Shell Command: Install 'code' command in PATH" from the VS Code command
palette, or on macOS call it by its full path:

```sh
"/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code" --install-extension git-line-tint-0.1.0.vsix
```

Or open this folder in VS Code and press F5 to try it in a development host.

## How it works

For each visible file it reads the HEAD and index versions with
`git cat-file --filters` (so LFS, `ident` and line-ending attributes are applied
the way a checkout would apply them), then diffs index against the editor buffer (unstaged lines)
and HEAD against index (staged lines) with a built-in linear-space Myers line diff. It
refreshes on edits, when the built-in Git extension reports a repository
change, and when the window regains focus. No dependencies, no build step.

## Tests

Requires Node 22 or later and git.

```sh
npm test             # headless: diff logic + extension against temp repos (mocked vscode API)
npm run test:vscode  # HUMAN-ONLY: opens a real, isolated VS Code window on your screen
```

`npm run test:vscode` refuses to run (exit 2) when `AGENT_RUN=1` is set.

## API for other extensions and tests

VS Code cannot read decorations back, so the extension exports what it last
applied. Treat the returned object as read-only.

```js
const api = vscode.extensions.getExtension('local.git-line-tint').exports;
await api.refreshAll();
api.getLines(document.uri); // { unstaged, staged, unstagedDeleted, ... } as 0-based line numbers, or null
```
