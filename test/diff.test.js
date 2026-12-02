'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { splitLines, diffLines, deletionPositions, classify } = require('../lib/diff');

const L = (s) => s.split('');

test('splitLines ignores final newline and CRLF', () => {
  assert.deepEqual(splitLines('a\nb\n'), ['a', 'b']);
  assert.deepEqual(splitLines('a\r\nb'), ['a', 'b']);
  assert.deepEqual(splitLines(''), []);
  assert.deepEqual(splitLines(null), []);
  assert.deepEqual(splitLines('a\n\n'), ['a', '']);
});

test('diffLines maps unchanged lines and flags new ones', () => {
  assert.deepEqual([...diffLines(L('abc'), L('abc'))], [0, 1, 2]);
  assert.deepEqual([...diffLines(L('abc'), L('aXbc'))], [0, -1, 1, 2]);
  assert.deepEqual([...diffLines(L('abc'), L('aXc'))], [0, -1, 2]);
  assert.deepEqual([...diffLines(L('abc'), L('ac'))], [0, 2]);
  assert.deepEqual([...diffLines([], L('ab'))], [-1, -1]);
  assert.deepEqual([...diffLines(L('ab'), [])], []);
});

test('diffLines finds a minimal edit script in the middle', () => {
  // classic Myers example: ABCABBA -> CBABAC, LCS length 4
  const map = [...diffLines(L('ABCABBA'), L('CBABAC'))];
  const matched = map.filter((i) => i >= 0);
  assert.equal(matched.length, 4);
  assert.deepEqual(matched, [...matched].sort((x, y) => x - y));
  map.forEach((i, j) => i >= 0 && assert.equal('ABCABBA'[i], 'CBABAC'[j]));
});

test('diffLines agrees with a brute-force LCS on random input', () => {
  let seed = 42;
  const rnd = (n) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
  const lcs = (a, b) => {
    const t = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
    for (let i = 1; i <= a.length; i++)
      for (let j = 1; j <= b.length; j++)
        t[i][j] = a[i - 1] === b[j - 1] ? t[i - 1][j - 1] + 1 : Math.max(t[i - 1][j], t[i][j - 1]);
    return t[a.length][b.length];
  };
  for (let run = 0; run < 3000; run++) {
    const alphabet = 'abcdefgh'.slice(0, 2 + (run % 7));
    const pick = () => alphabet[rnd(alphabet.length)];
    const a = Array.from({ length: rnd(40) }, pick);
    const b = Array.from({ length: rnd(40) }, pick);
    const map = [...diffLines(a, b)];
    const matched = map.filter((i) => i >= 0);
    assert.equal(matched.length, lcs(a, b), `${a.join('')} -> ${b.join('')}`);
    for (let k = 1; k < matched.length; k++) assert.ok(matched[k] > matched[k - 1]);
    map.forEach((i, j) => i >= 0 && assert.equal(a[i], b[j]));
  }
});

test('diffLines gives up gracefully past maxD', () => {
  const a = Array.from({ length: 50 }, (_, i) => 'a' + i);
  const b = Array.from({ length: 50 }, (_, i) => 'b' + i);
  assert.deepEqual([...diffLines(['x', ...a, 'y'], ['x', ...b, 'y'], 10)], [0, ...new Array(50).fill(-1), 51]);
});

test('deletionPositions reports pure deletions only', () => {
  assert.deepEqual(deletionPositions(diffLines(L('abc'), L('ac')), 3), [1]);
  assert.deepEqual(deletionPositions(diffLines(L('abc'), L('bc')), 3), [0]);
  assert.deepEqual(deletionPositions(diffLines(L('abc'), L('ab')), 3), [2]);
  assert.deepEqual(deletionPositions(diffLines(L('abc'), L('aXc')), 3), []);
  assert.deepEqual(deletionPositions(diffLines(L('abc'), L('abc')), 3), []);
  // tail replaced, not deleted
  assert.deepEqual(deletionPositions(diffLines(L('abc'), L('abX')), 3), []);
});

test('classify separates staged from unstaged lines', () => {
  const head = L('abcdef');
  const index = L('abSdef'); // c -> S staged
  const buf = L('abSdUfN'); // e -> U unstaged, N appended unstaged
  assert.deepEqual(classify(head, index, buf), {
    unstaged: [4, 6],
    staged: [2],
    unstagedDeleted: [],
    stagedDeleted: [],
  });
});

