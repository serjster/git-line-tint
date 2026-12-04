'use strict';

// Runs the real extension.js against real temporary git repositories, with a
// minimal stand-in for the `vscode` module that records setDecorations calls
// and lets a test fire the events VS Code would fire.

const test = require('node:test');
const assert = require('node:assert/strict');
const Module = require('node:module');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { readBlobs: realReadBlobs } = require('../lib/git');
const { makeRepo } = require('./helpers');

const DEFAULTS = { enabled: true, showDeletions: true };
const settings = { ...DEFAULTS };
const gitSettings = {};
const outputLines = [];
const listeners = {};
const commands = {};
const gitListeners = [];
/** name -> every subscriber of the current activation (the extension and its map both listen). */
const subscribers = {};
const event = (name) => (fn) => {
  (subscribers[name] ||= []).push(fn);
  listeners[name] = (...args) => subscribers[name].forEach((f) => f(...args));
  return { dispose() {} };
};

const fakeGitExtension = {
  isActive: true,
  exports: {
    getAPI: () => ({
      repositories: [
        {
          state: {
            onDidChange: (fn) => {
              gitListeners.push(fn);
              return { dispose() {} };
            },
          },
        },
      ],
      onDidOpenRepository: () => ({ dispose() {} }),
    }),
  },
};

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
    createTextEditorDecorationType: (opts) => ({ opts, dispose() {} }),
    createOutputChannel: () => ({
      warn: (m) => outputLines.push('warn: ' + m),
      error: (m) => outputLines.push('error: ' + m),
      dispose() {},
    }),
    onDidChangeVisibleTextEditors: event('visibleEditors'),
    onDidChangeWindowState: event('windowState'),
    onDidChangeActiveTextEditor: event('activeEditor'),
    onDidChangeTextEditorVisibleRanges: event('visibleRanges'),
    registerWebviewViewProvider: () => ({ dispose() {} }),
  },
  workspace: {
    getConfiguration: (section) => ({
      get: (k, d) => {
        const values = section === 'git' ? gitSettings : settings;
        return k in values ? values[k] : d;
      },
      update: async (k, v) => {
        settings[k] = v;
        listeners.config({ affectsConfiguration: (section) => section === 'gitLineTint' });
      },
    }),
    onDidChangeTextDocument: event('textChanged'),
    onDidCloseTextDocument: event('closed'),
    onDidChangeConfiguration: event('config'),
  },
  commands: {
    registerCommand: (id, fn) => {
      commands[id] = fn;
      return { dispose() {} };
    },
  },
  extensions: { getExtension: (id) => (id === 'vscode.git' ? fakeGitExtension : undefined) },
};

const realLoad = Module._load;
Module._load = function (request, ...rest) {
  return request === 'vscode' ? vscode : realLoad.call(this, request, ...rest);
};
const extension = require('../extension');

test.beforeEach(() => {
  for (const k of Object.keys(settings)) delete settings[k];
  Object.assign(settings, DEFAULTS);
  gitListeners.length = 0;
  outputLines.length = 0;
  delete gitSettings.path;
  vscode.window.visibleTextEditors = [];
  for (const name of Object.keys(subscribers)) delete subscribers[name];
});

const NONE = {
  unstagedBackground: [],
  stagedBackground: [],
  unstagedBorder: [],
  stagedBorder: [],
  unstagedBorderEnd: [],
  stagedBorderEnd: [],
};

async function until(what, actual, expected, timeoutMs = 5000) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      assert.deepEqual(actual(), expected, what);
      return;
    } catch (err) {
      if (Date.now() > deadline) throw err;
      await new Promise((r) => setTimeout(r, 10));
    }
  }
}

function makeEditor(file, scheme = 'file') {
  const editor = {
    text: fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '',
    decorations: {},
    setDecorations(type, ranges) {
      const o = type.opts;
      let key = (o.backgroundColor || o.borderColor).id.replace('gitLineTint.', '');
      if (!o.backgroundColor && o.borderWidth.startsWith('0')) key += 'End';
      editor.decorations[key] = ranges.map((r) => [r.sl, r.el]);
    },
  };
  editor.document = {
    uri: { scheme, fsPath: file, toString: () => scheme + '://' + file },
    getText: () => editor.text,
    get lineCount() {
      return editor.text.split('\n').length;
    },
  };
  return editor;
}

function activate(t, editors, deps) {
  vscode.window.visibleTextEditors = editors;
  const subscriptions = [];
  t.after(() => subscriptions.forEach((d) => d.dispose()));
  return extension.activate({ subscriptions }, deps);
}

/** A repo whose a.txt has staged and unstaged changes, open in an editor. */
async function scenario(t) {
  const { dir, git } = makeRepo(t);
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
  const api = activate(t, [editor]);
  await api.ready;
  return { dir, git, file, write, editor, api };
}

const INITIAL = {
  ...NONE,
  unstagedBackground: [[0, 0], [4, 4]],
  stagedBackground: [[2, 2], [6, 7]],
  stagedBorder: [[5, 5]],
};

test('tints staged and unstaged lines of a real repo', async (t) => {
  const { editor } = await scenario(t);
  assert.deepEqual(editor.decorations, INITIAL);
});

