# Git Line Tint

Tints whole editor lines by their git state:

| Line state | Default tint | Colour id |
|---|---|---|
| Changed in the working tree, not staged | amber | `gitLineTint.unstagedBackground` |
| Staged (in the index, not yet committed) | green | `gitLineTint.stagedBackground` |
| Lines deleted here, unstaged / staged | thin amber / green rule above the line | `gitLineTint.unstagedDeletedBorder`, `gitLineTint.stagedDeletedBorder` |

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
npx @vscode/vsce package --skip-license --allow-missing-repository
code --install-extension git-line-tint-0.1.0.vsix
```

Or open this folder in VS Code and press F5 to try it in a development host.

## How it works

For each visible file it reads the HEAD and index versions with
`git cat-file`, then diffs index against the editor buffer (unstaged lines)
and HEAD against index (staged lines) with a built-in Myers line diff. It
refreshes on edits, when the built-in Git extension reports a repository
change, and when the window regains focus. No dependencies, no build step.

## Tests

```sh
npm test             # diff logic + extension against a temp repo (mocked vscode API)
npm run test:vscode  # same extension inside a real, isolated VS Code window
```
