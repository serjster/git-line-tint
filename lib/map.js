'use strict';

// Experimental semantic map: a webview view that draws the active file as
// nested blocks (colour per category, shade per depth, a bar per ancestor)
// with the git tint beside them. VS Code has no API to replace or paint the
// built-in minimap, so this is a separate view.

const vscode = require('vscode');
const { buildStructure } = require('./structure');

const VIEW_ID = 'gitLineTint.map';
const MAX_LINES = 50000;
const EDIT_DEBOUNCE_MS = 250;
const HEX = /^#[0-9a-f]{6}/i;

/**
 * @param {import('vscode').ExtensionContext} context
 * @param {{getLines: (uri: import('vscode').Uri) => any}} api
 */
function createMap(context, api) {
  /** @type {import('vscode').WebviewView | undefined} */
  let view;
  /** Last text editor that was active; kept while the map itself has focus. */
  let editor = vscode.window.activeTextEditor;
  let ticket = 0;
  let timer;

  const post = (message) => view && view.visible && view.webview.postMessage(message);
  const visibleLines = () => {
    const ranges = editor ? editor.visibleRanges : [];
    return ranges.length ? [ranges[0].start.line, ranges[ranges.length - 1].end.line] : [0, 0];
  };

  async function push() {
    if (!view || !view.visible) return;
    const mine = ++ticket;
    const doc = editor && editor.document;
    if (!doc || doc.lineCount > MAX_LINES) return post({ type: 'model', model: null });
    let symbols = [];
    try {
      symbols = (await vscode.commands.executeCommand('vscode.executeDocumentSymbolProvider', doc.uri)) || [];
    } catch {
      // no symbol provider for this language: brace matching only
    }
    if (mine !== ticket) return;
    const lines = doc.getText().split(/\r?\n/);
    const { blocks, lineBlock } = buildStructure(lines, symbols, doc.languageId);
    const cfg = vscode.workspace.getConfiguration('gitLineTint');
    const custom = (kind) => {
      const value = (cfg.get(`${kind}Color`, '') || '').trim();
      return HEX.test(value) ? value.slice(0, 7) : null;
    };
    post({
      type: 'model',
      model: {
        name: doc.uri.path.split('/').pop(),
        lineCount: lines.length,
        blocks,
        lineBlock,
        git: api.getLines(doc.uri),
        colors: { staged: custom('staged'), unstaged: custom('unstaged') },
        visible: visibleLines(),
      },
    });
  }

  const schedule = (ms) => {
    clearTimeout(timer);
    timer = setTimeout(push, ms);
  };

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider(VIEW_ID, {
      resolveWebviewView(v) {
        view = v;
        v.webview.options = { enableScripts: true };
        v.webview.html = html();
        v.webview.onDidReceiveMessage((m) => {
          if (m.type === 'ready') push();
          if (m.type === 'reveal' && editor) {
            const line = Math.max(0, Math.min(m.line, editor.document.lineCount - 1));
            editor.revealRange(new vscode.Range(line, 0, line, 0), vscode.TextEditorRevealType.InCenter);
          }
        });
        v.onDidChangeVisibility(() => push());
        v.onDidDispose(() => {
          view = undefined;
        });
      },
    }),
    vscode.commands.registerCommand('gitLineTint.showMap', async () => {
      const cfg = vscode.workspace.getConfiguration('gitLineTint');
      if (!cfg.get('semanticMap', false)) await cfg.update('semanticMap', true, vscode.ConfigurationTarget.Global);
      return vscode.commands.executeCommand(VIEW_ID + '.focus');
    }),
    vscode.window.onDidChangeActiveTextEditor((e) => {
      if (!e) return; // focus moved to the map or a panel: keep showing the last file
      editor = e;
      push();
    }),
    vscode.window.onDidChangeTextEditorVisibleRanges((e) => {
      if (e.textEditor === editor) post({ type: 'visible', visible: visibleLines() });
    }),
    vscode.workspace.onDidChangeTextDocument((e) => {
      if (editor && e.document === editor.document) schedule(EDIT_DEBOUNCE_MS);
    }),
    { dispose: () => clearTimeout(timer) }
  );

  return {
    /** Called by the extension after it has re-tinted a document. */
    tintChanged(doc) {
      if (editor && doc === editor.document) schedule(0);
    },
  };
}

function html() {
  const nonce = Array.from({ length: 24 }, () => Math.floor(Math.random() * 36).toString(36)).join('');
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}'">
<style>
  html, body { height: 100%; margin: 0; padding: 0; overflow: hidden; }
  canvas { display: block; width: 100%; height: 100%; cursor: pointer; }
  #tip { position: fixed; left: 4px; right: 4px; bottom: 2px; font: 11px var(--vscode-font-family);
    color: var(--vscode-descriptionForeground); white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
    pointer-events: none; text-shadow: 0 0 3px var(--vscode-sideBar-background); }
