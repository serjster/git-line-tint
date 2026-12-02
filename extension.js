'use strict';

const vscode = require('vscode');
const { readBlobs } = require('./lib/git');
const { splitLines, diffLines, classify } = require('./lib/diff');

const MAX_LINES = 50000;
const EDIT_DEBOUNCE_MS = 150;
const GIT_DEBOUNCE_MS = 100;
const KINDS = [
  'unstaged',
  'staged',
  'unstagedDeleted',
  'stagedDeleted',
  'unstagedDeletedEnd',
  'stagedDeletedEnd',
];

function createTypes() {
  const tint = (color) =>
    vscode.window.createTextEditorDecorationType({
      isWholeLine: true,
      backgroundColor: new vscode.ThemeColor(color),
    });
  // Lines removed before a line: rule above it. Removed after the last line: rule below it.
  const deleted = (color, borderWidth) =>
    vscode.window.createTextEditorDecorationType({
      isWholeLine: true,
      borderStyle: 'solid',
      borderWidth,
      borderColor: new vscode.ThemeColor(color),
    });
  const above = '2px 0 0 0';
  const below = '0 0 2px 0';
  return {
    unstaged: tint('gitLineTint.unstagedBackground'),
    staged: tint('gitLineTint.stagedBackground'),
    unstagedDeleted: deleted('gitLineTint.unstagedDeletedBorder', above),
    stagedDeleted: deleted('gitLineTint.stagedDeletedBorder', above),
    unstagedDeletedEnd: deleted('gitLineTint.unstagedDeletedBorder', below),
    stagedDeletedEnd: deleted('gitLineTint.stagedDeletedBorder', below),
  };
}

/** Sorted line numbers -> ranges, merging runs of consecutive lines. */
function toRanges(lines) {
  const ranges = [];
  for (let i = 0; i < lines.length; i++) {
    const start = lines[i];
    while (i + 1 < lines.length && lines[i + 1] === lines[i] + 1) i++;
    ranges.push(new vscode.Range(start, 0, lines[i], 0));
  }
  return ranges;
}

/**
 * @param {import('vscode').ExtensionContext} context
 * @param {{readBlobs?: typeof readBlobs}} [deps] replaceable I/O, for tests
 */
