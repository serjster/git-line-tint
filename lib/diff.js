'use strict';

/** Split text into lines, ignoring line-ending style and a final newline. */
function splitLines(text) {
  if (!text) return [];
  const lines = text.split(/\r?\n/);
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/**
 * Line diff. Returns, for every line of `b`, the index of the line of `a` it
 * matches, or -1 if the line is new or modified. Matched indices increase.
 *
 * If the two sides differ by more than `maxD` edits, the differing middle is
 * reported as wholly changed rather than spending unbounded time and memory.
 */
function diffLines(a, b, maxD = 2000) {
  const n = a.length;
  const m = b.length;
  const bToA = new Int32Array(m).fill(-1);

  let pre = 0;
  while (pre < n && pre < m && a[pre] === b[pre]) {
    bToA[pre] = pre;
    pre++;
  }
  let suf = 0;
  while (suf < n - pre && suf < m - pre && a[n - 1 - suf] === b[m - 1 - suf]) {
    bToA[m - 1 - suf] = n - 1 - suf;
    suf++;
  }

  const an = n - pre - suf;
  const bn = m - pre - suf;
  if (an > 0 && bn > 0) myers(a, b, pre, an, bn, bToA, maxD);
  return bToA;
}

/** Myers O(ND) diff over a[off..off+n) and b[off..off+m); fills bToA. */
function myers(a, b, off, n, m, bToA, maxD) {
  const max = Math.min(n + m, maxD);
  const zero = max + 1;
  const v = new Int32Array(2 * max + 3);
  const trace = [];

  for (let d = 0; d <= max; d++) {
    // Snapshot of diagonals -d-1..d+1 as they were before this round.
    trace.push(v.slice(zero - d - 1, zero + d + 2));
    for (let k = -d; k <= d; k += 2) {
      let x;
      if (k === -d || (k !== d && v[zero + k - 1] < v[zero + k + 1])) {
        x = v[zero + k + 1];
      } else {
        x = v[zero + k - 1] + 1;
      }
      let y = x - k;
      while (x < n && y < m && a[off + x] === b[off + y]) {
        x++;
        y++;
      }
      v[zero + k] = x;
      if (x >= n && y >= m) {
        backtrack(trace, d, n, m, off, bToA);
        return true;
      }
    }
  }
  return false;
}

function backtrack(trace, dEnd, n, m, off, bToA) {
  let x = n;
  let y = m;
  for (let d = dEnd; d >= 0; d--) {
    const snap = trace[d];
    const at = (k) => snap[k + d + 1];
    const k = x - y;
    const prevK = k === -d || (k !== d && at(k - 1) < at(k + 1)) ? k + 1 : k - 1;
    const prevX = at(prevK);
    const prevY = prevX - prevK;
    while (x > prevX && y > prevY) {
      x--;
      y--;
      bToA[off + y] = off + x;
    }
    x = prevX;
    y = prevY;
  }
}

/**
 * Positions in `b` where lines of `a` were removed without replacement.
 * Position p means "between b[p-1] and b[p]"; p may equal bToA.length.
 */
function deletionPositions(bToA, aLength) {
  const out = [];
  let nextA = 0;
  let gapHasNewLines = false;
  for (let j = 0; j < bToA.length; j++) {
    const i = bToA[j];
    if (i < 0) {
      gapHasNewLines = true;
      continue;
    }
    if (i > nextA && !gapHasNewLines) out.push(j);
    nextA = i + 1;
    gapHasNewLines = false;
  }
  if (nextA < aLength && !gapHasNewLines) out.push(bToA.length);
  return out;
}

/**
 * Classify the lines of the editor buffer against the index and HEAD.
 *
 * @param {string[]} headLines  file content at HEAD ([] if not in HEAD)
 * @param {string[]} indexLines file content in the index
 * @param {string[]} bufLines   current editor content
 * @returns {{unstaged:number[], staged:number[], unstagedDeleted:number[], stagedDeleted:number[]}}
 *   0-based buffer line numbers. A line that differs from the index is
 *   `unstaged`; a line identical to the index but new relative to HEAD is
 *   `staged`. The `*Deleted` arrays hold the buffer line before which lines
 *   were removed (may equal bufLines.length).
 */
function classify(headLines, indexLines, bufLines) {
  const bufToIndex = diffLines(indexLines, bufLines);
  const indexToHead = diffLines(headLines, indexLines);

  const unstaged = [];
  const staged = [];
  for (let j = 0; j < bufLines.length; j++) {
    const i = bufToIndex[j];
    if (i < 0) unstaged.push(j);
    else if (indexToHead[i] < 0) staged.push(j);
  }

  const unstagedDeleted = deletionPositions(bufToIndex, indexLines.length);

  // Staged deletions are positions in the index; move them to the buffer by
  // finding the first buffer line that maps at or after that index line.
  const stagedDeleted = [];
  let j = 0;
  for (const p of deletionPositions(indexToHead, headLines.length)) {
    while (j < bufLines.length && (bufToIndex[j] < 0 || bufToIndex[j] < p)) j++;
    if (stagedDeleted[stagedDeleted.length - 1] !== j) stagedDeleted.push(j);
  }

  return { unstaged, staged, unstagedDeleted, stagedDeleted };
}

module.exports = { splitLines, diffLines, deletionPositions, classify };
