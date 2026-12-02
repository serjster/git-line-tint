'use strict';

const vscode = require('vscode');
const { readBlobs } = require('./lib/git');
const { splitLines, classify } = require('./lib/diff');

const MAX_LINES = 50000;
const EDIT_DEBOUNCE_MS = 150;
const GIT_DEBOUNCE_MS = 100;
const KINDS = ['unstaged', 'staged', 'unstagedDeleted', 'stagedDeleted'];

function createTypes() {
  const tint = (color) =>
    vscode.window.createTextEditorDecorationType({
      isWholeLine: true,
      backgroundColor: new vscode.ThemeColor(color),
    });
  const deleted = (color) =>
    vscode.window.createTextEditorDecorationType({
      isWholeLine: true,
      borderStyle: 'solid',
      borderWidth: '2px 0 0 0',
      borderColor: new vscode.ThemeColor(color),
    });
  return {
    unstaged: tint('gitLineTint.unstagedBackground'),
    staged: tint('gitLineTint.stagedBackground'),
    unstagedDeleted: deleted('gitLineTint.unstagedDeletedBorder'),
    stagedDeleted: deleted('gitLineTint.stagedDeletedBorder'),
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

function activate(context) {
  const types = createTypes();
  /** uri -> Promise<{head, index}>; dropped whenever git state may have changed. */
  const blobCache = new Map();
  /** uri -> latest refresh number, so a slow refresh cannot overwrite a newer one. */
  const latest = new Map();
  /** uri -> last classification applied, exposed for tests and other extensions. */
  const applied = new Map();
  const editTimers = new Map();
  let gitTimer;

  const config = () => vscode.workspace.getConfiguration('gitLineTint');

  function getBlobs(doc) {
    const key = doc.uri.toString();
    let blobs = blobCache.get(key);
    if (!blobs) {
      blobs = readBlobs(doc.uri.fsPath);
      blobCache.set(key, blobs);
    }
    return blobs;
  }

  async function compute(doc) {
    const cfg = config();
    if (!cfg.get('enabled', true)) return null;
    if (doc.uri.scheme !== 'file' || doc.lineCount > MAX_LINES) return null;
    const { head, index } = await getBlobs(doc);
    if (index === null) return null; // untracked, ignored, or not in a repository
    const result = classify(splitLines(head), splitLines(index), splitLines(doc.getText()));
    if (!cfg.get('showDeletions', true)) {
      result.unstagedDeleted = [];
      result.stagedDeleted = [];
    }
    const lastLine = doc.lineCount - 1;
    const clamp = (lines) => [...new Set(lines.map((l) => Math.min(l, lastLine)))];
    result.unstagedDeleted = clamp(result.unstagedDeleted);
    result.stagedDeleted = clamp(result.stagedDeleted);
    return result;
  }

  async function refreshDocument(doc) {
    const key = doc.uri.toString();
    const ticket = (latest.get(key) || 0) + 1;
    latest.set(key, ticket);
    let result = null;
    try {
      result = await compute(doc);
    } catch (err) {
      console.error('git-line-tint:', err);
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
      console.warn('git-line-tint: git extension unavailable', err);
    }
  }

  context.subscriptions.push(
    ...Object.values(types),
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