function activate(context, deps = {}) {
  const loadBlobs = deps.readBlobs || readBlobs;
  const types = createTypes();
  const output = vscode.window.createOutputChannel('Git Line Tint', { log: true });
  const warned = new Set();
  /** Each distinct problem is logged once, not once per refresh. */
  const log = {
    warn(message) {
      if (warned.has(message)) return;
      warned.add(message);
      output.warn(message);
    },
  };
  /**
   * uri -> Promise of the git side of the comparison (HEAD and index lines and
   * the diff between them). It does not depend on the buffer, so typing reuses
   * it; dropped whenever git state may have changed.
   */
  const blobCache = new Map();
  /** uri -> latest refresh number, so a slow refresh cannot overwrite a newer one. */
  const latest = new Map();
  /** uri -> last classification applied, exposed for tests and other extensions. */
  const applied = new Map();
  const editTimers = new Map();
  let gitTimer;

  const config = () => vscode.workspace.getConfiguration('gitLineTint');

  function gitPath() {
    const configured = vscode.workspace.getConfiguration('git').get('path');
    const first = Array.isArray(configured) ? configured[0] : configured;
    return typeof first === 'string' && first ? first : 'git';
  }

  async function loadBase(doc) {
    const { head, index } = await loadBlobs(doc.uri.fsPath, { gitPath: gitPath(), log });
    if (index === null) return null; // untracked, ignored, or not in a repository
    const headLines = splitLines(head);
    const indexLines = splitLines(index);
    return { headLines, indexLines, indexToHead: diffLines(headLines, indexLines) };
  }

  function getBase(doc) {
    const key = doc.uri.toString();
    let base = blobCache.get(key);
    if (!base) {
      base = loadBase(doc);
      blobCache.set(key, base);
    }
    return base;
  }

  async function compute(doc) {
    const cfg = config();
    if (!cfg.get('enabled', true)) return null;
    if (doc.uri.scheme !== 'file' || doc.lineCount > MAX_LINES) return null;
    const base = await getBase(doc);
    if (!base) return null;
    const result = classify(
      base.headLines,
      base.indexLines,
      splitLines(doc.getText()),
      base.indexToHead
    );
    const showDeletions = cfg.get('showDeletions', true);
    const lastLine = doc.lineCount - 1;
    for (const kind of ['unstagedDeleted', 'stagedDeleted']) {
      const positions = showDeletions ? result[kind] : [];
      result[kind] = positions.filter((l) => l <= lastLine);
      // Only a file without a final newline has a position past its last line.
      result[kind + 'End'] = positions.some((l) => l > lastLine) ? [lastLine] : [];
    }
    return result;
  }

  const isVisible = (doc) => vscode.window.visibleTextEditors.some((e) => e.document === doc);

  async function refreshDocument(doc) {
    if (!isVisible(doc)) return; // nothing to paint; it is refreshed when it becomes visible
    const key = doc.uri.toString();
    const ticket = (latest.get(key) || 0) + 1;
    latest.set(key, ticket);
    let result = null;
    try {
      result = await compute(doc);
    } catch (err) {
      output.error(err instanceof Error ? err : String(err));
    }
    if (latest.get(key) !== ticket) return;
    applied.set(key, result);
    for (const editor of vscode.window.visibleTextEditors) {
      if (editor.document !== doc) continue;
      for (const kind of KINDS) {
        editor.setDecorations(types[kind], result ? toRanges(result[kind]) : []);
      }
    }
  }

  function refreshAll() {
    const docs = new Set(vscode.window.visibleTextEditors.map((e) => e.document));
    return Promise.all([...docs].map(refreshDocument));
  }

  function gitStateChanged() {
    clearTimeout(gitTimer);
    gitTimer = setTimeout(() => {
      blobCache.clear();
      refreshAll();
    }, GIT_DEBOUNCE_MS);
  }

  async function watchGit() {
    try {
      const ext = vscode.extensions.getExtension('vscode.git');
      if (!ext) return;
      const api = (ext.isActive ? ext.exports : await ext.activate()).getAPI(1);
      const watch = (repo) => context.subscriptions.push(repo.state.onDidChange(gitStateChanged));
      api.repositories.forEach(watch);
      context.subscriptions.push(api.onDidOpenRepository(watch));
    } catch (err) {
      // Built-in git extension disabled: we still refresh on focus and edits.
      output.warn(`built-in git extension unavailable: ${err}`);
    }
  }

  context.subscriptions.push(
    ...Object.values(types),
    output,
    vscode.window.onDidChangeVisibleTextEditors(refreshAll),
    vscode.workspace.onDidChangeTextDocument((e) => {
      const key = e.document.uri.toString();
      clearTimeout(editTimers.get(key));
      editTimers.set(key, setTimeout(() => refreshDocument(e.document), EDIT_DEBOUNCE_MS));
    }),
    vscode.workspace.onDidCloseTextDocument((doc) => {
      const key = doc.uri.toString();
      clearTimeout(editTimers.get(key));
      editTimers.delete(key);
      blobCache.delete(key);
      latest.delete(key);
      applied.delete(key);
    }),
    vscode.window.onDidChangeWindowState((state) => {
      if (state.focused) gitStateChanged();
    }),
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('gitLineTint')) refreshAll();
    }),
    vscode.commands.registerCommand('gitLineTint.toggle', () => {
      const cfg = config();
      return cfg.update('enabled', !cfg.get('enabled', true), vscode.ConfigurationTarget.Global);
    }),
    {
      dispose() {
        clearTimeout(gitTimer);
        for (const t of editTimers.values()) clearTimeout(t);
      },
    }
  );

  watchGit();
  return {
    ready: refreshAll(),
    refreshAll,
    /** Line numbers last applied to a document, or null if it is not tinted. */
    getLines: (uri) => applied.get(uri.toString()) || null,
  };
}

function deactivate() {}

module.exports = { activate, deactivate };
