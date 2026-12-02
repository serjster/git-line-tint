'use strict';

// Regenerates the README screenshots (images/screenshot-dark.png and
// images/screenshot-light.png) from a real VS Code running this extension on a
// small synthetic demo repository whose file describes its own tints. HUMAN-ONLY: opens two windows, one per theme.
//   npm run screenshots
// Set VSCODE_BIN to the VS Code executable if it is not in /Applications.

if (process.env.AGENT_RUN === '1') {
  console.error('screenshots open VS Code windows on the screen; refusing under AGENT_RUN=1.');
  process.exit(2);
}

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawn } = require('node:child_process');

const root = path.resolve(__dirname, '..');
const CODE =
  process.env.VSCODE_BIN ||
  ['/Applications/Visual Studio Code.app/Contents/MacOS/Code', '/Applications/Visual Studio Code.app/Contents/MacOS/Electron', '/usr/share/code/code'].find((p) => fs.existsSync(p));
const PORT = 9339;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// The demo file explains itself: each block says what its tint means.
const COMMITTED = `// No tint: this code is unchanged since the last commit.
function committed() {
  return 'nothing to see here';
}
`;
const STAGED = `
// Green: this is what a STAGED change looks like.
// It was added with "git add" and is waiting to be committed.
function staged() {
  return 'ready to commit';
}
`;
const UNSTAGED = `
// Amber: this is what an UNSTAGED change looks like.
// It was edited in the working tree and is not staged yet.
function unstaged() {
  return 'still work in progress';
}
`;
const DELETED = `const removedOne = 'this line was deleted';
const removedTwo = 'and so was this one';
`;
const tail = (deleted) => `
// The thin line below marks where two lines were deleted.
${deleted}module.exports = { committed };
`;

const HEAD = COMMITTED + tail(DELETED);
const INDEX = COMMITTED + STAGED + tail(DELETED);
const WORK = COMMITTED + STAGED + UNSTAGED + tail('');

function makeRepo(tmp) {
  const repo = path.join(tmp, 'shop');
  fs.mkdirSync(repo);
  const git = (...args) => execFileSync('git', args, { cwd: repo, stdio: 'pipe' });
  const file = path.join(repo, 'example.js');
  git('init', '-q');
  git('config', 'user.email', 'demo@example.invalid');
  git('config', 'user.name', 'demo');
  git('config', 'commit.gpgsign', 'false');
  fs.writeFileSync(file, HEAD);
  git('add', '.');
  git('commit', '-q', '-m', 'init');
  fs.writeFileSync(file, INDEX);
  git('add', '.');
  fs.writeFileSync(file, WORK);
  return { repo, file };
}

async function cdp(wsUrl) {
  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  let id = 0;
  const pending = new Map();
  ws.onmessage = (e) => {
    const msg = JSON.parse(e.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  };
  return {
    send: (method, params = {}) =>
      new Promise((resolve, reject) => {
        pending.set(++id, { resolve, reject });
        ws.send(JSON.stringify({ id, method, params }));
      }),
    close: () => ws.close(),
  };
}

async function shoot(theme, outFile) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'git-line-tint-shot-'));
  const { repo, file } = makeRepo(tmp);
  const userDir = path.join(tmp, 'user-data', 'User');
  fs.mkdirSync(userDir, { recursive: true });
  fs.writeFileSync(
    path.join(userDir, 'settings.json'),
    JSON.stringify({
      'workbench.colorTheme': theme,
      'workbench.startupEditor': 'none',
      'workbench.tips.enabled': false,
      'workbench.secondarySideBar.defaultVisibility': 'hidden',
      'workbench.layoutControl.enabled': false,
      'window.commandCenter': false,
      'chat.commandCenter.enabled': false,
      'editor.minimap.enabled': false,
      'editor.stickyScroll.enabled': false,
      'editor.fontSize': 14,
      'editor.showUnused': false,
      'editor.lightbulb.enabled': 'off',
      'javascript.suggestionActions.enabled': false,
      'breadcrumbs.enabled': false,
      'window.zoomLevel': 1,
      'telemetry.telemetryLevel': 'off',
      'update.mode': 'none',
      'extensions.ignoreRecommendations': true,
    })
  );
  const child = spawn(
    CODE,
    [
      repo,
      file,
      '--extensionDevelopmentPath=' + root,
      '--user-data-dir=' + path.join(tmp, 'user-data'),
      '--extensions-dir=' + path.join(tmp, 'extensions'),
      '--disable-workspace-trust',
      '--skip-welcome',
      '--skip-release-notes',
      '--remote-debugging-port=' + PORT,
    ],
    { stdio: 'ignore' }
  );
  try {
    let target;
    for (let i = 0; i < 60 && !target; i++) {
      await sleep(500);
      try {
        const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
        target = list.find((t) => t.type === 'page' && /workbench/.test(t.url));
      } catch {
        // not listening yet
      }
    }
    if (!target) throw new Error('VS Code window not found on the debugging port');
    const page = await cdp(target.webSocketDebuggerUrl);
    // Render at a fixed size whatever the real window is (2x for sharp text).
    await page.send('Emulation.setDeviceMetricsOverride', { width: 1120, height: 640, deviceScaleFactor: 2, mobile: false });
    await sleep(6000); // extension host start + first tint
    // Show the Source Control view (Ctrl+Shift+G) so staged / unstaged is visible next to the tints.
    const key = { modifiers: 2 | 8, key: 'G', code: 'KeyG', windowsVirtualKeyCode: 71 };
    await page.send('Input.dispatchKeyEvent', { type: 'keyDown', ...key });
    await page.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key });
    await sleep(2500);
    // Leave out the title bar ("[Extension Development Host]", account button).
    const clip = { x: 0, y: 36, width: 1120, height: 604, scale: 1 };
    const { data } = await page.send('Page.captureScreenshot', { format: 'png', clip });
    fs.writeFileSync(outFile, Buffer.from(data, 'base64'));
    page.close();
    console.log('wrote', path.relative(root, outFile));
  } finally {
    child.kill();
    await sleep(1500);
    fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 });
  }
}

(async () => {
  if (!CODE) throw new Error('VS Code not found; set VSCODE_BIN');
  await shoot('Default Dark Modern', path.join(root, 'images', 'screenshot-dark.png'));
  await shoot('Default Light Modern', path.join(root, 'images', 'screenshot-light.png'));
})().catch((err) => {
  console.error(err);
  process.exit(1);
});
