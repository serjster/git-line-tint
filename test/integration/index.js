'use strict';

// Runs inside a real VS Code extension host (see run.js). The workspace is a
// temporary git repo prepared by run.js: a.txt has one staged and one unstaged
// modified line.

const vscode = require('vscode');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const manifest = require('../../package.json');

async function until(what, fn, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    last = fn();
    if (last === true) return;
    await new Promise((r) => setTimeout(r, 100));
  }
  throw new Error(`timed out waiting for: ${what} (last state: ${JSON.stringify(last)})`);
}

const same = (actual, expected) => {
  try {
    assert.deepEqual(actual, expected);
    return true;
  } catch {
    return actual;
  }
};

async function main() {
  const dir = vscode.workspace.workspaceFolders[0].uri.fsPath;
  const file = path.join(dir, 'a.txt');
  const steps = [];

  const ext = vscode.extensions.getExtension(`${manifest.publisher}.${manifest.name}`);
  assert.ok(ext, 'extension is installed in the host');
  const api = await ext.activate();
  steps.push('activated');

  const doc = await vscode.workspace.openTextDocument(file);
  const editor = await vscode.window.showTextDocument(doc);
  const lines = () => {
    const r = api.getLines(doc.uri);
    return r && { unstaged: r.unstaged, staged: r.staged };
  };

  // 1. Opening the file tints it, with no manual refresh.
  await until('initial tint', () => same(lines(), { unstaged: [3], staged: [1] }));
  steps.push('initial tint: unstaged [3], staged [1]');

  // 2. Typing in the editor (unsaved) updates the tint.
  await editor.edit((b) => b.insert(new vscode.Position(0, 0), 'typed\n'));
  await until('tint after typing', () => same(lines(), { unstaged: [0, 4], staged: [2] }));
  steps.push('after typing: unstaged [0,4], staged [2]');
  await vscode.commands.executeCommand('workbench.action.files.revert');
  await until('tint after revert', () => same(lines(), { unstaged: [3], staged: [1] }));

  // 2b. Cost in a real host: a 49,000-line file with 980 changed lines.
  const bigDoc = await vscode.workspace.openTextDocument(path.join(dir, 'big.txt'));
  const openStarted = Date.now();
  const bigEditor = await vscode.window.showTextDocument(bigDoc, vscode.ViewColumn.Beside);
  await until('big file tinted', () => {
    const r = api.getLines(bigDoc.uri);
    return (r && r.unstaged.length === 490 && r.staged.length === 490) || (r && [r.unstaged.length, r.staged.length]);
  });
  const firstTintMs = Date.now() - openStarted;
  const refreshMs = [];
  for (let i = 0; i < 9; i++) {
    const t = performance.now();
    await api.refreshAll(); // both visible files; git side cached, as while typing
    refreshMs.push(performance.now() - t);
  }
  refreshMs.sort((x, y) => x - y);
  steps.push(
    `49,000-line file: tinted ${firstTintMs} ms after opening; refresh median ${refreshMs[4].toFixed(1)} ms, max ${refreshMs[8].toFixed(1)} ms`
  );
  assert.ok(refreshMs[4] < 250, `refresh of a 49,000-line file took ${refreshMs[4]} ms`);
  await vscode.window.showTextDocument(bigEditor.document, bigEditor.viewColumn);
  await vscode.commands.executeCommand('workbench.action.closeActiveEditor');
  await vscode.window.showTextDocument(doc, vscode.ViewColumn.One);

  // 3. Staging from outside VS Code is noticed through the git extension.
  // The built-in Git extension rescans only while the window has focus, and so
  // does our own focus fallback; an unfocused window (some CI runners) cannot
  // show this, so the step is recorded as skipped there instead of failing.
  execFileSync('git', ['add', 'a.txt'], { cwd: dir });
  const focused = vscode.window.state.focused;
  if (focused) {
    await until('tint after git add (window focused)', () => same(lines(), { unstaged: [], staged: [1, 3] }));
    steps.push('after external `git add`: unstaged [], staged [1,3]');
  } else {
    steps.push('SKIPPED external `git add` check: the VS Code window does not have focus');
  }

  // 4. The toggle command clears the tint.
  await vscode.commands.executeCommand('gitLineTint.toggle');
  await until('tint cleared by toggle', () => same(lines(), null));
  steps.push('toggle command clears tint');

  return steps;
}

exports.run = async () => {
  const out = process.env.GIT_LINE_TINT_RESULT;
  try {
    const steps = await main();
    fs.writeFileSync(out, JSON.stringify({ ok: true, steps }, null, 2));
  } catch (err) {
    fs.writeFileSync(out, JSON.stringify({ ok: false, error: String(err.stack || err) }, null, 2));
    throw err;
  }
};
