'use strict';

// HUMAN-ONLY: opens a window. Refuses to run when AGENT_RUN=1.
// Launches a real VS Code (isolated profile, briefly opens a window) with this
// extension loaded and runs index.js inside it.
//   npm run test:vscode
// Set VSCODE_BIN if VS Code is not in /Applications or on PATH as `code`.

if (process.env.AGENT_RUN === '1') {
  console.error('test:vscode opens a VS Code window on the screen; refusing under AGENT_RUN=1.');
  process.exit(2);
}

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');

const macCli = '/Applications/Visual Studio Code.app/Contents/Resources/app/bin/code';
const codeBin = process.env.VSCODE_BIN || (fs.existsSync(macCli) ? macCli : 'code');
const root = path.resolve(__dirname, '..', '..');
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'git-line-tint-it-'));
const repo = path.join(tmp, 'repo');
const result = path.join(tmp, 'result.json');

fs.mkdirSync(repo);
const git = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'pipe' });
const write = (lines) => fs.writeFileSync(path.join(repo, 'a.txt'), lines.join('\n') + '\n');
git('init', '-q');
git('config', 'user.email', 'test@example.invalid');
git('config', 'user.name', 'test');
git('config', 'commit.gpgsign', 'false');
write(['one', 'two', 'three', 'four', 'five']);
git('add', '.');
git('commit', '-q', '-m', 'init');
write(['one', 'TWO staged', 'three', 'four', 'five']);
git('add', '.');
write(['one', 'TWO staged', 'three', 'FOUR unstaged', 'five']);

const run = spawnSync(
  codeBin,
  [
    '--extensionDevelopmentPath=' + root,
    '--extensionTestsPath=' + path.join(__dirname, 'index.js'),
    '--user-data-dir=' + path.join(tmp, 'user-data'),
    '--extensions-dir=' + path.join(tmp, 'extensions'),
    '--disable-workspace-trust',
    '--skip-welcome',
    '--skip-release-notes',
    '--wait',
    repo,
  ],
  { env: { ...process.env, GIT_LINE_TINT_RESULT: result }, stdio: 'pipe', timeout: 120000 }
);

let report = { ok: false, error: 'VS Code wrote no result file' };
if (fs.existsSync(result)) report = JSON.parse(fs.readFileSync(result, 'utf8'));
console.log(JSON.stringify(report, null, 2));
console.log('vscode exit status:', run.status, run.error ? String(run.error) : '');
fs.rmSync(tmp, { recursive: true, force: true });
process.exit(report.ok && run.status === 0 ? 0 : 1);
