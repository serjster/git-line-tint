# Changelog

## 0.1.0

First version.

- Tints lines with unstaged changes (amber) and staged changes (green), following the editor
  buffer including unsaved edits.
- Thin rule where lines were deleted; `gitLineTint.showDeletions` turns it off.
- Command **Git Line Tint: Toggle** and setting `gitLineTint.enabled`.
- Four theme colours with separate defaults for dark, light and high-contrast themes,
  overridable in `workbench.colorCustomizations`.
- Reads git content through git's filters, so LFS, `ident` and line-ending attributes behave.
- Honours the `git.path` setting; real git failures are reported in the "Git Line Tint" output
  channel.
- Disabled in untrusted workspaces, because reading files through git can run filters that a
  repository configures.
