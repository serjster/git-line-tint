# Changelog

## 0.1.0

First version.

- Tints lines with staged changes (blue, solid bar) and unstaged changes (orange, dotted bar),
  following the editor buffer including unsaved edits.
- Colour-blind friendly: the two states differ by colour, brightness and line style.
- Thin rule where lines were deleted; `gitLineTint.showDeletions` turns it off.
- Command **Git Line Tint: Toggle** and setting `gitLineTint.enabled`.
- Colours set directly with `gitLineTint.stagedColor` / `gitLineTint.unstagedColor`, or per theme
  with four theme colours that have separate dark, light and high-contrast defaults.
- Reads git content through git's filters, so LFS, `ident` and line-ending attributes behave.
- Honours the `git.path` setting; real git failures are reported in the "Git Line Tint" output
  channel.
- Disabled in untrusted workspaces, because reading files through git can run filters that a
  repository configures.
