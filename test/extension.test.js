'use strict';

// Runs the real extension.js against a real temporary git repository, with a
// minimal stand-in for the `vscode` module that records setDecorations calls.

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const settings = { enabled: true, showDeletions: true };
const listeners = {};
const event = (name) => (fn) => {
  listeners[name] = fn;
  return { dispose() {} };
};
let typeId = 0;

const vscode = {
  Range: class {
    constructor(sl, sc, el, ec) {
      Object.assign(this, { sl, sc, el, ec });
    }
  },
  ThemeColor: class {
    constructor(id) {
      this.id = id;
    }
  },
  ConfigurationTarget: { Global: 1 },
  window: {
    visibleTextEditors: [],
    createTextEditorDecorationType: (opts) => ({ id: typeId++, opts, dispose() {} }),
    onDidChangeVisibleTextEditors: event('visibleEditors'),
    onDidChangeWindowState: event('windowState'),
  },
  workspace: {
    getConfiguration: () => ({ get: (k, d) => (k in settings ? settings[k] : d) }),
    onDidChangeTextDocument: event('textChanged'),
    onDidCloseTextDocument: event('closed'),
    onDidChangeConfiguration: event('config'),
  },
  commands: { registerCommand: () => ({ dispose() {} }) },
  extensions: { getExtension: () => undefined },
};

const realLoad = Module._load;
Module._load = function (request, ...rest) {
  return request === 'vscode' ? vscode : realLoad.call(this, request, ...rest);
};
const extension = require('../extension');

function makeRepo() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'git-line-tint-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' });
  git('init', '-q');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'user.name', 'test');
  git('config', 'commit.gpgsign', 'false');
  return { dir, git };
}

function makeEditor(file) {
  const editor = {
    text: fs.readFileSync(file, 'utf8'),
    decorations: {},
    setDecorations(type, ranges) {
      const key = type.opts.backgroundColor?.id || type.opts.borderColor.id;
      editor.decorations[key.replace('gitLineTint.', '')] = ranges.map((r) => [r.sl, r.el]);
    },
  };
  editor.document = {
    uri: { scheme: 'file', fsPath: file, toString: () => 'file://' + file },
    getText: () => editor.text,
    get lineCount() {
      return editor.text.split('\n').length;
    },
  };
  return editor;
}

test('extension tints staged and unstaged lines of a real repo', async (t) => {
  const { dir, git } = makeRepo();
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, 'sub dir', 'a.txt');
  fs.mkdirSync(path.dirname(file));
  const write = (lines) => fs.writeFileSync(file, lines.join('\n') + '\n');

  write(['one', 'two', 'three', 'four', 'five', 'six']);
  git('add', '.');
  git('commit', '-q', '-m', 'init');

  // staged: "two" modified, two lines appended, "five" deleted
  write(['one', 'TWO staged', 'three', 'four', 'six', 'seven', 'eight']);
  git('add', '.');
  // unstaged: "four" modified, a line inserted at the top
  write(['top', 'one', 'TWO staged', 'three', 'FOUR unstaged', 'six', 'seven', 'eight']);

  const editor = makeEditor(file);
  vscode.window.visibleTextEditors = [editor];
  const api = extension.activate({ subscriptions: [] });
  await api.ready;

  assert.deepEqual(editor.decorations, {
    unstagedBackground: [[0, 0], [4, 4]],
    stagedBackground: [[2, 2], [6, 7]],
    unstagedDeletedBorder: [],
    stagedDeletedBorder: [[5, 5]],
  });

  // Unsaved edit in the buffer: tint follows the buffer, not the file on disk.
  editor.text = editor.text.replace('seven', 'SEVEN typed');
  await api.refreshAll();
  assert.deepEqual(editor.decorations.unstagedBackground, [[0, 0], [4, 4], [6, 6]]);
  assert.deepEqual(editor.decorations.stagedBackground, [[2, 2], [7, 7]]);

  // Staging everything on disk is picked up once the window regains focus.
  editor.text = fs.readFileSync(file, 'utf8');
  git('add', '.');
  listeners.windowState({ focused: true });
  await new Promise((r) => setTimeout(r, 400));
  assert.deepEqual(editor.decorations.unstagedBackground, []);
  assert.deepEqual(editor.decorations.stagedBackground, [[0, 0], [2, 2], [4, 4], [6, 7]]);

  // Disabled: everything is cleared.
  settings.enabled = false;
  await api.refreshAll();
  assert.deepEqual(editor.decorations.stagedBackground, []);
  settings.enabled = true;
});

test('extension leaves untracked files and non-repo files alone', async (t) => {
  const { dir } = makeRepo();
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'git-line-tint-norepo-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
    fs.rmSync(outside, { recursive: true, force: true });
  });
  const editors = [dir, outside].map((d) => {
    const file = path.join(d, 'new.txt');
    fs.writeFileSync(file, 'a\nb\n');
    return makeEditor(file);
  });
  vscode.window.visibleTextEditors = editors;
  await extension.activate({ subscriptions: [] }).ready;
  for (const editor of editors) {
    assert.deepEqual(editor.decorations, {
      unstagedBackground: [],
      stagedBackground: [],
      unstagedDeletedBorder: [],
      stagedDeletedBorder: [],
    });
  }
});