</style></head>
<body><canvas id="c"></canvas><div id="tip"></div>
<script nonce="${nonce}">
(function () {
  const vscode = acquireVsCodeApi();
  const canvas = document.getElementById('c');
  const tip = document.getElementById('tip');
  const ctx = canvas.getContext('2d');
  // Base colour per category, from the Okabe-Ito colour-blind-safe set, minus
  // its blues and oranges, which are left to git. Checked under simulated
  // protanopia, deuteranopia and tritanopia: any two categories at the same
  // depth stay at least 10 CIELAB units apart, and consecutive depths at least 8.
  const YELLOW = [240, 228, 66], GREEN = [0, 158, 115], PINK = [224, 90, 168], PALE = [220, 220, 220];
  const KIND = {
    class: YELLOW, struct: YELLOW, interface: GREEN, enum: GREEN,
    function: PINK, namespace: PALE, value: PALE, block: PALE,
  };
  const STEP = 0.78, FLOOR = 0.3; // each level is 78% as bright as its parent
  const BAR = 7, GIT = 9, MAX_ROW = 4, LABEL_LEVELS = 10, FONT_PX = 11;
  let model = null, rowH = 1, W = 0, H = 0;

  const light = () => document.body.classList.contains('vscode-light') ||
    document.body.classList.contains('vscode-high-contrast-light');
  // One colour per top-level block, set by its category. Everything nested in
  // it keeps that colour and gets one step darker per level, so a class and all
  // its members read as a single gradient.
  function rgb(block) {
    let root = block;
    while (root.parent >= 0) root = model.blocks[root.parent];
    const f = Math.max(FLOOR, Math.pow(STEP, block.depth));
    return (KIND[root.kind] || PALE).map((c) => Math.round(c * f));
  }
  const shade = (block) => 'rgb(' + rgb(block).join(',') + ')';
  const css = (name, fallback) =>
    getComputedStyle(document.body).getPropertyValue(name).trim() || fallback;

  /** A 2px checkerboard of one colour and transparency, as a repeating fill. */
  function mesh(color) {
    const tile = document.createElement('canvas');
    tile.width = tile.height = 4;
    const t = tile.getContext('2d');
    t.fillStyle = color;
    t.fillRect(0, 0, 2, 2);
    t.fillRect(2, 2, 2, 2);
    return ctx.createPattern(tile, 'repeat');
  }

  function draw() {
    const dpr = window.devicePixelRatio || 1;
    W = canvas.clientWidth; H = canvas.clientHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!model) return;
    const n = model.lineCount;
    rowH = Math.min(MAX_ROW, H / n);
    const h = Math.max(rowH, 1);
    const mapW = W - GIT - 2;

    // Rows are snapped to device pixels, or neighbouring rows leave hairlines
    // between them at fractional zoom levels.
    const snap = (v) => Math.round(v * dpr) / dpr;
    for (let i = 0; i < n; i++) {
      const y = snap(i * rowH);
      const h = Math.max(snap((i + 1) * rowH) - y, 1 / dpr);
      const chain = [];
      for (let b = model.lineBlock[i]; b >= 0; b = model.blocks[b].parent) chain.unshift(model.blocks[b]);
      // One bar per ancestor, outermost first, each in its own block's shade...
      for (let d = 0; d < chain.length - 1; d++) {
        ctx.fillStyle = shade(chain[d]);
        ctx.fillRect(d * BAR, y, BAR, h);
      }
      // ...then the line's own block fills the rest of the row. No text is drawn.
      const own = chain[chain.length - 1];
      if (own) {
        ctx.fillStyle = shade(own);
        ctx.fillRect((chain.length - 1) * BAR, y, mapW - (chain.length - 1) * BAR, h);
      }
    }

    // Git: a checkerboard tint over the row, and a mark in the right-hand
    // column that is solid for staged and dotted for unstaged, as in the editor.
    const git = model.git;
    if (git) {
      const colors = {
        staged: model.colors.staged || css('--vscode-gitLineTint-stagedBorder', '#4d9fff'),
        unstaged: model.colors.unstaged || css('--vscode-gitLineTint-unstagedBorder', '#ff9e3d'),
      };
      const gx = W - GIT;
      for (const kind of ['staged', 'unstaged']) {
        ctx.fillStyle = colors[kind];
        for (const i of git[kind]) {
          const y = snap(i * rowH);
          // The row is tinted with a checkerboard mesh: every other 2px cell is
          // the git colour and the block shows through the rest.
          ctx.fillStyle = mesh(colors[kind]);
          ctx.fillRect(0, y, gx, h);
          ctx.fillStyle = colors[kind];
          if (kind === 'staged') ctx.fillRect(gx, y, GIT, h);
          else for (let x = gx + (i % 2 ? 2 : 0); x < W; x += 4) ctx.fillRect(x, y, 2, h);
        }
        const deleted = (git[kind + 'Deleted'] || []).concat((git[kind + 'DeletedEnd'] || []).map((l) => l + 1));
        for (const i of deleted) ctx.fillRect(gx - 3, i * rowH - 0.5, GIT + 3, 1);
      }
    }

    // Names: one word per block, for the outer LABEL_LEVELS levels, and
    // only where the block is tall enough and the spot is not already taken.
    ctx.font = '700 ' + FONT_PX + 'px ' + css('--vscode-font-family', 'sans-serif');
    ctx.textBaseline = 'top';
    ctx.lineJoin = 'round';
    ctx.lineWidth = 3;
    ctx.strokeStyle = '#000';
    ctx.fillStyle = '#fff';
    // Labels: the names of declarations, like an outline laid over the map.
    // A label's column is its level among labelled blocks (a method inside a
    // class is level 2 whatever loops lie between), and the columns divide the
    // width: with two levels the children start at half width, with three at
    // each third.
    const level = model.blocks.map(() => 0);
    model.blocks.forEach((block, index) => {
      const p = block.parent;
      level[index] = p < 0 ? 0 : level[p] + (model.blocks[p].label ? 1 : 0);
    });
    const labelled = model.blocks.map((block, index) => (block.label ? level[index] + 1 : 0));
    const levels = Math.min(LABEL_LEVELS, Math.max(1, ...labelled));
    const column = mapW / levels;
    const LINE = FONT_PX + 2;
    const free = new Array(levels).fill(0); // per column: where the next label may start
    const placed = []; // block index -> y of its label, if it has one
    model.blocks.forEach((block, index) => {
      if (level[index] >= levels || !block.label) return;
      let word = block.label;
      // Cut a word that is wider than its column instead of squeezing it.
      while (word.length > 1 && ctx.measureText(word).width > column - 6) word = word.slice(0, -1);
      // A label starts at its declaration's own line, where the name is in the
      // code, but one line below the label of the block it is inside, so the
      // names step down like an indented outline. No room in the block: no label.
      let y = Math.max(block.start * rowH, free[level[index]]);
      for (let p = block.parent; p >= 0; p = model.blocks[p].parent) {
        if (placed[p] !== undefined) {
          y = Math.max(y, placed[p] + LINE);
          break;
        }
      }
      if (y + LINE > (block.end + 1) * rowH) return;
      const x = level[index] * column + 3;
      // The same on every block: white text with a black outline.
      ctx.strokeText(word, x, y + 1);
      ctx.fillText(word, x, y + 1);
      free[level[index]] = y + LINE;
      placed[index] = y;
    });

    // The part of the file the editor is showing.
    const [a, b] = model.visible;
    ctx.fillStyle = light() ? 'rgba(0,0,0,0.08)' : 'rgba(255,255,255,0.10)';
    ctx.fillRect(0, a * rowH, W, (b - a + 1) * rowH);
    ctx.strokeStyle = css('--vscode-focusBorder', '#888');
    ctx.strokeRect(0.5, a * rowH + 0.5, W - 1, Math.max((b - a + 1) * rowH - 1, 1));
  }

  const lineAt = (e) => Math.floor(e.offsetY / rowH);
  function reveal(e) {
    if (model) vscode.postMessage({ type: 'reveal', line: lineAt(e) });
  }
  let dragging = false;
  canvas.addEventListener('mousedown', (e) => { dragging = true; reveal(e); });
  window.addEventListener('mouseup', () => { dragging = false; });
  canvas.addEventListener('mousemove', (e) => {
    if (dragging) reveal(e);
    if (!model) return;
    const path = [];
    for (let b = model.lineBlock[lineAt(e)]; b >= 0; b = model.blocks[b].parent) {
      const block = model.blocks[b];
      path.unshift(block.name ? block.kind + ' ' + block.name : block.kind);
    }
    tip.textContent = path.join(' \\u203a ');
  });
  canvas.addEventListener('mouseleave', () => { tip.textContent = ''; });

  window.addEventListener('message', (e) => {
    if (e.data.type === 'model') model = e.data.model;
    else if (e.data.type === 'visible' && model) model.visible = e.data.visible;
    draw();
  });
  new ResizeObserver(draw).observe(canvas);
  vscode.postMessage({ type: 'ready' });
})();
</script></body></html>`;
}

module.exports = { createMap, VIEW_ID };
