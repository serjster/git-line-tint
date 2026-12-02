'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

/** A throwaway git repository, removed when the test finishes. */
function makeRepo(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'git-line-tint-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', args, { cwd: dir, stdio: 'pipe' });
  git('init', '-q');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'user.name', 'test');
  git('config', 'commit.gpgsign', 'false');
  git('config', 'core.autocrlf', 'false');
  return { dir, git };
}

/** Small deterministic PRNG so failures reproduce. */
function seeded(seed) {
  let s = seed;
  return (n) => (s = (s * 1103515245 + 12345) & 0x7fffffff) % n;
}

module.exports = { makeRepo, seeded };
