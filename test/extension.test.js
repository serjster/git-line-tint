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
const { execFileSync } = require('node:child_process');

const DEFAULTS = { enabled: true, showDeletions: true };
const settings = { ...DEFAULTS };
const listeners = {};
const commands = {};
const gitListeners = [];
const event = (name) => (fn) => {
  listeners[name] = fn;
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
    onDidChangeVisibleTextEditors: event('visibleEditors'),
    onDidChangeWindowState: event('windowState'),
  },
  workspace: {
    getConfiguration: () => ({
      get: (k, d) => (k in settings ? settings[k] : d),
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
  Object.assign(settings, DEFAULTS);
  gitListeners.length = 0;
  vscode.window.visibleTextEditors = [];
});

const NONE = {
  unstagedBackground: [],
  stagedBackground: [],
  unstagedDeletedBorder: [],
  stagedDeletedBorder: [],
  unstagedDeletedBorderEnd: [],
  stagedDeletedBorderEnd: [],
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

function makeRepo(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'git-line-tint-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' });
  git('init', '-q');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'user.name', 'test');
  git('config', 'commit.gpgsign', 'false');
  return { dir, git };
}

function makeEditor(file, scheme = 'file') {
  const editor = {
    text: fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : '',
    decorations: {},
    setDecorations(type, ranges) {
      const o = type.opts;
      let key = (o.backgroundColor || o.borderColor).id.replace('gitLineTint.', '');
      if (o.borderWidth && o.borderWidth.startsWith('0')) key += 'End';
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
  stagedDeletedBorder: [[5, 5]],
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
  assert.deepEqual(editor.decorations, { ...INITIAL, stagedDeletedBorder: [] });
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
    unstagedDeletedBorderEnd: [[0, 0]],
    stagedDeletedBorderEnd: [[0, 0]],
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
