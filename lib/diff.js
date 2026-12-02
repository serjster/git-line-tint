'use strict';

/** Split text into lines, ignoring line-ending style and a final newline. */
function splitLines(text) {
  if (!text) return [];
  const lines = text.split(/\r?\n/);
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

/** Regions at least this large (lines of both sides together) are split on anchors first. */
const ANCHOR_MIN = 512;

/**
 * Line diff. Returns, for every line of `b`, the index of the line of `a` it
 * matches, or -1 if the line is new or modified. Matched indices increase.
 *
 * Two stages, so that cost stays close to linear in file size:
 *  1. A large region is first cut at its anchors: lines that occur exactly
 *     once on each side, kept in their longest common order (as in patience
 *     diff). Scattered edits in a big file become many tiny regions.
 *  2. Each remaining region gets a linear-space Myers diff (divide and conquer
 *     on the middle snake), which is exact. A region whose sides differ by
 *     more than `maxD` edits is reported as wholly changed.
 *
 * Every reported match is a real match. Below ANCHOR_MIN lines the result is
 * also minimal; above it, anchoring can in rare cases mark a few more lines
 * as changed than strictly necessary.
 */
function diffLines(a, b, maxD = 2000) {
  const bToA = new Int32Array(b.length).fill(-1);
  diffRange(a, 0, a.length, b, 0, b.length, bToA, maxD);
  return bToA;
}

/**
 * Anchors of a[aLo..aHi) and b[bLo..bHi): pairs [i, j] of lines unique on both
 * sides, increasing in both i and j (longest increasing subsequence).
 */
function uniqueAnchors(a, aLo, aHi, b, bLo, bHi) {
  const inA = new Map(); // line -> its index in a, or -1 if repeated
  for (let i = aLo; i < aHi; i++) inA.set(a[i], inA.has(a[i]) ? -1 : i);
  const inB = new Map();
  for (let j = bLo; j < bHi; j++) {
    if (inA.get(b[j]) >= 0) inB.set(b[j], inB.has(b[j]) ? -1 : j);
  }

  // Candidates in b order; keep the longest run whose a-indices also increase.
  const candA = [];
  const candB = [];
  for (let j = bLo; j < bHi; j++) {
    if (inB.get(b[j]) === j) {
      candA.push(inA.get(b[j]));
      candB.push(j);
    }
  }
  const tails = []; // tails[len-1] = candidate ending the best run of that length
  const prev = new Int32Array(candA.length);
  for (let c = 0; c < candA.length; c++) {
    let lo = 0;
    let hi = tails.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (candA[tails[mid]] < candA[c]) lo = mid + 1;
      else hi = mid;
    }
    prev[c] = lo > 0 ? tails[lo - 1] : -1;
    tails[lo] = c;
  }
  const pairs = new Array(tails.length);
  for (let c = tails.length ? tails[tails.length - 1] : -1, k = tails.length - 1; c >= 0; c = prev[c]) {
    pairs[k--] = [candA[c], candB[c]];
  }
  return pairs;
}

function diffRange(a, aLo, aHi, b, bLo, bHi, bToA, maxD) {
  while (aLo < aHi && bLo < bHi && a[aLo] === b[bLo]) bToA[bLo++] = aLo++;
  while (aLo < aHi && bLo < bHi && a[aHi - 1] === b[bHi - 1]) bToA[--bHi] = --aHi;
  if (aLo === aHi || bLo === bHi) return;

  const n = aHi - aLo;
  const m = bHi - bLo;
  if (n + m >= ANCHOR_MIN) {
    const pairs = uniqueAnchors(a, aLo, aHi, b, bLo, bHi);
    if (pairs.length) {
      for (const [i, j] of pairs) {
        diffRange(a, aLo, i, b, bLo, j, bToA, maxD);
        bToA[j] = i;
        aLo = i + 1;
        bLo = j + 1;
      }
      diffRange(a, aLo, aHi, b, bLo, bHi, bToA, maxD);
      return;
    }
  }
  const snake = middleSnake(a, aLo, n, b, bLo, m, maxD);
  if (!snake) return; // over budget: leave the region unmatched
  const [x, y, u, v] = snake;
  // Both ends differ here, so at least two edits remain and a real middle
  // snake splits the region strictly. Refuse anything else rather than recurse forever.
  if ((x === n && y === m) || (u === 0 && v === 0)) return;

  for (let i = 0; i < u - x; i++) bToA[bLo + y + i] = aLo + x + i;
  diffRange(a, aLo, aLo + x, b, bLo, bLo + y, bToA, maxD);
  diffRange(a, aLo + u, aHi, b, bLo + v, bHi, bToA, maxD);
}

/**
 * Myers middle snake of a[aLo..aLo+n) against b[bLo..bLo+m): searches forward
 * from the start and backward from the end until the two meet.
 * Returns [x, y, u, v], the snake from (x, y) to (u, v), or null over budget.
 */
function middleSnake(a, aLo, n, b, bLo, m, maxD) {
  const delta = n - m;
  const odd = (delta & 1) !== 0;
  const rounds = Math.min((n + m + 1) >> 1, maxD >> 1);
  const zero = rounds + 1;
  const vf = new Int32Array(2 * rounds + 3);
  const vb = new Int32Array(2 * rounds + 3);

  for (let d = 0; d <= rounds; d++) {
    for (let k = -d; k <= d; k += 2) {
      let x =
        k === -d || (k !== d && vf[zero + k - 1] < vf[zero + k + 1])
          ? vf[zero + k + 1]
          : vf[zero + k - 1] + 1;
      let y = x - k;
      const xs = x;
      const ys = y;
      while (x < n && y < m && a[aLo + x] === b[bLo + y]) {
        x++;
        y++;
      }
      vf[zero + k] = x;
      const c = delta - k; // the same diagonal, as the backward search numbers it
      if (odd && c >= 1 - d && c <= d - 1 && x + vb[zero + c] >= n) return [xs, ys, x, y];
    }
    for (let c = -d; c <= d; c += 2) {
      let x =
        c === -d || (c !== d && vb[zero + c - 1] < vb[zero + c + 1])
          ? vb[zero + c + 1]
          : vb[zero + c - 1] + 1;
      let y = x - c;
      const xs = x;
      const ys = y;
      while (x < n && y < m && a[aLo + n - 1 - x] === b[bLo + m - 1 - y]) {
        x++;
        y++;
      }
      vb[zero + c] = x;
      const k = delta - c;
      if (!odd && k >= -d && k <= d && x + vf[zero + k] >= n) return [n - x, m - y, n - xs, m - ys];
    }
  }
  return null;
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
 * @param {Int32Array} [indexToHead] diffLines(headLines, indexLines), if the caller cached it
 * @returns {{unstaged:number[], staged:number[], unstagedDeleted:number[], stagedDeleted:number[]}}
 *   0-based buffer line numbers. A line that differs from the index is
 *   `unstaged`; a line identical to the index but new relative to HEAD is
 *   `staged`. The `*Deleted` arrays hold the buffer line before which lines
 *   were removed (may equal bufLines.length).
 */
function classify(headLines, indexLines, bufLines, indexToHead = diffLines(headLines, indexLines)) {
  const bufToIndex = diffLines(indexLines, bufLines);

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