test('classify: a staged line edited again is unstaged', () => {
  assert.deepEqual(classify(L('abc'), L('aSc'), L('aUc')).unstaged, [1]);
  assert.deepEqual(classify(L('abc'), L('aSc'), L('aUc')).staged, []);
});

test('classify: new file fully staged', () => {
  assert.deepEqual(classify([], L('abc'), L('abc')).staged, [0, 1, 2]);
});

test('classify: staged lines shift with unstaged insertions above', () => {
  const r = classify(L('abc'), L('abSc'), L('XYabSc'));
  assert.deepEqual(r.unstaged, [0, 1]);
  assert.deepEqual(r.staged, [4]);
});

test('classify: deletions are positioned in buffer coordinates', () => {
  // staged: b deleted. unstaged: X inserted at top, e deleted.
  const r = classify(L('abcde'), L('acde'), L('Xacd'));
  assert.deepEqual(r.unstaged, [0]);
  assert.deepEqual(r.staged, []);
  assert.deepEqual(r.stagedDeleted, [2]); // before 'c'
  assert.deepEqual(r.unstagedDeleted, [4]); // after last line
});

test('classify: two staged deletions landing on one buffer line are reported once', () => {
  // staged: b and d deleted (index positions 1 and 2). unstaged: c rewritten,
  // so both positions fall forward onto the buffer line holding e.
  assert.deepEqual(classify(L('abcde'), L('ace'), L('aXe')).stagedDeleted, [2]);
});

test('diffLines handles thousands of scattered modifications exactly', () => {
  const a = Array.from({ length: 10000 }, (_, i) => 'line ' + i);
  const b = a.slice();
  const modified = [];
  for (let i = 3; i < b.length; i += 6) {
    b[i] = 'changed ' + i;
    modified.push(i);
  }
  assert.ok(modified.length > 1500);
  const started = process.hrtime.bigint();
  const map = diffLines(a, b);
  const ms = Number(process.hrtime.bigint() - started) / 1e6;
  const unmatched = [];
  map.forEach((i, j) => {
    if (i < 0) unmatched.push(j);
    else assert.equal(i, j);
  });
  assert.deepEqual(unmatched, modified);
  assert.ok(ms < 2000, `took ${ms} ms`);
});

test('diffLines stays bounded on two large unrelated files', () => {
  const a = Array.from({ length: 50000 }, (_, i) => 'a' + i);
  const b = Array.from({ length: 50000 }, (_, i) => 'b' + i);
  const started = process.hrtime.bigint();
  const map = diffLines(a, b);
  const ms = Number(process.hrtime.bigint() - started) / 1e6;
  assert.ok(map.every((i) => i === -1));
  assert.ok(ms < 2000, `took ${ms} ms`);
});

test('diffLines on large inputs with many repeated lines returns only real, ordered matches', () => {
  let seed = 99;
  const rnd = (n) => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) % n;
  for (let run = 0; run < 20; run++) {
    // a mix of unique lines and a small pool of repeated ones ("}", "", ...)
    const line = () => (rnd(3) ? 'u' + rnd(1e9) : 'r' + rnd(5));
    const a = Array.from({ length: 600 + rnd(600) }, line);
    const b = a.slice();
    for (let edits = 40 + rnd(200); edits > 0; edits--) {
      const at = rnd(b.length);
      const op = rnd(4);
      if (op === 0) b.splice(at, 1);
      else if (op === 1) b.splice(at, 0, line());
      else if (op === 2) b[at] = line();
      else b.splice(at, 0, ...b.splice(rnd(b.length), 1 + rnd(5))); // move a block
    }
    const map = [...diffLines(a, b)];
    let last = -1;
    let matched = 0;
    map.forEach((i, j) => {
      if (i < 0) return;
      assert.equal(a[i], b[j]);
      assert.ok(i > last, 'matches must increase');
      last = i;
      matched++;
    });
    // Not required to be minimal here, but it must not give up: most lines survive the edits.
    assert.ok(matched > b.length * 0.6, `only ${matched} of ${b.length} matched`);
  }
});