test('typing in the editor re-tints from the unsaved buffer', async (t) => {
  const { editor } = await scenario(t);
  editor.text = editor.text.replace('seven', 'SEVEN typed');
  listeners.textChanged({ document: editor.document });
  await until('tint after typing', () => editor.decorations, {
    ...INITIAL,
    unstagedBackground: [[0, 0], [4, 4], [6, 6]],
    stagedBackground: [[2, 2], [7, 7]],
  });
});

test('a repository change reported by the git extension re-tints', async (t) => {
  const { editor, git } = await scenario(t);
  assert.equal(gitListeners.length, 1, 'subscribed to the repository state');
  git('add', '.');
  gitListeners[0]();
  await until('tint after git add', () => editor.decorations, {
    ...NONE,
    // "four" + "five" became one modified line, so no pure deletion is left to rule.
    stagedBackground: [[0, 0], [2, 2], [4, 4], [6, 7]],
  });
});

test('regaining window focus re-reads git state', async (t) => {
  const { editor, git } = await scenario(t);
  git('add', '.');
  listeners.windowState({ focused: true });
  await until('tint after focus', () => editor.decorations.unstagedBackground, []);
});

test('the toggle command clears and restores the tint', async (t) => {
  const { editor } = await scenario(t);
  await commands['gitLineTint.toggle']();
  assert.equal(settings.enabled, false);
  await until('cleared', () => editor.decorations, NONE);
  await commands['gitLineTint.toggle']();
  assert.equal(settings.enabled, true);
  await until('restored', () => editor.decorations, INITIAL);
});

test('showDeletions:false keeps the tints and drops the deletion rules', async (t) => {
  const { editor, api } = await scenario(t);
  settings.showDeletions = false;
  await api.refreshAll();
  assert.deepEqual(editor.decorations, { ...INITIAL, stagedBorder: [] });
});

test('closing a document forgets its state', async (t) => {
  const { editor, api } = await scenario(t);
  assert.deepEqual(api.getLines(editor.document.uri).unstaged, [0, 4]);
  listeners.closed(editor.document);
  assert.equal(api.getLines(editor.document.uri), null);
});

test('a document that is not a local file is never tinted', async (t) => {
  const { file } = await scenario(t);
  // Same path and content as a tracked, modified file, but served by another scheme.
  const editor = makeEditor(file, 'git');
  await activate(t, [editor]).ready;
  assert.deepEqual(editor.decorations, NONE);
});

test('lines deleted at the end of a file without a final newline are ruled below the last line', async (t) => {
  const { dir, git } = makeRepo(t);
  const file = path.join(dir, 'a.txt');
  fs.writeFileSync(file, 'one\ntwo\nthree');
  git('add', '.');
  git('commit', '-q', '-m', 'init');
  fs.writeFileSync(file, 'one\ntwo'); // staged: "three" deleted
  git('add', '.');
  fs.writeFileSync(file, 'one'); // unstaged: "two" deleted
  const editor = makeEditor(file);
  await activate(t, [editor]).ready;
  assert.deepEqual(editor.decorations, {
    ...NONE,
    unstagedBorderEnd: [[0, 0]],
    stagedBorderEnd: [[0, 0]],
  });
});

test('a file that git filters rewrite on checkout is clean when git says it is clean', async (t) => {
  const { dir, git } = makeRepo(t);
  const file = path.join(dir, 'a.txt');
  fs.writeFileSync(path.join(dir, '.gitattributes'), '*.txt ident\n');
  fs.writeFileSync(file, 'one\n$Id$\nthree\n');
  git('add', '.');
  git('commit', '-q', '-m', 'init');
  fs.rmSync(file);
  git('checkout', '--', 'a.txt'); // working tree now holds the expanded $Id: ... $
  assert.match(fs.readFileSync(file, 'utf8'), /\$Id: [0-9a-f]+ \$/);
  assert.equal(git('status', '--porcelain').toString(), '');
  const editor = makeEditor(file);
  await activate(t, [editor]).ready;
  assert.deepEqual(editor.decorations, NONE);
});

test('a slow refresh cannot overwrite a newer one', async (t) => {
  const pending = [];
  const readBlobs = () => new Promise((resolve) => pending.push(resolve));
  const editor = makeEditor(path.join(os.tmpdir(), 'git-line-tint-no-such-file.txt'));
  editor.text = 'a\nB\n';
  const api = activate(t, [editor], { readBlobs });
  assert.equal(pending.length, 1); // first refresh is waiting on git

  listeners.windowState({ focused: true }); // git state changed: cache dropped, second refresh
  await until('second read started', () => pending.length, 2);

  pending[1]({ head: 'a\n', index: 'a\nB\n' }); // newer answer: line 1 is staged
  await until('newer result applied', () => editor.decorations.stagedBackground, [[1, 1]]);

  pending[0]({ head: 'a\nB\n', index: 'a\nB\n' }); // older answer arrives late: nothing staged
  await api.ready;
  await new Promise((r) => setImmediate(r));
  assert.deepEqual(editor.decorations.stagedBackground, [[1, 1]]);
});

