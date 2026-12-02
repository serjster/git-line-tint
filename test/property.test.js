'use strict';

// Derives the expected answer from git itself instead of hand-written values:
// for random HEAD / index / working-tree versions of a file, the number of
// lines we call staged or unstaged must equal the number of added lines git
// reports, and every line we leave untinted must really be unchanged.

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { readBlobs } = require('../lib/git');
const { splitLines, classify } = require('../lib/diff');
const { makeRepo, seeded } = require('./helpers');

const CASES = 40;

test(`classify agrees with git diff on ${CASES} random histories`, async (t) => {
  const { dir, git } = makeRepo(t);
  const file = path.join(dir, 'f.txt');
  const rnd = seeded(7);
  const words = ['alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', '', '}', 'return x;'];

  const mutate = (lines) => {
    const out = lines.slice();
    for (let n = rnd(6); n > 0; n--) {
      const at = rnd(out.length + 1);
      const op = rnd(3);
      if (op === 0) out.splice(at, 0, words[rnd(words.length)] + rnd(4));
      else if (op === 1 && out.length) out.splice(Math.min(at, out.length - 1), 1);
      else if (out.length) out[Math.min(at, out.length - 1)] = words[rnd(words.length)] + rnd(4);
    }
    return out;
  };
  const write = (lines) => fs.writeFileSync(file, lines.map((l) => l + '\n').join(''));
  const added = (...args) => {
    const out = git('diff', '--minimal', '-U0', '--no-color', '--no-ext-diff', ...args, '--', 'f.txt');
    return out.toString().split('\n').filter((l) => l.startsWith('+') && !l.startsWith('+++')).length;
  };

  let head = Array.from({ length: 5 + rnd(25) }, () => words[rnd(words.length)] + rnd(4));
  write(head);
  git('add', '.');
  git('commit', '-q', '-m', 'c0');

  for (let i = 0; i < CASES; i++) {
    const index = mutate(head);
    const work = mutate(index);
    write(index);
    git('add', '.');
    write(work);

    const blobs = await readBlobs(file);
    const r = classify(splitLines(blobs.head), splitLines(blobs.index), work);
    const label = `case ${i}: head=${JSON.stringify(head)} index=${JSON.stringify(index)} work=${JSON.stringify(work)}`;

    assert.equal(r.unstaged.length, added(), `unstaged count, ${label}`);
    // Lines not marked unstaged are, in order, a subsequence of the index.
    const kept = work.filter((_, j) => !r.unstaged.includes(j));
    let at = 0;
    for (const line of kept) {
      at = index.indexOf(line, at) + 1;
      assert.ok(at > 0, `untinted line "${line}" is not in the index, ${label}`);
    }
    if (r.unstaged.length === 0) {
      // Buffer equals index, so staged lines are exactly git's staged additions.
      assert.equal(r.staged.length, added('--cached'), `staged count, ${label}`);
    } else {
      assert.ok(r.staged.length <= added('--cached'), `staged upper bound, ${label}`);
    }

    // Fully staged: staged tint must match git's staged additions exactly.
    git('add', '.');
    const all = await readBlobs(file);
    const r2 = classify(splitLines(all.head), splitLines(all.index), work);
    assert.deepEqual(r2.unstaged, [], label);
    assert.equal(r2.staged.length, added('--cached'), `staged count after add, ${label}`);

    if (i % 4 === 3) {
      git('commit', '-q', '--allow-empty', '-m', 'c' + i);
      head = work;
    }
  }
});
