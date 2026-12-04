# Git Line Tint

See what is staged and what is not, line by line, without leaving the editor.

![Git Line Tint in a dark theme: staged lines blue with a solid bar, unstaged lines orange with a dotted bar](images/screenshot-dark.png)

![Git Line Tint in a light theme](images/screenshot-light.png)

| Line state | How it looks |
|---|---|
| Staged | blue tint, solid bar at the left |
| Changed, not staged | orange tint, dotted bar at the left |
| Lines deleted here | thin rule where they were: solid if staged, dotted if not |

The tint follows the editor as you type, including unsaved edits. A staged line
that you edit again turns orange. Untracked files are left alone.

Colour-blind friendly: staged and unstaged differ by colour, brightness and
line style (solid or dotted), never by hue alone. Dark, light and high-contrast
themes each have their own colours.

## Semantic Map (experimental)

An outline of the file in the right-hand side bar, off by default. Run
**Git Line Tint: Show Semantic Map** to turn it on and open it.

![The Semantic Map in a dark theme: an outline of the file beside the editor](images/screenshot-map-dark.png)

![The Semantic Map in a light theme](images/screenshot-map-light.png)

- Types, functions and methods are named; nested ones are indented.
- Colour shows the kind: classes and structs yellow, interfaces and enums
  green, functions pink, everything else grey.
- Nested blocks get darker with each level.
- Staged and unstaged lines are marked in the same blue and orange as the editor.
- Click or drag to scroll the editor.

It works with any language, and is checked on TypeScript, Rust, C, C++ and
Python. VS Code does not let an extension replace the built-in minimap; set
`"editor.minimap.enabled": false` if you want only this one.

## Settings

```json
{
  "gitLineTint.enabled": true,
  "gitLineTint.showDeletions": true,
  "gitLineTint.stagedColor": "#4d9fff",
  "gitLineTint.unstagedColor": "#ff9e3d",
  "gitLineTint.semanticMap": false
}
```

| Setting | Default | What it does |
|---|---|---|
| `gitLineTint.enabled` | `true` | Tint lines. Also the command **Git Line Tint: Toggle**. |
| `gitLineTint.showDeletions` | `true` | Draw the rule where lines were deleted. |
| `gitLineTint.stagedColor` | theme colour | Colour of staged lines, as `#RRGGBB` or `#RRGGBBAA`. |
| `gitLineTint.unstagedColor` | theme colour | Colour of unstaged lines, as `#RRGGBB` or `#RRGGBBAA`. |
| `gitLineTint.semanticMap` | `false` | Show the Semantic Map. |

For different colours per theme, set `gitLineTint.stagedBackground`,
`gitLineTint.stagedBorder`, `gitLineTint.unstagedBackground` and
`gitLineTint.unstagedBorder` under `workbench.colorCustomizations`.

## Limits

- Files over 50,000 lines are not tinted.
- Changes made outside VS Code, such as `git add` in a separate terminal, show
  up when the VS Code window next has focus.
- Not available in untrusted or virtual workspaces.
