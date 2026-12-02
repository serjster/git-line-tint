'use strict';

const { execFile } = require('node:child_process');
const path = require('node:path');

function catBlob(cwd, spec) {
  return new Promise((resolve) => {
    execFile(
      'git',
      ['cat-file', '--filters', spec],
      { cwd, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
      (err, stdout) => resolve(err ? null : stdout)
    );
  });
}

/**
 * Read a file's content at HEAD and in the index, as git would check it out:
 * `--filters` applies smudge, ident and end-of-line conversion, so the result
 * is comparable with the working-tree text (LFS, `ident`, `eol` attributes).
 * Each is null when it does not exist there (untracked file, new file,
 * not a repository, unresolved merge conflict, git missing).
 *
 * @param {string} filePath absolute path
 * @returns {Promise<{head: string|null, index: string|null}>}
 */
async function readBlobs(filePath) {
  const cwd = path.dirname(filePath);
  const name = './' + path.basename(filePath);
  const [head, index] = await Promise.all([
    catBlob(cwd, 'HEAD:' + name),
    catBlob(cwd, ':' + name),
  ]);
  return { head, index };
}

module.exports = { readBlobs };