test('untracked files and files outside a repository are left alone', async (t) => {
  const { dir } = makeRepo(t);
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'git-line-tint-norepo-'));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  const editors = [dir, outside].map((d) => {
    const file = path.join(d, 'new.txt');
    fs.writeFileSync(file, 'a\nb\n');
    return makeEditor(file);
  });
  await activate(t, editors).ready;
  for (const editor of editors) assert.deepEqual(editor.decorations, NONE);
});

test('typing reuses the git side: no new git read per keystroke', async (t) => {
  const { dir, git } = makeRepo(t);
  const file = path.join(dir, 'a.txt');
  fs.writeFileSync(file, 'one\ntwo\n');
  git('add', '.');
  git('commit', '-q', '-m', 'init');
  let reads = 0;
  const readBlobs = (...args) => {
    reads++;
    return realReadBlobs(...args);
  };
  const editor = makeEditor(file);
  await activate(t, [editor], { readBlobs }).ready;
  assert.equal(reads, 1);
  for (const text of ['one\ntwo\nthree\n', 'one\ntwo\nthree\nfour\n']) {
    editor.text = text;
    listeners.textChanged({ document: editor.document });
  }
  await until('tint after typing', () => editor.decorations.unstagedBackground, [[2, 3]]);
  assert.equal(reads, 1);
});

test('an edit to a document no editor shows does no work', async (t) => {
  let reads = 0;
  const readBlobs = async () => {
    reads++;
    return { head: null, index: null };
  };
  const hidden = makeEditor(path.join(os.tmpdir(), 'git-line-tint-hidden.txt'));
  activate(t, [], { readBlobs });
  listeners.textChanged({ document: hidden.document });
  await new Promise((r) => setTimeout(r, 400)); // well past the 150 ms edit debounce
  assert.equal(reads, 0);
  assert.deepEqual(hidden.decorations, {});
});

test('the git.path setting is used, and a broken one is reported once in the output channel', async (t) => {
  const { editor, api } = await scenario(t);
  assert.deepEqual(outputLines, []);
  gitSettings.path = ['/nonexistent/bin/git'];
  listeners.windowState({ focused: true });
  await until('no tint without git', () => editor.decorations, NONE);
  listeners.windowState({ focused: true });
  await new Promise((r) => setTimeout(r, 300));
  await api.refreshAll();
  assert.equal(outputLines.length, 2, outputLines.join('\n')); // HEAD and index, each once
  assert.match(outputLines[0], /^warn: .*git executable not found/);
});

test('staged and unstaged differ by line style as well as colour', (t) => {
  const made = [];
  const original = vscode.window.createTextEditorDecorationType;
  vscode.window.createTextEditorDecorationType = (opts) => {
    made.push(opts);
    return original(opts);
  };
  t.after(() => (vscode.window.createTextEditorDecorationType = original));
  activate(t, []);
  const styleOf = (id) => [...new Set(made.filter((o) => o.borderColor.id === id).map((o) => o.borderStyle))];
  assert.deepEqual(styleOf('gitLineTint.stagedBorder'), ['solid']);
  assert.deepEqual(styleOf('gitLineTint.unstagedBorder'), ['dotted']);
  const tints = made.filter((o) => o.backgroundColor);
  assert.equal(tints.length, 2);
  for (const o of tints) assert.equal(o.borderWidth, '0 0 0 2px'); // a left bar on every tinted line
});

test('gitLineTint.stagedColor / unstagedColor override the theme colours, live', async (t) => {
  let made = [];
  const original = vscode.window.createTextEditorDecorationType;
  vscode.window.createTextEditorDecorationType = (opts) => {
    made.push(opts);
    return original(opts);
  };
  t.after(() => (vscode.window.createTextEditorDecorationType = original));
  activate(t, []);
  const tintOf = (style) => made.find((o) => o.backgroundColor && o.borderStyle === style);
  assert.equal(tintOf('solid').backgroundColor.id, 'gitLineTint.stagedBackground'); // theme default

  made = [];
  settings.stagedColor = '#00AAFF'; // no alpha: default opacity is applied
  settings.unstagedColor = '#ff550080'; // explicit alpha is kept
  listeners.config({ affectsConfiguration: (section) => section === 'gitLineTint' });
  assert.equal(made.length, 6, 'all decoration types are rebuilt');
  assert.deepEqual(
    [tintOf('solid').backgroundColor, tintOf('solid').borderColor],
    ['#00AAFF30', '#00AAFF']
  );
  assert.deepEqual(
    [tintOf('dotted').backgroundColor, tintOf('dotted').borderColor],
    ['#ff550080', '#ff5500']
  );

  made = [];
  settings.stagedColor = 'blue'; // not a hex colour: fall back and say so
  listeners.config({ affectsConfiguration: (section) => section === 'gitLineTint' });
  assert.equal(tintOf('solid').backgroundColor.id, 'gitLineTint.stagedBackground');
  assert.match(outputLines.join('\n'), /stagedColor "blue" is not #RRGGBB/);
  delete settings.stagedColor;
  delete settings.unstagedColor;
});
