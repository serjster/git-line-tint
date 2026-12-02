'use strict';

// Measures what the extension costs: time per refresh and memory held per open
// file, for a range of file sizes and change densities.
//   npm run bench            (prints a markdown table)
// Timings are medians; "p95" is the 95th percentile of the same runs.

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { readBlobs } = require('../lib/git');
const { splitLines, diffLines, classify } = require('../lib/diff');

const RUNS = 21;
const SIZES = [1000, 10000, 50000];
const DENSITIES = [
  ['10 lines', () => 10],
  ['1% of lines', (n) => Math.ceil(n / 100)],
  ['10% of lines', (n) => Math.ceil(n / 10)],
  ['every line', (n) => n],
];

const ms = (fn) => {
  const t = process.hrtime.bigint();
  const value = fn();
  return [Number(process.hrtime.bigint() - t) / 1e6, value];
};
const stats = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  return { median: s[s.length >> 1], p95: s[Math.min(s.length - 1, Math.floor(s.length * 0.95))] };
};
const f = (x) => (x < 10 ? x.toFixed(2) : x.toFixed(0));

function makeLines(n, tag) {
  return Array.from({ length: n }, (_, i) => `  const value_${i} = compute(${i}, "${tag}"); // line ${i}`);
}
/** Changes `count` lines spread through the file; `phase` shifts which ones. */
function modify(lines, count, tag, phase) {
  const out = lines.slice();
  const step = Math.max(1, Math.floor(lines.length / count));
  const start = Math.min(out.length - 1, Math.floor(step * phase));
  for (let i = start, done = 0; i < out.length && done < count; i += step, done++) out[i] = `${out[i]} ${tag}`;
  return out;
}

async function main() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'git-line-tint-bench-'));
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' });
  git('init', '-q');
  git('config', 'user.email', 'bench@example.invalid');
  git('config', 'user.name', 'bench');
  git('config', 'commit.gpgsign', 'false');

  const rows = [];
  try {
    for (const n of SIZES) {
      for (const [label, count] of DENSITIES) {
        const file = path.join(dir, `f_${n}.txt`);
        const head = makeLines(n, 'head');
        const index = modify(head, count(n), 'staged', 0);
        const buffer = modify(index, count(n), 'unstaged', 0.5);
        fs.writeFileSync(file, head.join('\n') + '\n');
        git('add', '.');
        git('commit', '-q', '--allow-empty', '-m', `head ${n} ${label}`);
        fs.writeFileSync(file, index.join('\n') + '\n');
        git('add', '.');
        const bufferText = buffer.join('\n') + '\n';
        fs.writeFileSync(file, bufferText);

        // 1. reading HEAD + index from git (two processes), on open / git change
        const gitTimes = [];
        let blobs;
        for (let i = 0; i < RUNS; i++) {
          const t = process.hrtime.bigint();
          blobs = await readBlobs(file);
          gitTimes.push(Number(process.hrtime.bigint() - t) / 1e6);
        }

        // 2. preparing the git side (split + HEAD-vs-index diff), on open / git change
        const prepTimes = [];
        let base;
        for (let i = 0; i < RUNS; i++) {
          const [t, v] = ms(() => {
            const headLines = splitLines(blobs.head);
            const indexLines = splitLines(blobs.index);
            return { headLines, indexLines, indexToHead: diffLines(headLines, indexLines) };
          });
          prepTimes.push(t);
          base = v;
        }

        // 3. one refresh after typing: split the buffer + index-vs-buffer diff
        const typeTimes = [];
        let result;
        for (let i = 0; i < RUNS; i++) {
          const [t, v] = ms(() =>
            classify(base.headLines, base.indexLines, splitLines(bufferText), base.indexToHead)
          );
          typeTimes.push(t);
          result = v;
        }

        // 4. memory held while the file stays open (the cached git side)
        base = null;
        blobs = null;
        result = result && { unstaged: result.unstaged.length, staged: result.staged.length };
        global.gc();
        const used = () => process.memoryUsage().heapUsed + process.memoryUsage().arrayBuffers;
        const before = used();
        const held = await (async () => {
          const { head: h, index: x } = await readBlobs(file);
          const headLines = splitLines(h);
          const indexLines = splitLines(x);
          return { headLines, indexLines, indexToHead: diffLines(headLines, indexLines) };
        })();
        global.gc();
        const heldMb = Math.max(0, used() - before) / 1048576;
        const fileMb = fs.statSync(file).size / 1048576;
        if (held.indexToHead.length !== held.indexLines.length) throw new Error('bad base');

        rows.push(
          `| ${n.toLocaleString('en')} | ${label} | ${result.unstaged.toLocaleString('en')} / ${result.staged.toLocaleString('en')} | ` +
            `${f(stats(gitTimes).median)} | ${f(stats(prepTimes).median)} | ` +
            `${f(stats(typeTimes).median)} | ${f(stats(typeTimes).p95)} | ${fileMb.toFixed(1)} | ${heldMb.toFixed(1)} |`
        );
      }
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }

  console.log(`node ${process.version}, ${os.cpus()[0].model}, ${os.platform()} ${os.arch()}, ${RUNS} runs each\n`);
  console.log('| file lines | changed (staged and unstaged, each) | tinted unstaged / staged | git read ms | prepare ms | refresh after typing ms | p95 ms | file MB | held MB |');
  console.log('|---:|---|---:|---:|---:|---:|---:|---:|---:|');
  console.log(rows.join('\n'));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
