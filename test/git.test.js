'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { readBlobs } = require('../lib/git');
const { makeRepo } = require('./helpers');

function recorder() {
  const warnings = [];
  return { warnings, log: { warn: (m) => warnings.push(m) } };
}

test('readBlobs returns HEAD and index content separately', async (t) => {
  const { dir, git } = makeRepo(t);
  const file = path.join(dir, 'a b.txt');
  fs.writeFileSync(file, 'head\n');
  git('add', '.');
  git('commit', '-q', '-m', 'init');
  fs.writeFileSync(file, 'index\n');
  git('add', '.');
  fs.writeFileSync(file, 'worktree\n');
  const { warnings, log } = recorder();
  assert.deepEqual(await readBlobs(file, { log }), { head: 'head\n', index: 'index\n' });
  assert.deepEqual(warnings, []);
});

test('readBlobs: the ordinary "not there" cases are null and silent', async (t) => {
  const { dir, git } = makeRepo(t);
  const { warnings, log } = recorder();

  // repository without commits, file staged
  const staged = path.join(dir, 'staged.txt');
  fs.writeFileSync(staged, 'x\n');
  git('add', '.');
  assert.deepEqual(await readBlobs(staged, { log }), { head: null, index: 'x\n' });

  // untracked
  const untracked = path.join(dir, 'untracked.txt');
  fs.writeFileSync(untracked, 'x\n');
  assert.deepEqual(await readBlobs(untracked, { log }), { head: null, index: null });

  // new file after the first commit
  git('commit', '-q', '-m', 'init');
  const added = path.join(dir, 'added.txt');
  fs.writeFileSync(added, 'y\n');
  git('add', 'added.txt');
  assert.deepEqual(await readBlobs(added, { log }), { head: null, index: 'y\n' });

  // outside any repository
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'git-line-tint-norepo-'));
  t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  fs.writeFileSync(path.join(outside, 'f.txt'), 'x\n');
  assert.deepEqual(await readBlobs(path.join(outside, 'f.txt'), { log }), { head: null, index: null });

  assert.deepEqual(warnings, []);
});

test('readBlobs: a file in an unresolved merge conflict has no index version, silently', async (t) => {
  const { dir, git } = makeRepo(t);
  const file = path.join(dir, 'a.txt');
  fs.writeFileSync(file, 'base\n');
  git('add', '.');
  git('commit', '-q', '-m', 'base');
  git('checkout', '-q', '-b', 'other');
  fs.writeFileSync(file, 'theirs\n');
  git('commit', '-q', '-am', 'theirs');
  git('checkout', '-q', '-');
  fs.writeFileSync(file, 'ours\n');
  git('commit', '-q', '-am', 'ours');
  assert.throws(() => git('merge', 'other'));
  const { warnings, log } = recorder();
  assert.deepEqual(await readBlobs(file, { log }), { head: 'ours\n', index: null });
  assert.deepEqual(warnings, []);
});

test('readBlobs: a missing git executable is reported, not mistaken for "untracked"', async (t) => {
  const { dir, git } = makeRepo(t);
  const file = path.join(dir, 'a.txt');
  fs.writeFileSync(file, 'x\n');
  git('add', '.');
  const { warnings, log } = recorder();
  const blobs = await readBlobs(file, { gitPath: path.join(dir, 'no-such-git'), log });
  assert.deepEqual(blobs, { head: null, index: null });
  assert.equal(warnings.length, 2);
  assert.match(warnings[0], /git executable not found/);
});
