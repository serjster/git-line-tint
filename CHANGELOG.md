# Changelog

## Unreleased

- Semantic Map settings: `gitLineTint.map.colors`, `gitLineTint.map.depthShade` and
  `gitLineTint.map.labelLevels`.
- The README lists every setting with its default in one commented block.

## 0.2.1

- Shorter README: what the extension does, its settings and limits.

## 0.2.0

- New, experimental and off by default: the **Semantic Map**, a view in the secondary side bar
  that draws the active file as an outline. Types, functions and methods are named; each
  top-level declaration has a colour by kind (class and struct yellow, interface and enum green,
  function pink, other grey) and nested blocks get darker with each level. Staged and unstaged
  lines show as a checkerboard tint with a solid or dotted mark at the edge. Click or drag to
  scroll the editor. Turn it on with `gitLineTint.semanticMap` or the command
  **Git Line Tint: Show Semantic Map**.
- The map's colours are colour-blind safe (checked under simulated protanopia, deuteranopia and
  tritanopia) and leave blue and orange to git.
- Structure comes from the language's symbols when a language extension provides them, and from
  braces or indentation when not. Checked on TypeScript, Rust, C, C++ and Python.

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
