'use strict';

// HUMAN-ONLY locally: opens a window. Refuses to run when AGENT_RUN=1.
// Launches a real VS Code (isolated profile) with this extension loaded and
// runs index.js inside it.
//   npm run test:vscode
// Uses the VS Code installed on this machine if it finds one (or VSCODE_BIN,
// the path of its executable); otherwise downloads the stable build, which is
// what CI does. The result is kept in test-results/vscode.json.

if (process.env.AGENT_RUN === '1') {
  console.error('test:vscode opens a VS Code window on the screen; refusing under AGENT_RUN=1.');
  process.exit(2);
}

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { runTests, downloadAndUnzipVSCode } = require('@vscode/test-electron');

const root = path.resolve(__dirname, '..', '..');
const LOCAL = [
  '/Applications/Visual Studio Code.app/Contents/MacOS/Code',
  '/Applications/Visual Studio Code.app/Contents/MacOS/Electron',
  '/usr/share/code/code',
];

function makeWorkspace(tmp) {
  const repo = path.join(tmp, 'repo');
  fs.mkdirSync(repo);
  const git = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'pipe' });
  const write = (name, lines) => fs.writeFileSync(path.join(repo, name), lines.join('\n') + '\n');
  git('init', '-q');
  git('config', 'user.email', 'test@example.invalid');
  git('config', 'user.name', 'test');
  git('config', 'commit.gpgsign', 'false');

  // a.txt: one staged and one unstaged modified line
  write('a.txt', ['one', 'two', 'three', 'four', 'five']);
  // big.txt: 49,000 lines (just under the 50,000-line limit), 490 staged and 490 unstaged modifications
  const big = Array.from({ length: 49000 }, (_, i) => `const value_${i} = compute(${i}); // line ${i}`);
  write('big.txt', big);
  git('add', '.');
  git('commit', '-q', '-m', 'init');

  write('a.txt', ['one', 'TWO staged', 'three', 'four', 'five']);
  for (let i = 0; i < big.length; i += 100) big[i] += ' staged';
  write('big.txt', big);
  git('add', '.');

  write('a.txt', ['one', 'TWO staged', 'three', 'FOUR unstaged', 'five']);
  for (let i = 50; i < big.length; i += 100) big[i] += ' unstaged';
  write('big.txt', big);
  return repo;
}

async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'git-line-tint-it-'));
  const result = path.join(tmp, 'result.json');
  let exitCode = 1;
  let report = { ok: false, error: 'VS Code wrote no result file' };
  try {
    const repo = makeWorkspace(tmp);
    const vscodeExecutablePath =
      process.env.VSCODE_BIN || LOCAL.find((p) => fs.existsSync(p)) || (await downloadAndUnzipVSCode('stable'));
    try {
      exitCode = await runTests({
        vscodeExecutablePath,
        extensionDevelopmentPath: root,
        extensionTestsPath: path.join(__dirname, 'index.js'),
        extensionTestsEnv: { GIT_LINE_TINT_RESULT: result },
        launchArgs: [
          repo,
          '--user-data-dir=' + path.join(tmp, 'user-data'),
          '--extensions-dir=' + path.join(tmp, 'extensions'),
          '--disable-workspace-trust',
          '--skip-welcome',
          '--skip-release-notes',
        ],
      });
    } catch (err) {
      report.error = String(err);
    }
    if (fs.existsSync(result)) report = JSON.parse(fs.readFileSync(result, 'utf8'));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
  }
  const out = path.join(root, 'test-results');
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'vscode.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify(report, null, 2));
  console.log('vscode exit status:', exitCode);
  process.exit(report.ok && exitCode === 0 ? 0 : 1);
}

main();
