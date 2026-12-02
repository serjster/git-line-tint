'use strict';

const { execFile } = require('node:child_process');
const path = require('node:path');

const MAX_BLOB_BYTES = 64 * 1024 * 1024;

// git's ways of saying "this path is not there": not in HEAD, not in the
// index, mid-conflict (no stage 0), no commits yet, or not a repository.
const NOT_THERE =
  /does not exist|exists on disk, but not in|is in the index, but not at stage|not a git repository|not a valid object name|invalid object name|bad revision|unknown revision/i;

function describe(err, stderr, gitPath) {
  if (err.code === 'ENOENT') return `git executable not found ("${gitPath}")`;
  if (err.code === 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER') return 'file is larger than 64 MB';
  return (stderr || '').trim() || err.message;
}

function catBlob(gitPath, cwd, spec, log) {
  return new Promise((resolve) => {
    execFile(
      gitPath,
      ['cat-file', '--filters', spec],
      {
        cwd,
        encoding: 'utf8',
        maxBuffer: MAX_BLOB_BYTES,
        env: { ...process.env, LC_ALL: 'C', GIT_OPTIONAL_LOCKS: '0' },
      },
      (err, stdout, stderr) => {
        if (!err) return resolve(stdout);
        if (log && !(err.code !== 'ENOENT' && NOT_THERE.test(stderr || ''))) {
          log.warn(`cannot read ${spec} in ${cwd}: ${describe(err, stderr, gitPath)}`);
        }
        resolve(null);
      }
    );
  });
}

/**
 * Read a file's content at HEAD and in the index, as git would check it out:
 * `--filters` applies smudge, ident and end-of-line conversion, so the result
 * is comparable with the working-tree text (LFS, `ident`, `eol` attributes).
 *
 * Each is null when it does not exist there (untracked or new file, not a
 * repository, unresolved merge conflict). Those are normal and silent; any
 * other failure (git missing, file too large, ...) also yields null but is
 * reported through `log.warn`.
 *
 * @param {string} filePath absolute path
 * @param {{gitPath?: string, log?: {warn(message: string): void}}} [options]
 * @returns {Promise<{head: string|null, index: string|null}>}
 */
async function readBlobs(filePath, { gitPath = 'git', log } = {}) {
  const cwd = path.dirname(filePath);
  const name = './' + path.basename(filePath);
  const [head, index] = await Promise.all([
    catBlob(gitPath, cwd, 'HEAD:' + name, log),
    catBlob(gitPath, cwd, ':' + name, log),
  ]);
  return { head, index };
}

module.exports = { readBlobs };
